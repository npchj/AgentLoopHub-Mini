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

async function setProviders(builder, auditor, supervisor = 'mock') {
  await evaluate(`(async () => {
    const builder = document.getElementById('builder-select');
    const auditor = document.getElementById('auditor-select');
    const supervisor = document.getElementById('supervisor-select');
    builder.value = '${builder}';
    auditor.value = '${auditor}';
    if (supervisor) supervisor.value = '${supervisor}';
    builder.dispatchEvent(new Event('change'));
    auditor.dispatchEvent(new Event('change'));
    if (supervisor) supervisor.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 300));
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

async function expectGateBlocked({ builder, auditor, reviewed, expectedResult, label }) {
  const before = await evaluate(`window.agentLoopHub.state.read()`);
  const blockedRound = Number(before.round_id || 0) + 1;
  await setReviewState(reviewed);
  await setProviders(builder, auditor);
  await clearRoleTerminals();
  await clickRun();
  const state = await waitForState((nextState) => (
    nextState.status === 'BLOCKED' &&
    nextState.last_gate_result === expectedResult &&
    Number(nextState.round_id || 0) === Number(before.round_id || 0)
  ), label);
  const terminals = await terminalText();
  if (terminals.builder.includes('BUILDER_RESULT_PACKET_START') || terminals.auditor.includes('AUDITOR_RESULT_PACKET_START')) {
    throw new Error(`${label} unexpectedly started terminal output.`);
  }
  // FIX18 keeps historical archive files; gate validation now relies on round_id stability and gate log evidence.
  if (expectedResult === 'REAL_PROVIDER_REVIEW_REQUIRED' && terminals.gateStatus !== 'REAL_PROVIDER_REVIEW_REQUIRED') {
    throw new Error(`${label} did not show review-required gate status.`);
  }
  if (expectedResult === 'REAL_PROVIDER_NOT_ENABLED' && terminals.gateStatus !== 'REAL_PROVIDER_NOT_ENABLED_IN_THIS_STAGE') {
    throw new Error(`${label} did not show real-provider-disabled gate status.`);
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
    nextState.last_gate_result === 'PARTIAL_PROVIDER_BLOCKED' &&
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

  await setReviewState(false);
  await setProviders('mock', 'mock');
  const beforeMock = await evaluate(`window.agentLoopHub.state.read()`);
  await clickRun();
  const afterMock = await waitForState((state) => (
    Number(state.round_id || 0) >= Number(beforeMock.round_id || 0) + 1 &&
    state.status === 'READY_FOR_NEXT_ROUND' &&
    state.last_gate_result === 'MOCK_ALLOWED'
  ), 'mock/mock allowed');
  const mockTerminals = await terminalText();
  if (!mockTerminals.builder.includes('BUILDER_RESULT_PACKET_START') || !mockTerminals.auditor.includes('AUDITOR_RESULT_PACKET_START')) {
    throw new Error('Mock/Mock did not start expected mock terminal output.');
  }

  await expectGateBlocked({
    builder: 'opencode',
    auditor: 'mock',
    reviewed: false,
    expectedResult: 'REAL_PROVIDER_REVIEW_REQUIRED',
    label: 'OpenCode/Mock unreviewed'
  });

  await expectGateBlocked({
    builder: 'mock',
    auditor: 'claude',
    reviewed: false,
    expectedResult: 'REAL_PROVIDER_REVIEW_REQUIRED',
    label: 'Mock/Claude unreviewed'
  });

  const reviewedBlocked = await expectGateBlocked({
    builder: 'codex',
    auditor: 'claude',
    reviewed: true,
    expectedResult: 'PARTIAL_PROVIDER_BLOCKED',
    label: 'Codex/Claude reviewed but provider unavailable'
  });
  if (reviewedBlocked.real_cli_integration_enabled !== false) {
    throw new Error('real_cli_integration_enabled was not false.');
  }

  const customBlocked = await expectGateBlocked({
    builder: 'custom',
    auditor: 'mock',
    reviewed: false,
    expectedResult: 'REAL_PROVIDER_REVIEW_REQUIRED',
    label: 'Custom/Mock unreviewed'
  });
  if (customBlocked.real_provider_selected !== true) {
    throw new Error('Custom was not treated as real-like.');
  }

  await setReviewState(false);
  await setProviders('codex', 'mock');
  await clickRun();
  await waitForState((state) => state.last_gate_result === 'REAL_PROVIDER_REVIEW_REQUIRED', 'review clear forces review gate');

  const finalState = readState();
  if (finalState.real_cli_integration_enabled !== false) {
    throw new Error('real CLI integration should remain disabled.');
  }
  if (!finalState.last_loop_log_path.includes('gate_blocked_round_')) {
    throw new Error('final state did not point at gate log.');
  }

  console.log('provider gate smoke PASS');
  console.log('mock/mock allowed with unreviewed prompt PASS');
  console.log('OpenCode/Mock unreviewed blocked PASS');
  console.log('Mock/Claude unreviewed blocked PASS');
  console.log('Codex/Claude reviewed reached provider attempt and blocked honestly PASS');
  console.log('Custom/Mock treated as real-like PASS');
  console.log('gate block avoided node-pty and real CLI PASS');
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
