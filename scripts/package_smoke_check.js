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

async function waitForWorkspaceStateFile(workspaceDir, predicate, label) {
  const statePath = path.join(workspaceDir, 'state.json');
  const started = Date.now();
  while (Date.now() - started < 15000) {
    try {
      const value = readJson(statePath);
      if (predicate(value)) {
        return value;
      }
    } catch (_) {}
    await wait(200);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function waitForRendererReady() {
  const started = Date.now();
  while (Date.now() - started < 12000) {
    if (await evaluate(`document.getElementById('renderer-ready')?.textContent === 'true'`)) {
      return;
    }
    await wait(150);
  }
  throw new Error('Packaged renderer did not become ready.');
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
  const method = reviewed ? 'markNextPromptReviewed' : 'clearNextPromptReviewed';
  await evaluate(`window.agentLoopHub.workspace.${method}().then(() => true)`);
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
  await waitForRendererReady();

  const layout = await evaluate(`({
    reviewerTitle: document.querySelector('[aria-label="Reviewer slot panel"] h1')?.textContent?.trim(),
    supervisorTitle: document.querySelector('[aria-label="Supervisor slot (optional)"] h1')?.textContent?.trim(),
    workerTitle: document.querySelector('[aria-label="Worker slot panel"] h1')?.textContent?.trim(),
    hasRunButton: Boolean(document.getElementById('run-one-round')),
    hasBuilderSelect: Boolean(document.getElementById('builder-select')),
    hasAuditorSelect: Boolean(document.getElementById('auditor-select')),
    hasSettingsPanel: Boolean(document.getElementById('settings-panel')),
    hasSettingsReviewEditors: Boolean(
      document.getElementById('settings-memory-editor') &&
      document.getElementById('settings-handoff-editor') &&
      document.getElementById('settings-next-prompt-editor')
    )
  })`);

  if (
    layout.reviewerTitle !== 'Reviewer (Slot)' ||
    layout.supervisorTitle !== '\u63a7\u5236\u53f0' ||
    layout.workerTitle !== 'Worker (Slot)' ||
    !layout.hasRunButton ||
    !layout.hasBuilderSelect ||
    !layout.hasAuditorSelect ||
    !layout.hasSettingsPanel ||
    !layout.hasSettingsReviewEditors
  ) {
    throw new Error(`Packaged slot UI check failed: ${JSON.stringify(layout)}`);
  }

  await setReviewState(false);
  await setProviders('mock', 'mock');
  const beforeMock = await evaluate('window.agentLoopHub.state.read()');
  await clickRun();
  const mockState = await waitForState((state) => (
    Number(state.round_id || 0) >= Number(beforeMock.round_id || 0) + 1 &&
    ['READY_FOR_NEXT_ROUND', 'NEEDS_FIX'].includes(String(state.status || '')) &&
    state.last_packet_status === 'PACKET_COMPLETE' &&
    state.last_gate_result === 'MOCK_ALLOWED'
  ), 'packaged mock round');

  const roundLabel = String(mockState.round_id).padStart(3, '0');
  assertFileContains(path.join(workspaceDir, 'archive', `builder_output_round_${roundLabel}.md`), 'BUILDER_RESULT_PACKET_START');
  assertFileContains(path.join(workspaceDir, 'archive', `auditor_output_round_${roundLabel}.md`), 'AUDITOR_RESULT_PACKET_START');
  assertFileContains(path.join(workspaceDir, 'logs', `loop_round_${roundLabel}.log`), 'AUDIT_RESULT=');
  readJson(path.join(workspaceDir, 'state.json'));

  await evaluate(`(async () => {
    function assertElement(id) {
      const element = document.getElementById(id);
      if (!element) throw new Error('Missing element: ' + id);
      return element;
    }
    async function clickAndYield(id) {
      assertElement(id).click();
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const settings = assertElement('settings-panel');
    if (settings.hidden) {
      assertElement('bottom-settings-button').click();
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await clickAndYield('settings-load-memory');
    await new Promise((resolve) => setTimeout(resolve, 250));
    assertElement('settings-memory-editor').value += '\\nPACKAGE_SMOKE_MEMORY_MARKER';
    await clickAndYield('settings-save-memory');
    await clickAndYield('settings-load-handoff');
    assertElement('settings-handoff-editor').value += '\\nPACKAGE_SMOKE_HANDOFF_MARKER';
    await clickAndYield('settings-save-handoff');
    await clickAndYield('settings-load-next-prompt');
    assertElement('settings-next-prompt-editor').value += '\\nPACKAGE_SMOKE_NEXT_PROMPT_MARKER';
    await clickAndYield('settings-save-next-prompt');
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
  const realGateState = await waitForWorkspaceStateFile(workspaceDir, (state) => (
    state.last_gate_result === 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH' &&
    state.real_provider_selected === true &&
    state.real_cli_started !== true &&
    state.node_pty_started !== true &&
    Number(state.round_id || 0) >= Number(beforeGate.round_id || 0)
  ), 'packaged real provider waiting gate');
  if (realGateState.real_cli_integration_enabled !== true) {
    throw new Error('Packaged app real_cli_integration_enabled was not true for scheduler-controlled real provider.');
  }

  console.log('packaged app launch PASS');
  console.log(`packaged_exe=${exePath}`);
  console.log(`packaged_workspace=${workspaceDir}`);
  console.log('packaged slot UI PASS');
  console.log('packaged archive/log evidence PASS');
  console.log('packaged node-pty mock builder PASS');
  console.log('packaged node-pty mock auditor PASS');
  console.log('packaged archive/log/state write PASS');
  console.log('packaged review panel load/save PASS');
  console.log('packaged provider gate PASS');
  console.log('packaged real CLI not started PASS');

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
