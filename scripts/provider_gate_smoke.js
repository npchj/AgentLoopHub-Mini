const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_PROVIDER_GATE_SMOKE_PORT || 9341);
const timeoutMs = 20000;
let requestId = 1;
let electronProcess;
let ws;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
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
      if (page) {
        return page;
      }
    } catch (_error) {
      await wait(250);
    }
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
      if (message.id !== id) {
        return;
      }
      ws.removeEventListener('message', onMessage);
      if (message.error) {
        reject(new Error(`${method} failed: ${message.error.message}`));
      } else {
        resolve(message.result);
      }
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

function readState() {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'workspace', 'state.json'), 'utf8'));
}

function assertNoRoundArtifacts(roundId) {
  const label = String(roundId).padStart(3, '0');
  const builderPath = path.join(process.cwd(), 'workspace', 'archive', `builder_output_round_${label}.md`);
  const auditorPath = path.join(process.cwd(), 'workspace', 'archive', `auditor_output_round_${label}.md`);
  if (fs.existsSync(builderPath) || fs.existsSync(auditorPath)) {
    throw new Error(`Gate-blocked run created round artifacts for ${label}.`);
  }
}

function assertFileContains(filePath, expectedText) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Expected file not created: ${filePath}`);
  }
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text.includes(expectedText)) {
    throw new Error(`File ${filePath} missing ${expectedText}.`);
  }
}

async function waitForState(predicate, label) {
  const started = Date.now();
  while (Date.now() - started < 12000) {
    const value = await evaluate(`window.agentLoopHub.state.read()`);
    if (predicate(value)) {
      return value;
    }
    await wait(200);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function waitForRendererReady() {
  const started = Date.now();
  while (Date.now() - started < 12000) {
    const ready = await evaluate(`document.getElementById('renderer-ready')?.textContent === 'true'`);
    if (ready) return;
    await wait(150);
  }
  throw new Error('Timed out waiting for renderer ready.');
}

async function setProviders(builder, auditor, supervisor = 'mock') {
  await evaluate(`(async () => {
    const builder = document.getElementById('builder-select');
    const auditor = document.getElementById('auditor-select');
    const supervisor = document.getElementById('supervisor-select');
    builder.value = '${builder}';
    auditor.value = '${auditor}';
    if (supervisor) supervisor.value = '${supervisor}';
    return true;
  })()`);
}

async function clickRun() {
  await evaluate(`document.getElementById('run-one-round').click(); true`);
}

async function clearRoleTerminals() {
  await evaluate(`['builder-clear', 'auditor-clear', 'supervisor-clear'].forEach((id) => {
    const button = document.getElementById(id);
    if (button) button.click();
  }); true`);
}

async function setReviewState(reviewed) {
  const buttonId = reviewed ? 'settings-mark-reviewed' : 'settings-clear-reviewed';
  await evaluate(`document.getElementById('${buttonId}').click(); true`);
  await waitForState((state) => state.next_prompt_reviewed === reviewed, `next prompt reviewed=${reviewed}`);
}

async function terminalText() {
  return evaluate(`({
    builder: document.getElementById('builder-terminal')?.innerText || '',
    auditor: document.getElementById('auditor-terminal')?.innerText || '',
    gateStatus: document.getElementById('gate-status')?.textContent || '',
    lastGateResult: document.getElementById('last-gate-result')?.textContent || '',
    blockedReason: document.getElementById('blocked-reason')?.textContent || ''
  })`);
}

async function resetSmokeState(targetDir) {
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
      project_directory: targetDir,
      target_dir: targetDir,
      last_ipc_project_dir: targetDir
    });
    return true;
  })()`);
}

async function expectGateBlocked({ builder, auditor, supervisor = 'mock', reviewed, expectedResult, label }) {
  const before = await evaluate(`window.agentLoopHub.state.read()`);
  await setReviewState(reviewed);
  await setProviders(builder, auditor);
  await clearRoleTerminals();
  const runResult = await evaluate(`window.agentLoopHub.loop.runOneRound({
    projectDir: ${JSON.stringify(before.target_dir || before.project_directory || '')},
    targetDir: ${JSON.stringify(before.target_dir || before.project_directory || '')},
    builderProvider: ${JSON.stringify(builder)},
    auditorProvider: ${JSON.stringify(auditor)},
    supervisorProvider: ${JSON.stringify(supervisor)}
  })`);
  const state = runResult && runResult.state ? runResult.state : await evaluate(`window.agentLoopHub.state.read()`);
  if (!(
    state.status === 'BLOCKED' &&
    state.last_gate_result === expectedResult &&
    Number(state.round_id || 0) <= Number(before.round_id || 0)
  )) {
    throw new Error(`${label} did not enter expected gate block: ${JSON.stringify({ status: state.status, last_gate_result: state.last_gate_result, round_id: state.round_id, before_round_id: before.round_id })}`);
  }
  const terminals = await terminalText();
  if (terminals.builder.includes('BUILDER_RESULT_PACKET_START') || terminals.auditor.includes('AUDITOR_RESULT_PACKET_START')) {
    throw new Error(`${label} unexpectedly started terminal output.`);
  }
  // FIX18 keeps historical archive files; gate validation now relies on round_id stability and gate log evidence.
  if (expectedResult === 'PROVIDER_UNAVAILABLE' && state.gate_status !== 'PROVIDER_UNAVAILABLE' && terminals.gateStatus !== 'PROVIDER_UNAVAILABLE') {
    throw new Error(`${label} did not show provider-unavailable gate status.`);
  }
  if (!state.last_loop_log_path || !state.last_loop_log_path.includes('gate_blocked_round_')) {
    throw new Error(`${label} did not record a gate log path.`);
  }
  const gateLog = fs.readFileSync(path.join(process.cwd(), state.last_loop_log_path), 'utf8');
  for (const required of [
    `gate_result=${expectedResult}`,
    'action_taken=BLOCKED_RECOVERY_REQUIRED',
    'NODE_PTY_STARTED=false',
    'REAL_CLI_STARTED=false'
  ]) {
    if (!gateLog.includes(required)) {
      throw new Error(`${label} gate log missing ${required}.`);
    }
  }
  return state;
}

async function expectProviderAttemptBlocked({ builder, auditor, supervisor = 'mock', reviewed, label }) {
  const before = await evaluate(`window.agentLoopHub.state.read()`);
  await setReviewState(reviewed);
  await setProviders(builder, auditor, supervisor);
  await clearRoleTerminals();
  await clickRun();
  return waitForState((nextState) => (
    nextState.status === 'BLOCKED' &&
    nextState.last_gate_result === 'PROVIDER_UNAVAILABLE' &&
    Number(nextState.round_id || 0) >= Number(before.round_id || 0) + 1
  ), label);
}

async function main() {
  electronProcess = spawn(electronPath, [
    `--remote-debugging-port=${port}`,
    '.'
  ], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      ELECTRON_ENABLE_LOGGING: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');

  await evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') resolve(true);
    else window.addEventListener('load', () => resolve(true), { once: true });
  })`);
  await waitForRendererReady();

  const targetDir = path.join(process.cwd(), 'workspace', 'provider_gate_smoke_target');
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  await resetSmokeState(targetDir);

  await setReviewState(false);
  await setProviders('mock', 'mock');
  const beforeMock = await evaluate(`window.agentLoopHub.state.read()`);
  await clickRun();
  const afterMock = await waitForState((state) => (
    Number(state.round_id || 0) >= Number(beforeMock.round_id || 0) + 1 &&
    (state.status === 'READY_FOR_NEXT_ROUND' || state.status === 'NEEDS_FIX') &&
    state.last_gate_result === 'MOCK_ALLOWED'
  ), 'mock/mock allowed');
  const mockRoundLabel = String(afterMock.round_id).padStart(3, '0');
  assertFileContains(path.join(process.cwd(), 'workspace', 'archive', `builder_output_round_${mockRoundLabel}.md`), 'BUILDER_RESULT_PACKET_START');
  assertFileContains(path.join(process.cwd(), 'workspace', 'archive', `auditor_output_round_${mockRoundLabel}.md`), 'AUDITOR_RESULT_PACKET_START');

  await expectGateBlocked({
    builder: 'opencode',
    auditor: 'mock',
    reviewed: false,
    expectedResult: 'PROVIDER_UNAVAILABLE',
    label: 'OpenCode/Mock unavailable'
  });

  await expectGateBlocked({
    builder: 'mock',
    auditor: 'claude',
    reviewed: false,
    expectedResult: 'PROVIDER_UNAVAILABLE',
    label: 'Mock/Claude unavailable'
  });

  const reviewedBlocked = await expectGateBlocked({
    builder: 'codex',
    auditor: 'claude',
    reviewed: true,
    expectedResult: 'PROVIDER_UNAVAILABLE',
    label: 'Codex/Claude reviewed provider unavailable'
  });
  if (reviewedBlocked.real_cli_integration_enabled !== false) {
    throw new Error('real_cli_integration_enabled was not false.');
  }

  const customBlocked = await expectGateBlocked({
    builder: 'custom',
    auditor: 'mock',
    reviewed: false,
    expectedResult: 'PROVIDER_UNAVAILABLE',
    label: 'Custom/Mock unavailable'
  });
  if (customBlocked.real_provider_selected !== true) {
    throw new Error('Custom was not treated as real-like.');
  }

  await setReviewState(false);
  await setProviders('codex', 'mock');
  await clickRun();
  await waitForState((state) => state.last_gate_result === 'PROVIDER_UNAVAILABLE', 'review clear still preserves provider unavailable block');

  const finalState = readState();
  if (finalState.real_cli_integration_enabled !== true) {
    throw new Error('real CLI integration should be scheduler-enabled for selected real provider.');
  }
  if (!finalState.last_loop_log_path.includes('provider_unavailable_') && !finalState.last_loop_log_path.includes('gate_blocked_round_')) {
    throw new Error('final state did not point at gate log.');
  }

  console.log('provider gate smoke PASS');
  console.log('mock/mock allowed with unreviewed prompt PASS');
  console.log('OpenCode/Mock provider unavailable block PASS');
  console.log('Mock/Claude provider unavailable block PASS');
  console.log('Codex/Claude reviewed provider unavailable block PASS');
  console.log('Custom/Mock treated as real-like PASS');
  console.log('provider unavailable avoided node-pty and real CLI PASS');
  console.log(`mock_round=${afterMock.round_id}`);
}

main()
  .catch((error) => {
    console.error(`provider gate smoke FAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) {
      ws.close();
    }
    if (electronProcess && !electronProcess.killed) {
      electronProcess.kill();
    }
  });
