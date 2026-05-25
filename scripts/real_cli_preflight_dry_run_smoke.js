const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_PREFLIGHT_SMOKE_PORT || 9520);
const timeoutMs = 30000;
let requestId = 1;
let electronProcess;
let ws;

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } }); });
    req.on('error', reject); req.setTimeout(3000, () => req.destroy(new Error('timeout')));
  });
}
async function waitForPage() { const s = Date.now(); while (Date.now() - s < timeoutMs) { try { const pages = await getJson(`http://127.0.0.1:${port}/json`); const p = pages.find((i) => i.type === 'page' && i.webSocketDebuggerUrl); if (p) return p; } catch (_) { await wait(250); } } throw new Error('Page not found.'); }
function connect(url) { return new Promise((resolve, reject) => { ws = new WebSocket(url); ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('connect failed')); }); }
function cdp(method, params = {}) { const id = requestId++; return new Promise((resolve, reject) => { const onMsg = (e) => { const m = JSON.parse(e.data); if (m.id !== id) return; ws.removeEventListener('message', onMsg); if (m.error) reject(new Error(m.error.message)); else resolve(m.result); }; ws.addEventListener('message', onMsg); ws.send(JSON.stringify({ id, method, params })); }); }
async function evaluate(expr) { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`Eval: ${r.exceptionDetails.text}`); return r.result.value; }

async function main() {
  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], { cwd: process.cwd(), env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const page = await waitForPage(); await connect(page.webSocketDebuggerUrl); await cdp('Runtime.enable');
  await evaluate('new Promise((r) => { if (document.readyState === "complete") r(true); else window.addEventListener("load", () => r(true), { once: true }); })');

  const result = await evaluate('window.agentLoopHub.realCli.preflightDryRun()');
  if (!result.ok) throw new Error('Preflight IPC failed.');
  console.log(`Preflight: total=${result.total} allowed=${result.allowed} blocked=${result.blocked}`);

  // Mock allowed
  const mockB = result.results.find((r) => r.providerId === 'mock-builder' && r.role === 'builder');
  if (!mockB) throw new Error('mock-builder/builder missing');
  if (!mockB.allowed) throw new Error(`mock-builder not allowed: ${mockB.reason}`);
  console.log('[PASS] mock-builder preflight allowed');

  // Real-like blocked
  for (const id of ['opencode', 'codex', 'claude', 'gemini', 'goose']) {
    const r = result.results.find((x) => x.providerId === id && x.role === 'builder');
    if (!r) throw new Error(`${id}/builder missing`);
    if (r.allowed) throw new Error(`${id} preflight allowed: ${r.reason}`);
    if (r.wouldSpawn !== false) throw new Error(`${id} wouldSpawn not false`);
    if (r.actuallySpawned !== false) throw new Error(`${id} actuallySpawned not false`);
    console.log(`[PASS] ${id} preflight blocked`);
  }

  // Custom blocked
  const customR = result.results.find((r) => r.providerId === 'custom');
  if (customR.allowed) throw new Error('Custom preflight allowed');
  console.log('[PASS] Custom preflight blocked');

  // Audit written
  if (!result.auditPath) throw new Error('auditPath missing');
  const auditFull = path.join(process.cwd(), result.auditPath);
  if (!fs.existsSync(auditFull)) throw new Error(`Preflight audit not found: ${auditFull}`);
  const audit = JSON.parse(fs.readFileSync(auditFull, 'utf8'));
  if (audit.events.length !== result.total) throw new Error(`Audit events count mismatch: ${audit.events.length} vs ${result.total}`);
  for (const ev of audit.events) {
    if (ev.actuallySpawned !== false) throw new Error(`Audit event ${ev.providerId}: actuallySpawned=${ev.actuallySpawned}`);
    const sensitive = JSON.stringify(ev).toLowerCase();
    if (['apikey', 'token', 'cookie', 'secret', 'password', 'credential', 'global_config', 'shell_profile'].some((k) => sensitive.includes(k))) {
      throw new Error(`Preflight audit for ${ev.providerId} may contain sensitive data`);
    }
  }
  console.log(`[PASS] Preflight audit: ${audit.events.length} events, no secrets`);

  console.log('\nreal CLI preflight dry-run smoke PASS');
}

main().catch((e) => { console.error(`preflight smoke FAIL: ${e.message}`); process.exitCode = 1; }).finally(() => { if (ws) try { ws.close(); } catch (_) {} if (electronProcess && !electronProcess.killed) try { electronProcess.kill(); } catch (_) {} });
