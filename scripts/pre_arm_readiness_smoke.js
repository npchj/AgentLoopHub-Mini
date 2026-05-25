const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_READY_SMOKE_PORT || 9620);
const timeoutMs = 30000;
let requestId = 1;
let ws, electronProcess;

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
function getJson(url) { return new Promise((resolve, reject) => { const req = http.get(url, res => { let b = ''; res.setEncoding('utf8'); res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } }); }); req.on('error', reject); req.setTimeout(3000, () => req.destroy(new Error('timeout'))); }); }
async function waitForPage() { const s = Date.now(); while (Date.now() - s < timeoutMs) { try { const pages = await getJson(`http://127.0.0.1:${port}/json`); const p = pages.find(i => i.type === 'page' && i.webSocketDebuggerUrl); if (p) return p; } catch (_) { await wait(250); } } throw new Error('Page not found'); }
function connect(url) { return new Promise((resolve, reject) => { ws = new WebSocket(url); ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('connect failed')); }); }
function cdp(method, params = {}) { const id = requestId++; return new Promise((resolve, reject) => { const onMsg = e => { const m = JSON.parse(e.data); if (m.id !== id) return; ws.removeEventListener('message', onMsg); if (m.error) reject(new Error(m.error.message)); else resolve(m.result); }; ws.addEventListener('message', onMsg); ws.send(JSON.stringify({ id, method, params })); }); }
async function evaluate(expr) { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`Eval: ${r.exceptionDetails.text}`); return r.result.value; }

async function main() {
  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], { cwd: process.cwd(), env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const page = await waitForPage(); await connect(page.webSocketDebuggerUrl); await cdp('Runtime.enable');
  await evaluate('new Promise(r => { if (document.readyState === "complete") r(true); else window.addEventListener("load", () => r(true), { once: true }); })');

  const result = await evaluate('window.agentLoopHub.preArm.readiness()');
  if (!result.ok) throw new Error('Readiness IPC failed');

  const r = result.readiness;
  if (r.real_cli_integration_enabled !== false) throw new Error('real_cli_integration_enabled not false');
  if (r.actually_spawned !== false) throw new Error('actually_spawned not false');
  if (r.actually_armed !== false) throw new Error('actually_armed not false');
  if (r.actually_enabled_real_cli !== false) throw new Error('actually_enabled_real_cli not false');
  if (r.next_stage_requires_explicit_approval !== true) throw new Error('next stage must require approval');
  if (r.no_credential_read !== true) throw new Error('credential read not false');
  if (r.full_permission_cannot_bypass !== true) throw new Error('full perm bypass not blocked');
  console.log('[PASS] Readiness: real CLI disabled, actuallySpawned=false, requires approval');

  // Check reports exist
  const jsonP = path.join(process.cwd(), result.reports.json);
  const mdP = path.join(process.cwd(), result.reports.md);
  if (!fs.existsSync(jsonP)) throw new Error('JSON report missing');
  if (!fs.existsSync(mdP)) throw new Error('MD report missing');
  const jsonContent = JSON.parse(fs.readFileSync(jsonP, 'utf8'));
  if (jsonContent.real_cli_integration_enabled !== false) throw new Error('JSON report: real CLI not false');
  console.log('[PASS] Readiness reports (JSON + MD) generated');

  // No secrets
  const jsonStr = JSON.stringify(jsonContent).toLowerCase();
  for (const k of ['apikey', 'token', 'cookie', 'secret', 'password', 'where.exe', '--version']) {
    if (jsonStr.includes(k)) throw new Error(`Readiness report contains: ${k}`);
  }
  console.log('[PASS] Readiness report: no secrets, tokens, cookies, config, PATH');

  // Pre-arm gate via IPC
  const gateResult = await evaluate(`window.agentLoopHub.preArm.gateEvaluate({providerId:'opencode',role:'builder'})`);
  if (!gateResult.ok) throw new Error('Pre-arm gate IPC failed');
  if (gateResult.actuallyArmed !== false) throw new Error('Pre-arm gate: actuallyArmed not false');
  if (gateResult.blocked !== true) throw new Error('Pre-arm gate: should be blocked');
  console.log('[PASS] Pre-arm gate: blocked, actuallyArmed=false');

  console.log('\npre-arm readiness smoke PASS');
}

main().catch(e => { console.error(`readiness smoke FAIL: ${e.message}`); process.exitCode = 1; }).finally(() => { if (ws) try { ws.close(); } catch (_) {} if (electronProcess && !electronProcess.killed) try { electronProcess.kill(); } catch (_) {} });
