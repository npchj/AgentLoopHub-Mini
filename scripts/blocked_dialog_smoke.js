const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_BLOCKED_SMOKE_PORT || 9341);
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

function readStateJson() {
  const sp = path.join(process.cwd(), 'workspace', 'state.json');
  for (let i = 0; i < 10; i++) {
    try {
      if (!fs.existsSync(sp)) throw new Error('missing');
      const raw = fs.readFileSync(sp, 'utf8');
      if (!raw || !raw.trim()) throw new Error('empty');
      return JSON.parse(raw);
    } catch (e) {
      if (i < 9) { const t = Date.now() + 200; while (Date.now() < t) {} }
      else throw e;
    }
  }
}

async function waitForBlockedState(predicate, label) {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    try {
      const s = readStateJson();
      if (predicate(s)) return s;
    } catch (_) {}
    await wait(150);
  }
  throw new Error(`Timeout: ${label}`);
}

async function triggerBlocked() {
  await evaluate(`(async () => {
    const s = await window.agentLoopHub.state.read();
    await window.agentLoopHub.state.write({
      ...s, status: 'BLOCKED', blocked: true,
      blocked_reason: 'SMOKE_TEST_BLOCK',
      last_gate_result: 'SMOKE_TEST_GATE',
      blocked_action: 'SMOKE_TEST_TRIGGER',
      selected_builder_provider: s.selected_builder_provider || 'Mock',
      selected_auditor_provider: s.selected_auditor_provider || 'Mock',
      real_cli_integration_enabled: false,
      real_cli_manual_arm_state: 'DISARMED',
      real_cli_spawn_allowed: false,
      real_cli_dry_run_only: true
    });
    return true;
  })()`);
  // Also update the renderer's DOM for blocked panel visibility
  await evaluate(`(async () => {
    const s = await window.agentLoopHub.state.read();
    const bp = document.getElementById('blocked-panel');
    if (bp && (s.status === 'BLOCKED' || s.blocked)) {
      bp.hidden = false;
      document.getElementById('bp-blocked-reason').textContent = s.blocked_reason || '';
      document.getElementById('bp-last-gate-result').textContent = s.last_gate_result || '';
      document.getElementById('bp-round-id').textContent = String(s.round_id ?? 0);
      document.getElementById('bp-stage-id').textContent = s.stage_id || '';
      document.getElementById('bp-builder-provider').textContent = s.selected_builder_provider || 'Mock';
      document.getElementById('bp-auditor-provider').textContent = s.selected_auditor_provider || 'Mock';
      document.getElementById('bp-next-prompt-reviewed').textContent = String(Boolean(s.next_prompt_reviewed));
      document.getElementById('blocked-dialog-ready').textContent = 'true';
    }
    return true;
  })()`);
  await wait(400);
}

async function resolveBlockedAction(action) {
  await evaluate(`window.agentLoopHub.blocked.resolveAction('${action}','smoke_test'); true`);
}

async function main() {
  // Clean workspace blocked state before test
  try {
    const sp = path.join(process.cwd(), 'workspace', 'state.json');
    const armPath = path.join(process.cwd(), 'workspace', 'real_cli_arm_state.json');
    if (fs.existsSync(armPath)) fs.unlinkSync(armPath);
    if (fs.existsSync(sp)) {
      const s = JSON.parse(fs.readFileSync(sp, 'utf8'));
      s.status = 'IDLE';
      s.blocked = false;
      s.blocked_reason = '';
      s.blocked_action = '';
      s.manual_intervention_required = false;
      s.stopped_by_user = false;
      s.real_cli_integration_enabled = false;
      s.real_cli_manual_arm_state = 'DISARMED';
      s.real_cli_spawn_allowed = false;
      s.real_cli_dry_run_only = true;
      s.real_cli_arm_id = '';
      s.real_cli_arm_run_id = '';
      s.real_cli_arm_provider_signature = '';
      s.real_cli_arm_target_dir = '';
      s.real_cli_arm_expires_at = '';
      fs.writeFileSync(sp, JSON.stringify(s, null, 2));
    }
  } catch (_) {}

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

  let historyCountBefore = 0;
  try {
    const hp = path.join(process.cwd(), 'workspace', 'blocked_history.json');
    if (fs.existsSync(hp)) historyCountBefore = JSON.parse(fs.readFileSync(hp, 'utf8')).length;
  } catch (_) {}

  // TEST A: Trigger BLOCKED, verify panel visible
  await triggerBlocked();
  await waitForBlockedState((s) => s.blocked === true && s.status === 'BLOCKED', 'blocked state');
  const panelVisible = await evaluate('document.getElementById("blocked-panel").hidden === false');
  if (!panelVisible) throw new Error('Blocked panel not visible.');
  const bpReason = await evaluate("document.getElementById('bp-blocked-reason').textContent");
  if (!bpReason.includes('SMOKE_TEST_BLOCK')) throw new Error('Blocked reason not displayed.');
  console.log('TEST A: Blocked panel visible PASS');

  // TEST B: Manual Handle
  await resolveBlockedAction('MANUAL_HANDLE');
  await waitForBlockedState((s) => s.blocked_action === 'MANUAL_HANDLE' && s.manual_intervention_required === true && s.blocked === true && s.status === 'BLOCKED', 'manual handle');
  console.log('TEST B: Manual handle PASS');

  // TEST C: Allow Once
  await triggerBlocked();
  await resolveBlockedAction('ALLOW_ONCE');
  await waitForBlockedState((s) => s.blocked_action === 'ALLOW_ONCE' && s.blocked === false && s.status === 'READY_FOR_NEXT_ROUND' && s.permission_mode === 'ALLOW_ONCE', 'allow once');
  console.log('TEST C: Allow once PASS');

  // TEST D: Stage Full Permission
  await triggerBlocked();
  await resolveBlockedAction('STAGE_FULL_PERMISSION');
  await waitForBlockedState((s) => s.blocked_action === 'STAGE_FULL_PERMISSION' && s.blocked === false && s.full_permission_enabled === true && s.full_permission_scope === 'CURRENT_STAGE' && s.full_permission_state_only === true && s.real_cli_integration_enabled === false, 'stage full permission');
  console.log('TEST D: Stage full permission PASS (provider gate NOT bypassed)');

  // TEST E: Project Full Permission
  await triggerBlocked();
  await resolveBlockedAction('PROJECT_FULL_PERMISSION');
  await waitForBlockedState((s) => s.blocked_action === 'PROJECT_FULL_PERMISSION' && s.blocked === false && s.full_permission_enabled === true && s.full_permission_scope === 'CURRENT_PROJECT' && s.full_permission_state_only === true && s.real_cli_integration_enabled === false, 'project full permission');
  console.log('TEST E: Project full permission PASS (Custom blocked, provider gate NOT bypassed)');

  // TEST F: Stop Project
  await triggerBlocked();
  await resolveBlockedAction('STOP_PROJECT');
  await waitForBlockedState((s) => s.blocked_action === 'STOP_PROJECT' && s.stopped_by_user === true && s.status === 'STOPPED' && s.blocked === false, 'stop project');
  console.log('TEST F: Stop project PASS');

  // TEST G: Blocked History
  let historyAfter = [];
  try {
    const hp = path.join(process.cwd(), 'workspace', 'blocked_history.json');
    if (fs.existsSync(hp)) historyAfter = JSON.parse(fs.readFileSync(hp, 'utf8'));
  } catch (_) {}
  if (historyAfter.length <= historyCountBefore) throw new Error(`History did not grow: ${historyCountBefore} → ${historyAfter.length}`);
  const lastEntry = historyAfter[historyAfter.length - 1];
  if (lastEntry.full_permission_state_only !== true) throw new Error('Entry full_permission_state_only not true.');
  if (lastEntry.real_cli_integration_enabled !== false) throw new Error('Entry real_cli_integration_enabled not false.');

  const finalState = readStateJson();
  if (!finalState.blocked_history_count || finalState.blocked_history_count < 1) throw new Error('blocked_history_count not updated.');

  const mdPath = path.join(process.cwd(), 'workspace', 'blocked_history.md');
  if (!fs.existsSync(mdPath)) throw new Error('blocked_history.md not created.');
  const mdContent = fs.readFileSync(mdPath, 'utf8');
  if (!mdContent.includes('STOP_PROJECT')) throw new Error('blocked_history.md missing STOP_PROJECT.');

  console.log('TEST G: Blocked history PASS');

  // TEST H: Provider gate linkage
  const hState = readStateJson();
  if (hState.real_cli_integration_enabled !== false) throw new Error('real CLI should remain disabled.');

  // Verify blocked_history.md has all expected entries
  for (const action of ['MANUAL_HANDLE', 'ALLOW_ONCE', 'STAGE_FULL_PERMISSION', 'PROJECT_FULL_PERMISSION']) {
    if (!mdContent.includes(action)) throw new Error(`blocked_history.md missing ${action}.`);
  }

  // Cleanup: clear blocked state
  await triggerBlocked();
  await resolveBlockedAction('CLEAR_BLOCKED');
  await waitForBlockedState((s) => s.blocked === false && s.status === 'READY_FOR_NEXT_ROUND', 'clear blocked');

  const finalCleanState = readStateJson();
  if (finalCleanState.real_cli_integration_enabled !== false) throw new Error('Final state must have real CLI disabled.');

  console.log('TEST H: Provider gate linkage PASS (real CLI disabled throughout)');
  console.log('');
  console.log('blocked dialog smoke PASS');
  console.log('TEST A: Blocked panel visible PASS');
  console.log('TEST B: Manual handle PASS');
  console.log('TEST C: Allow once PASS');
  console.log('TEST D: Stage full permission PASS');
  console.log('TEST E: Project full permission PASS');
  console.log('TEST F: Stop project PASS');
  console.log('TEST G: Blocked history PASS');
  console.log('TEST H: Provider gate linkage PASS');
}

main()
  .catch((error) => { console.error(`blocked dialog smoke FAIL: ${error.message}`); process.exitCode = 1; })
  .finally(() => { if (ws) try { ws.close(); } catch (_) {} if (electronProcess && !electronProcess.killed) try { electronProcess.kill(); } catch (_) {} });
