const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_DRY_RUN_SMOKE_PORT || 9420);
const timeoutMs = 30000;
const projectRoot = path.resolve(__dirname, '..');
let requestId = 1;
let electronProcess;
let ws;

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('timeout')));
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
  throw new Error('Page debugger target not found.');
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

async function main() {
  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], {
    cwd: projectRoot,
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');
  await evaluate(`new Promise((r) => {
    if (document.readyState === 'complete') r(true);
    else window.addEventListener('load', () => r(true), { once: true });
  })`);

  // TEST 1: Registry validation
  const registryResult = await evaluate(`window.agentLoopHub.provider.registry()`);
  console.log(`Registry: total=${registryResult.totalProviders} valid=${registryResult.validation.valid}`);
  if (!registryResult.ok) throw new Error('Registry IPC failed.');
  if (!registryResult.validation.valid) throw new Error(`Registry schema invalid: ${JSON.stringify(registryResult.validation.errors)}`);
  if (registryResult.totalProviders < 8) throw new Error(`Expected >=8 providers, got ${registryResult.totalProviders}`);
  if (registryResult.validation.mockProviders < 1) throw new Error('No mock providers.');
  if (registryResult.validation.realLikeProviders < 5) throw new Error(`Expected >=5 real-like, got ${registryResult.validation.realLikeProviders}`);
  if (!registryResult.validation.customProviderPresent) throw new Error('Custom provider not found.');
  console.log('[PASS] Provider registry validation');

  // TEST 2: Gate dry-run results
  const dryRunResult = await evaluate(`window.agentLoopHub.provider.gateDryRun({})`);
  if (!dryRunResult.ok) throw new Error('Gate dry-run IPC failed.');
  if (dryRunResult.summary.actuallySpawnedCount !== 0) throw new Error(`Actually spawned count=${dryRunResult.summary.actuallySpawnedCount}, expected 0.`);
  if (dryRunResult.summary.wouldSpawnCount < 10) throw new Error(`Would spawn count=${dryRunResult.summary.wouldSpawnCount}, expected real providers to be scheduler-allowed.`);
  console.log(`Dry-run: total=${dryRunResult.summary.total} allowed=${dryRunResult.summary.allowed} blocked=${dryRunResult.summary.blocked}`);

  // TEST 3: Mock providers allowed in dry-run
  const mockBuilderResult = dryRunResult.results.find((r) => r.providerId === 'mock-builder' && r.requestedRole === 'builder');
  if (!mockBuilderResult) throw new Error('mock-builder/builder result missing.');
  if (!mockBuilderResult.allowed) throw new Error(`mock-builder/builder not allowed: ${mockBuilderResult.reason}`);
  if (mockBuilderResult.actuallySpawned !== false) throw new Error('mock-builder actuallySpawned not false.');

  const mockAuditorResult = dryRunResult.results.find((r) => r.providerId === 'mock-auditor' && r.requestedRole === 'auditor');
  if (!mockAuditorResult) throw new Error('mock-auditor/auditor result missing.');
  if (!mockAuditorResult.allowed) throw new Error(`mock-auditor/auditor not allowed: ${mockAuditorResult.reason}`);
  console.log('[PASS] Mock providers allowed in dry-run');

  // TEST 4: Real-like providers allowed in dry-run; availability is checked at launch time
  const realIds = ['opencode', 'codex', 'claude', 'gemini', 'goose'];
  for (const id of realIds) {
    const resultB = dryRunResult.results.find((r) => r.providerId === id && r.requestedRole === 'builder');
    const resultA = dryRunResult.results.find((r) => r.providerId === id && r.requestedRole === 'auditor');
    if (!resultB) throw new Error(`${id}/builder result missing.`);
    if (!resultA) throw new Error(`${id}/auditor result missing.`);
    if (!resultB.allowed) throw new Error(`${id}/builder not scheduler-allowed: ${resultB.reason}`);
    if (!resultA.allowed) throw new Error(`${id}/auditor not scheduler-allowed: ${resultA.reason}`);
    if (resultB.actuallySpawned !== false) throw new Error(`${id}/builder actuallySpawned not false.`);
    if (resultA.actuallySpawned !== false) throw new Error(`${id}/auditor actuallySpawned not false.`);
    if (resultB.wouldSpawn !== true) throw new Error(`${id}/builder wouldSpawn not true.`);
    if (resultA.wouldSpawn !== true) throw new Error(`${id}/auditor wouldSpawn not true.`);
    console.log(`[PASS] ${id}/builder scheduler-allowed, ${id}/auditor scheduler-allowed`);
  }

  // TEST 5: Custom provider is scheduler-allowed; command availability decides actual launch
  const customResults = dryRunResult.results.filter((r) => r.providerId === 'custom');
  for (const cr of customResults) {
    if (!cr.allowed) throw new Error(`custom/${cr.requestedRole} not scheduler-allowed: ${cr.reason}`);
    if (cr.actuallySpawned !== false) throw new Error(`custom/${cr.requestedRole} actuallySpawned not false.`);
    if (cr.wouldSpawn !== true) throw new Error(`custom/${cr.requestedRole} wouldSpawn not true.`);
  }
  console.log('[PASS] Custom provider scheduler-allowed in all roles');

  // TEST 6: Audit file written
  if (!dryRunResult.auditPath) throw new Error('auditPath not set.');
  const auditFullPath = path.join(projectRoot, dryRunResult.auditPath);
  if (!fs.existsSync(auditFullPath)) throw new Error(`Audit file not found: ${auditFullPath}`);
  const auditContent = JSON.parse(fs.readFileSync(auditFullPath, 'utf8'));
  if (!auditContent.events || auditContent.events.length === 0) throw new Error('Audit file has no events.');
  for (const ev of auditContent.events) {
    if (ev.actuallySpawned !== false) throw new Error(`Audit event ${ev.providerId}/${ev.role}: actuallySpawned=${ev.actuallySpawned}`);
    if (['apiKey', 'token', 'cookie', 'secret', 'password'].some((k) => JSON.stringify(ev).toLowerCase().includes(k))) {
      throw new Error(`Audit event ${ev.providerId}/${ev.role} may contain sensitive data.`);
    }
  }
  console.log(`[PASS] Dry-run audit written: ${auditContent.events.length} events`);

  // TEST 7: full permission is not a separate real-CLI arm gate
  const dryRunWithFullPerm = await evaluate(`window.agentLoopHub.provider.gateDryRun({fullPermissionStateOnly:true,nextPromptReviewed:true})`);
  const opencodeWithFullPerm = dryRunWithFullPerm.results.find((r) => r.providerId === 'opencode' && r.requestedRole === 'builder');
  if (!opencodeWithFullPerm) throw new Error('opencode/builder missing in full-perm dry-run.');
  if (!opencodeWithFullPerm.allowed) throw new Error('opencode was blocked by a full-permission/arm split.');
  console.log('[PASS] Full permission is not a separate provider arm gate in dry-run');

  console.log('');
  console.log('provider gate dry-run smoke PASS');
}

main()
  .catch((error) => {
    console.error(`provider gate dry-run smoke FAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) ws.close();
    if (electronProcess && !electronProcess.killed) electronProcess.kill();
  });
