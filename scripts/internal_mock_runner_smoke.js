const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_INTERNAL_MOCK_PORT || 9366);
const timeoutMs = 30000;
let requestId = 1;
let electronProcess;
let ws;

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('request timed out')));
  });
}

async function waitForPage() {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const pages = await getJson(`http://127.0.0.1:${port}/json`);
      const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch (_) { await wait(250); }
  }
  throw new Error('Electron page did not expose a debugger target in time.');
}

function connect(webSocketDebuggerUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(webSocketDebuggerUrl);
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('Could not connect to Electron debugger websocket.'));
  });
}

function cdp(method, params = {}) {
  const id = requestId++;
  return new Promise((resolve, reject) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      ws.removeEventListener('message', onMessage);
      if (message.error) reject(new Error(`${method} failed: ${message.error.message}`));
      else resolve(message.result);
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (result.exceptionDetails) {
    throw new Error(`Evaluation failed: ${result.exceptionDetails.text}`);
  }
  return result.result.value;
}

async function waitForState(predicate, label) {
  const started = Date.now();
  while (Date.now() - started < 20000) {
    const value = await evaluate('window.agentLoopHub.state.read()');
    if (predicate(value)) return value;
    await wait(200);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

function assertFileContains(filePath, expectedText) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Expected file was not created: ${filePath}`);
  }
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text.includes(expectedText)) {
    throw new Error(`Expected ${filePath} to contain ${expectedText}`);
  }
}

async function resetForMockRun(targetDir) {
  await evaluate(`(async () => {
    const targetDir = ${JSON.stringify(targetDir)};
    const projectInput = document.getElementById('project-dir');
    if (projectInput) projectInput.value = targetDir;
    for (const [id, value] of [['builder-select', 'mock'], ['auditor-select', 'mock'], ['supervisor-select', 'mock']]) {
      const select = document.getElementById(id);
      if (select) select.value = value;
    }
    const state = await window.agentLoopHub.state.read();
    await window.agentLoopHub.state.write({
      ...state,
      round_id: 0,
      currentRound: 0,
      completed_rounds: 0,
      fail_count: 0,
      taskQueue: [],
      loopState: {},
      status: 'IDLE',
      blocked: false,
      blocked_reason: '',
      selected_builder_provider: 'mock',
      selected_auditor_provider: 'mock',
      selected_supervisor_provider: 'mock',
      real_provider_selected: false,
      real_cli_integration_enabled: false,
      real_cli_manual_arm_state: 'DISARMED',
      real_cli_spawn_allowed: false,
      real_cli_started: false,
      node_pty_started: false,
      project_directory: targetDir,
      target_dir: targetDir,
      last_ipc_project_dir: targetDir
    });
    return true;
  })()`);
}

async function main() {
  const targetDir = path.join(process.cwd(), 'workspace', 'internal_mock_target');
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  electronProcess = spawn(electronPath, [
    `--remote-debugging-port=${port}`,
    '.'
  ], {
    cwd: process.cwd(),
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');

  await evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') resolve(true);
    else window.addEventListener('load', () => resolve(true), { once: true });
  })`);
  await waitForState(() => true, 'state readable');
  await resetForMockRun(targetDir);

  const result = await evaluate(`window.agentLoopHub.loop.runOneRound({
    projectDir: ${JSON.stringify(targetDir)},
    targetDir: ${JSON.stringify(targetDir)},
    builderProvider: 'mock',
    auditorProvider: 'mock',
    supervisorProvider: 'mock'
  })`);
  if (!result || !result.ok) {
    throw new Error(`Mock round did not return ok: ${JSON.stringify(result && { reason: result.reason, errorCode: result.errorCode })}`);
  }

  const resultState = await waitForState((state) => (
    Number(state.round_id || 0) >= 1 &&
    (state.status === 'NEEDS_FIX' || state.status === 'READY_FOR_NEXT_ROUND') &&
    state.last_gate_result === 'MOCK_ALLOWED'
  ), 'mock provider adapter round complete');

  const roundLabel = String(resultState.round_id).padStart(3, '0');
  const archiveDir = path.join(process.cwd(), 'workspace', 'archive');

  assertFileContains(path.join(archiveDir, `builder_output_round_${roundLabel}.md`), 'FIX19-INTERNAL-MOCK-BUILDER');
  assertFileContains(path.join(archiveDir, `builder_output_round_${roundLabel}.md`), 'BUILDER_RESULT_PACKET_START');
  assertFileContains(path.join(archiveDir, `auditor_output_round_${roundLabel}.md`), 'FIX19-INTERNAL-MOCK-AUDITOR');
  assertFileContains(path.join(archiveDir, `auditor_output_round_${roundLabel}.md`), 'AUDITOR_RESULT_PACKET_END');
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${roundLabel}.log`), 'gate_result=MOCK_ALLOWED');
  assertFileContains(path.join(process.cwd(), 'workspace', 'memory_latest.md'), 'targetDir=');
  assertFileContains(path.join(process.cwd(), 'workspace', 'handoff_latest.md'), 'targetDir=');

  for (const relativePath of [
    'package.json',
    path.join('src', 'normalizeTitle.js'),
    path.join('tests', 'run_all_tests.js'),
    'README.md',
    'ROUND_LOG.md',
    path.join('agentloophub_evidence', `round${Number(resultState.round_id)}_builder.txt`),
    path.join('agentloophub_evidence', `round${Number(resultState.round_id)}_auditor.txt`),
    path.join('agentloophub_evidence', `round${Number(resultState.round_id)}_supervisor.txt`)
  ]) {
    if (!fs.existsSync(path.join(targetDir, relativePath))) {
      throw new Error(`Target evidence missing: ${relativePath}`);
    }
  }

  if (resultState.real_cli_integration_enabled !== false || resultState.real_cli_started === true) {
    throw new Error('Mock run unexpectedly enabled or started Real CLI.');
  }

  console.log('internal mock runner smoke PASS');
  console.log('mock provider adapter Builder packet PASS');
  console.log('mock provider adapter Auditor packet PASS');
  console.log('archive/log/state update PASS');
  console.log('memory/handoff/next prompt update PASS');
  console.log('targetDir evidence write PASS');
  console.log('real CLI not started PASS');
  console.log(`mock_round=${resultState.round_id}`);
}

main()
  .catch((error) => {
    console.error(`internal mock runner smoke FAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) ws.close();
    if (electronProcess && !electronProcess.killed) electronProcess.kill();
  });
