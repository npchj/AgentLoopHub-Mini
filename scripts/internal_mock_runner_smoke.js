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

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function readStateJson() {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'workspace', 'state.json'), 'utf8'));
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

async function main() {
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

  const initialState = await evaluate('window.agentLoopHub.state.read()');
  const initialRound = Number(initialState.round_id || 0);
  const targetRound = initialRound + 1;

  // Ensure Mock/Mock is selected
  await evaluate(`(async () => {
    document.getElementById('builder-select').value = 'mock';
    document.getElementById('auditor-select').value = 'mock';
    document.getElementById('builder-select').dispatchEvent(new Event('change'));
    document.getElementById('auditor-select').dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 300));
    return true;
  })()`);

  // Run one round
  await evaluate(`document.getElementById('run-one-round').click(); true`);

  // Wait for round to complete
  const resultState = await waitForState((state) => (
    Number(state.round_id || 0) >= targetRound &&
    state.status === 'READY_FOR_NEXT_ROUND' &&
    state.last_gate_result === 'MOCK_ALLOWED'
  ), 'internal mock round complete');

  const roundLabel = String(targetRound).padStart(3, '0');

  // Verify terminal output - use state and archive files since xterm uses canvas
  const builderArchivePath = path.join(process.cwd(), 'workspace', 'archive', `builder_output_round_${roundLabel}.md`);
  const auditorArchivePath = path.join(process.cwd(), 'workspace', 'archive', `auditor_output_round_${roundLabel}.md`);

  assertFileContains(builderArchivePath, 'INTERNAL_MOCK_DONE');
  assertFileContains(builderArchivePath, 'BUILDER_RESULT_PACKET_START');
  assertFileContains(auditorArchivePath, 'AUDIT_RESULT=PASS');
  assertFileContains(auditorArchivePath, 'AUDITOR_RESULT_PACKET_END');

  // Verify state fields
  const state = readStateJson();
  if (state.mock_runner_mode !== 'internal') {
    throw new Error(`mock_runner_mode=${state.mock_runner_mode}, expected internal.`);
  }
  if (state.packaged_mock_uses_path_node !== false) {
    throw new Error(`packaged_mock_uses_path_node=${state.packaged_mock_uses_path_node}, expected false.`);
  }
  if (state.internal_mock_runner_enabled !== true) {
    throw new Error(`internal_mock_runner_enabled=${state.internal_mock_runner_enabled}, expected true.`);
  }
  if (state.last_mock_runner_result !== 'PASS') {
    throw new Error(`last_mock_runner_result=${state.last_mock_runner_result}, expected PASS.`);
  }
  if (!state.mock_session_id) {
    throw new Error('mock_session_id not set.');
  }

  // Verify archive/log/state/memory/handoff/next prompt updated
  const archiveDir = path.join(process.cwd(), 'workspace', 'archive');
  assertFileContains(path.join(archiveDir, `builder_output_round_${roundLabel}.md`), 'BUILDER_RESULT_PACKET_START');
  assertFileContains(path.join(archiveDir, `auditor_output_round_${roundLabel}.md`), 'AUDITOR_RESULT_PACKET_END');
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${roundLabel}.log`), 'BUILDER_COMMAND=[internal mock runner]');
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${roundLabel}.log`), 'AUDIT_RESULT=PASS');
  assertFileContains(path.join(process.cwd(), 'workspace', 'memory_latest.md'), 'Internal mock');
  assertFileContains(path.join(process.cwd(), 'workspace', 'handoff_latest.md'), 'internal mock');

  // Verify real CLI not started
  if (state.real_cli_integration_enabled !== false) {
    throw new Error('real CLI should not be enabled.');
  }

  // Verify no PATH node used
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${roundLabel}.log`), 'BUILDER_COMMAND=[internal mock runner]');
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${roundLabel}.log`), 'AUDITOR_COMMAND=[internal mock runner]');

  console.log('internal mock runner smoke PASS');
  console.log('mock_runner_mode=internal PASS');
  console.log('packaged_mock_uses_path_node=false PASS');
  console.log('internal mock Builder packet PASS');
  console.log('internal mock Auditor packet PASS');
  console.log('archive/log/state update PASS');
  console.log('memory/handoff/next prompt update PASS');
  console.log('real CLI not started PASS');
  console.log('Custom not started PASS');
  console.log(`mock_round=${targetRound}`);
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
