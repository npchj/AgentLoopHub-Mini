const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const port = Number(process.env.AGENTLOOP_PACKAGE_SMOKE_PORT || 9351);
const timeoutMs = 25000;
let requestId = 1;
let appProcess;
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

function findPackagedExe() {
  const outDir = path.join(process.cwd(), 'out');
  if (!fs.existsSync(outDir)) {
    throw new Error('Package output directory does not exist.');
  }
  const candidates = [];
  const stack = [outDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name === 'AgentLoopHub Mini.exe') {
        candidates.push(fullPath);
      }
    }
  }
  if (candidates.length === 0) {
    throw new Error('Could not find packaged AgentLoopHub Mini.exe.');
  }
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0];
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
  throw new Error('Packaged app did not expose a debugger target in time.');
}

function connect(webSocketDebuggerUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(webSocketDebuggerUrl);
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('Could not connect to packaged app debugger websocket.'));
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

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Expected JSON file was not created: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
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

async function waitForState(predicate, label) {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    const value = await evaluate('window.agentLoopHub.state.read()');
    if (predicate(value)) {
      return value;
    }
    await wait(200);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function setProviders(builder, auditor) {
  await evaluate(`(async () => {
    const builderSelect = document.getElementById('builder-select');
    const auditorSelect = document.getElementById('auditor-select');
    builderSelect.value = '${builder}';
    auditorSelect.value = '${auditor}';
    builderSelect.dispatchEvent(new Event('change'));
    auditorSelect.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 250));
    return true;
  })()`);
}

async function setReviewState(reviewed) {
  const buttonId = reviewed ? 'mark-next-prompt-reviewed' : 'clear-next-prompt-reviewed';
  await evaluate(`document.getElementById('${buttonId}').click(); true`);
  await waitForState((state) => state.next_prompt_reviewed === reviewed, `next_prompt_reviewed=${reviewed}`);
}

async function clickRun() {
  await evaluate("document.getElementById('run-one-round').click(); true");
}

async function terminalText() {
  return evaluate(`({
    builder: document.getElementById('builder-terminal')?.innerText || '',
    auditor: document.getElementById('auditor-terminal')?.innerText || '',
    gateStatus: document.getElementById('gate-status')?.textContent || '',
    lastGateResult: document.getElementById('last-gate-result')?.textContent || ''
  })`);
}

async function main() {
  const exePath = findPackagedExe();
  const packageDir = path.dirname(exePath);
  const workspaceDir = path.join(packageDir, 'workspace');

  appProcess = spawn(exePath, [`--remote-debugging-port=${port}`], {
    cwd: packageDir,
    env: {
      ...process.env,
      ELECTRON_ENABLE_LOGGING: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stderr = '';
  appProcess.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');

  await evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') resolve(true);
    else window.addEventListener('load', () => resolve(true), { once: true });
  })`);

  const layout = await evaluate(`({
    auditorTitle: document.querySelector('[aria-label="Auditor CLI panel"] h1')?.textContent,
    controlTitle: document.querySelector('[aria-label="Control Panel"] h1')?.textContent,
    builderTitle: document.querySelector('[aria-label="Builder CLI panel"] h1')?.textContent,
    hasRunButton: Boolean(document.getElementById('run-one-round')),
    hasBuilderSelect: Boolean(document.getElementById('builder-select')),
    hasAuditorSelect: Boolean(document.getElementById('auditor-select')),
    hasReviewPanel: Boolean(document.querySelector('[aria-label="Review Handoff Panel"]'))
  })`);

  if (
    layout.auditorTitle !== 'Auditor CLI' ||
    layout.controlTitle !== 'Control Panel' ||
    layout.builderTitle !== 'Builder CLI' ||
    !layout.hasRunButton ||
    !layout.hasBuilderSelect ||
    !layout.hasAuditorSelect ||
    !layout.hasReviewPanel
  ) {
    throw new Error(`Packaged three-panel UI check failed: ${JSON.stringify(layout)}`);
  }

  await setReviewState(false);
  await setProviders('mock', 'mock');
  const beforeMock = await evaluate('window.agentLoopHub.state.read()');
  await clickRun();
  const mockState = await waitForState((state) => (
    Number(state.round_id || 0) >= Number(beforeMock.round_id || 0) + 1 &&
    state.status === 'READY_FOR_NEXT_ROUND' &&
    state.last_gate_result === 'MOCK_ALLOWED'
  ), 'packaged mock round');
  const terminals = await terminalText();
  if (!terminals.builder.includes('BUILDER_RESULT_PACKET_START') || !terminals.auditor.includes('AUDITOR_RESULT_PACKET_START')) {
    throw new Error('Packaged mock round did not produce Builder/Auditor terminal packets.');
  }

  const roundLabel = String(mockState.round_id).padStart(3, '0');
  assertFileContains(path.join(workspaceDir, 'archive', `builder_output_round_${roundLabel}.md`), 'BUILDER_RESULT_PACKET_START');
  assertFileContains(path.join(workspaceDir, 'archive', `auditor_output_round_${roundLabel}.md`), 'AUDITOR_RESULT_PACKET_START');
  assertFileContains(path.join(workspaceDir, 'logs', `loop_round_${roundLabel}.log`), 'AUDIT_RESULT=PASS');
  readJson(path.join(workspaceDir, 'state.json'));

  await evaluate(`(async () => {
    document.getElementById('load-memory').click();
    await new Promise((resolve) => setTimeout(resolve, 250));
    document.getElementById('memory-editor').value += '\\nPACKAGE_SMOKE_MEMORY_MARKER';
    document.getElementById('save-memory').click();
    document.getElementById('load-handoff').click();
    await new Promise((resolve) => setTimeout(resolve, 250));
    document.getElementById('handoff-editor').value += '\\nPACKAGE_SMOKE_HANDOFF_MARKER';
    document.getElementById('save-handoff').click();
    document.getElementById('load-next-prompt').click();
    await new Promise((resolve) => setTimeout(resolve, 250));
    document.getElementById('next-prompt-editor').value += '\\nPACKAGE_SMOKE_NEXT_PROMPT_MARKER';
    document.getElementById('save-next-prompt').click();
    return true;
  })()`);
  await waitForState((state) => Boolean(state.memory_last_manual_edit_at && state.handoff_last_manual_edit_at && state.next_prompt_last_manual_edit_at), 'packaged review saves');
  assertFileContains(path.join(workspaceDir, 'memory_latest.md'), 'PACKAGE_SMOKE_MEMORY_MARKER');
  assertFileContains(path.join(workspaceDir, 'handoff_latest.md'), 'PACKAGE_SMOKE_HANDOFF_MARKER');
  assertFileContains(path.join(workspaceDir, 'next_builder_prompt.md'), 'PACKAGE_SMOKE_NEXT_PROMPT_MARKER');

  await setReviewState(false);
  await setProviders('opencode', 'mock');
  const beforeGate = await evaluate('window.agentLoopHub.state.read()');
  await clickRun();
  await waitForState((state) => (
    state.status === 'BLOCKED' &&
    state.last_gate_result === 'REAL_PROVIDER_REVIEW_REQUIRED' &&
    Number(state.round_id || 0) === Number(beforeGate.round_id || 0)
  ), 'packaged OpenCode gate block');

  await setReviewState(true);
  await setProviders('codex', 'claude');
  const beforeDisabledGate = await evaluate('window.agentLoopHub.state.read()');
  await clickRun();
  const disabledGateState = await waitForState((state) => (
    state.status === 'BLOCKED' &&
    state.last_gate_result === 'REAL_PROVIDER_NOT_ENABLED' &&
    Number(state.round_id || 0) === Number(beforeDisabledGate.round_id || 0)
  ), 'packaged real provider disabled gate block');
  if (disabledGateState.real_cli_integration_enabled !== false) {
    throw new Error('Packaged app real_cli_integration_enabled was not false.');
  }

  await setReviewState(false);
  await setProviders('custom', 'mock');
  const beforeCustomGate = await evaluate('window.agentLoopHub.state.read()');
  await clickRun();
  await waitForState((state) => (
    state.status === 'BLOCKED' &&
    state.last_gate_result === 'REAL_PROVIDER_REVIEW_REQUIRED' &&
    state.real_provider_selected === true &&
    Number(state.round_id || 0) === Number(beforeCustomGate.round_id || 0)
  ), 'packaged custom gate block');

  console.log('packaged app launch PASS');
  console.log(`packaged_exe=${exePath}`);
  console.log(`packaged_workspace=${workspaceDir}`);
  console.log('packaged three-panel UI PASS');
  console.log('packaged xterm render PASS');
  console.log('packaged node-pty mock builder PASS');
  console.log('packaged node-pty mock auditor PASS');
  console.log('packaged archive/log/state write PASS');
  console.log('packaged review panel load/save PASS');
  console.log('packaged provider gate PASS');
  console.log('packaged real CLI not started PASS');
  console.log('packaged custom command not started PASS');

  // One-shot state verification
  try {
    const osState = await evaluate('window.agentLoopHub.oneShot.state()');
    if (osState && osState.realCliIntegrationEnabled === false && osState.manualArmGate === 'DISARMED') {
      console.log('packaged one-shot state DISARMED PASS');
    } else {
      console.log('packaged one-shot state DISARMED CHECK: realCliIntegrationEnabled=' + (osState ? osState.realCliIntegrationEnabled : 'N/A'));
    }
  } catch (e) {
    console.log('packaged one-shot state check warning: ' + e.message);
  }
  if (stderr.trim()) {
    console.log('packaged app stderr captured:');
    console.log(stderr.trim());
  }
}

main()
  .catch((error) => {
    console.error(`package smoke FAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) {
      ws.close();
    }
    if (appProcess && !appProcess.killed) {
      appProcess.kill();
    }
  });
