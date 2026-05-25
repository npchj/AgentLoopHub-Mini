const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_SESSION_SMOKE_PORT || 9460);
const timeoutMs = 30000;
let requestId = 1;
let electronProcess;
let ws;

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = ''; res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('timeout')));
  });
}

async function waitForPage() {
  const s = Date.now();
  while (Date.now() - s < timeoutMs) {
    try {
      const pages = await getJson(`http://127.0.0.1:${port}/json`);
      const p = pages.find((i) => i.type === 'page' && i.webSocketDebuggerUrl);
      if (p) return p;
    } catch (_) { await wait(250); }
  }
  throw new Error('Page target not found.');
}

function connect(url) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(url);
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('WebSocket connect failed.'));
  });
}

function cdp(method, params = {}) {
  const id = requestId++;
  return new Promise((resolve, reject) => {
    const onMsg = (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== id) return;
      ws.removeEventListener('message', onMsg);
      if (m.error) reject(new Error(`${method}: ${m.error.message}`));
      else resolve(m.result);
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expr) {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`Eval: ${r.exceptionDetails.text}`);
  return r.result.value;
}

async function waitForState(pred, label) {
  const s = Date.now();
  while (Date.now() - s < 30000) {
    const v = await evaluate('window.agentLoopHub.state.read()');
    if (pred(v)) return v;
    await wait(200);
  }
  throw new Error(`Timeout: ${label}`);
}

async function runRound() {
  await evaluate("document.getElementById('run-one-round').click(); true");
}

async function main() {
  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], {
    cwd: process.cwd(), env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');
  await evaluate(`new Promise((r) => {
    if (document.readyState === 'complete') r(true);
    else window.addEventListener('load', () => r(true), { once: true });
  })`);
  await evaluate(`new Promise((r) => {
    const check = () => { if (document.getElementById('renderer-ready')?.textContent === 'true') r(true); else setTimeout(check, 100); };
    check();
  })`);

  const initState = await evaluate('window.agentLoopHub.state.read()');
  const initialRound = Number(initState.round_id || 0);

  // Round 1
  await runRound();
  const state1 = await waitForState((s) => Number(s.round_id) >= initialRound + 1 && s.status === 'READY_FOR_NEXT_ROUND', 'round 1');
  console.log(`Round 1: id=${state1.round_id} builder_session=${state1.builder_session_id?.slice(0,16)} auditor_session=${state1.auditor_session_id?.slice(0,16)}`);
  if (!state1.builder_session_id) throw new Error('Round 1: builder_session_id missing.');
  if (!state1.auditor_session_id) throw new Error('Round 1: auditor_session_id missing.');
  if (!state1.builder_context_id) throw new Error('Round 1: builder_context_id missing.');
  if (!state1.auditor_context_id) throw new Error('Round 1: auditor_context_id missing.');
  if (!state1.input_contract_valid) throw new Error('Round 1: input_contract_valid not true.');
  if (!state1.session_lifecycle_audit_written) throw new Error('Round 1: session_lifecycle_audit_written not true.');
  console.log('[PASS] Round 1 session lifecycle written');

  const r1BuilderSid = state1.builder_session_id;
  const r1AuditorSid = state1.auditor_session_id;
  const r1BuilderCid = state1.builder_context_id;
  const r1AuditorCid = state1.auditor_context_id;

  // Round 2
  await runRound();
  const state2 = await waitForState((s) => Number(s.round_id) >= initialRound + 2 && s.status === 'READY_FOR_NEXT_ROUND', 'round 2');
  console.log(`Round 2: id=${state2.round_id} builder_session=${state2.builder_session_id?.slice(0,16)} auditor_session=${state2.auditor_session_id?.slice(0,16)}`);

  // Session IDs must be different
  if (state2.builder_session_id === r1BuilderSid) throw new Error('Round 2 builder sessionId equals Round 1.');
  if (state2.auditor_session_id === r1AuditorSid) throw new Error('Round 2 auditor sessionId equals Round 1.');
  console.log('[PASS] Builder/Auditor sessionIds change each round');

  // Context IDs must be different
  if (state2.builder_context_id === r1BuilderCid) throw new Error('Round 2 builder contextId equals Round 1.');
  if (state2.auditor_context_id === r1AuditorCid) throw new Error('Round 2 auditor contextId equals Round 1.');
  console.log('[PASS] Builder/Auditor contextIds change each round');

  // Previous sessions must be destroyed
  if (!state2.previous_builder_sessions_destroyed) throw new Error('Previous builder sessions not destroyed before Round 2.');
  if (!state2.previous_auditor_sessions_destroyed) throw new Error('Previous auditor sessions not destroyed before Round 2.');
  console.log('[PASS] Previous sessions destroyed before new round');

  if (!state2.input_contract_valid) throw new Error('Round 2: input_contract_valid not true.');
  console.log('[PASS] Input contract valid in Round 2');

  // Verify lifecycle audit files
  const slPath = path.join(process.cwd(), 'workspace', 'session_lifecycle.json');
  if (!fs.existsSync(slPath)) throw new Error('session_lifecycle.json not created.');
  const slData = JSON.parse(fs.readFileSync(slPath, 'utf8'));
  if (slData.length < 4) throw new Error(`session_lifecycle.json has ${slData.length} events, expected >=4 (2 create + 2 destroy per round x2).`);
  for (const ev of slData) {
    if (ev.sessionId === undefined) throw new Error('Lifecycle event missing sessionId.');
    if (['apiKey', 'token', 'cookie', 'secret', 'password', 'credential'].some((k) => JSON.stringify(ev).toLowerCase().includes(k))) {
      throw new Error('Lifecycle event may contain sensitive data.');
    }
  }
  console.log(`[PASS] session_lifecycle.json: ${slData.length} events, no secrets`);

  const slMdPath = path.join(process.cwd(), 'workspace', 'session_lifecycle.md');
  if (!fs.existsSync(slMdPath)) throw new Error('session_lifecycle.md not created.');
  console.log('[PASS] session_lifecycle.md created');

  // Verify Preview shows session info
  await evaluate("document.getElementById('topbar-preview').click(); await new Promise((r) => setTimeout(r, 400)); true");
  const previewContent = await evaluate("document.getElementById('preview-session-lifecycle').textContent");
  if (!previewContent.includes('Builder sessionId')) throw new Error('Preview missing Builder sessionId.');
  if (!previewContent.includes('Auditor sessionId')) throw new Error('Preview missing Auditor sessionId.');
  if (!previewContent.includes('Input contract valid')) throw new Error('Preview missing input contract status.');
  console.log('[PASS] Session lifecycle visible in Preview');
  await evaluate("document.getElementById('preview-panel').hidden = true; true");

  console.log('\nsession lifecycle smoke PASS');
}

main()
  .catch((error) => { console.error(`session lifecycle smoke FAIL: ${error.message}`); process.exitCode = 1; })
  .finally(() => { if (ws) try { ws.close(); } catch (_) {} if (electronProcess && !electronProcess.killed) try { electronProcess.kill(); } catch (_) {} });
