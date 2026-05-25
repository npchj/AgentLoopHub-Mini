const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const electronPath = require('electron');

// electron/main.js pins remote-debugging-port to 9222.
const port = Number(process.env.AGLH_W083_START_LOOP_PORT || 9222);
const timeoutMs = Number(process.env.AGLH_W083_START_LOOP_TIMEOUT_MS || 90000);
const targetDir = process.env.AGLH_W083_TARGET_DIR || path.join(os.tmpdir(), 'aglh_w083_start_loop_' + Date.now());
const token = 'W083_START_LOOP_MAIN_PATH_TOKEN';

let requestId = 1;
let electronProcess;
let ws;
let stdoutTail = '';
let stderrTail = '';

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function appendTail(current, chunk) {
  return (current + chunk).slice(-8000);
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
    req.setTimeout(3000, () => req.destroy(new Error('request timed out')));
  });
}

async function waitForPage() {
  const started = Date.now();
  while (Date.now() - started < 30000) {
    try {
      const pages = await getJson('http://127.0.0.1:' + port + '/json');
      const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch (_) {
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
      if (message.id !== id) return;
      ws.removeEventListener('message', onMessage);
      if (message.error) reject(new Error(method + ' failed: ' + message.error.message));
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
    throw new Error('Evaluation failed: ' + result.exceptionDetails.text);
  }
  return result.result ? result.result.value : undefined;
}

async function waitForRendererReady() {
  const started = Date.now();
  while (Date.now() - started < 20000) {
    const ready = await evaluate("document.getElementById('renderer-ready')?.textContent === 'true'");
    if (ready) return;
    await wait(200);
  }
  throw new Error('Renderer did not signal ready.');
}

function getLatestRunDir(dir) {
  const runsDir = path.join(dir, '.agentloophub', 'runs');
  if (!fs.existsSync(runsDir)) return '';
  const entries = fs.readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('run_'))
    .map((entry) => path.join(runsDir, entry.name))
    .sort()
    .reverse();
  return entries[0] || '';
}

async function waitForRunCompletion(dir) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const runDir = getLatestRunDir(dir);
    if (runDir) {
      const statePath = path.join(runDir, 'state.json');
      const diagnosticsPath = path.join(runDir, 'run_diagnostics.json');
      if (fs.existsSync(statePath)) {
        const runState = readJson(statePath);
        const phase = runState.phase || '';
        if (['DONE', 'BLOCKED', 'HUMAN_REQUIRED', 'RUNTIME_ERROR'].includes(phase) && fs.existsSync(diagnosticsPath)) {
          return { runDir, runState, diagnostics: readJson(diagnosticsPath) };
        }
      }
    }
    await wait(500);
  }
  throw new Error('Timed out waiting for run evidence to reach a terminal phase.');
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function findLatestUiEventsFile(dir) {
  const uiRoot = path.join(dir, '.agentloophub', 'ui_sessions');
  if (!fs.existsSync(uiRoot)) return '';
  const entries = fs.readdirSync(uiRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('ui_'))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const entry of entries) {
    const candidate = path.join(uiRoot, entry, 'ui_events.jsonl');
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

function readEventTypes(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line).eventType || ''; } catch (_) { return ''; }
    })
    .filter(Boolean);
}

async function main() {
  fs.mkdirSync(targetDir, { recursive: true });

  electronProcess = spawn(electronPath, [
    '--remote-debugging-port=' + port,
    '.'
  ], {
    cwd: path.join(__dirname, '..', '..'),
    env: Object.assign({}, process.env, { ELECTRON_ENABLE_LOGGING: '1' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  electronProcess.stdout.on('data', (chunk) => { stdoutTail = appendTail(stdoutTail, chunk.toString()); });
  electronProcess.stderr.on('data', (chunk) => { stderrTail = appendTail(stderrTail, chunk.toString()); });

  try {
    const page = await waitForPage();
    await connect(page.webSocketDebuggerUrl);
    await cdp('Runtime.enable');
    await evaluate(`new Promise((resolve) => {
      if (document.readyState === 'complete') resolve(true);
      else window.addEventListener('load', () => resolve(true), { once: true });
    })`);
    await waitForRendererReady();

    const promptText = [
      'W083 smoke: exercise the real Start button main path.',
      'Token: ' + token,
      'Use mock worker/reviewer only. One bounded round is enough.'
    ].join('\\n');

    await evaluate(`(async () => {
      const targetDir = ${JSON.stringify(targetDir)};
      const promptText = ${JSON.stringify(promptText)};
      function setSelect(id, value) {
        const el = document.getElementById(id);
        if (!el) throw new Error('missing select ' + id);
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.getElementById('project-dir').value = targetDir;
      const plan = document.getElementById('project-plan');
      plan.value = promptText;
      plan.dispatchEvent(new Event('input', { bubbles: true }));
      setSelect('builder-select', 'mock');
      setSelect('auditor-select', 'mock');
      if (document.getElementById('supervisor-select')) setSelect('supervisor-select', 'mock');
      await window.agentLoopHub.state.write({
        project_directory: targetDir,
        target_dir: targetDir,
        project_plan: promptText,
        total_prompt: promptText,
        selected_builder_provider: 'mock',
        selected_auditor_provider: 'mock',
        selected_supervisor_provider: 'mock'
      });
      const startButton = document.getElementById('start-loop');
      window.__w083StartButtonClicked = false;
      startButton.addEventListener('click', () => { window.__w083StartButtonClicked = true; }, { once: true });
      startButton.click();
      return true;
    })()`);

    const clicked = await evaluate('window.__w083StartButtonClicked === true');
    assert(clicked, 'start-loop click listener did not fire');

    const evidence = await waitForRunCompletion(targetDir);
    const result = evidence.runState;
    const diagnostics = evidence.diagnostics;
    assert(evidence.runDir && fs.existsSync(evidence.runDir), 'runDir missing: ' + (evidence.runDir || ''));
    assert(evidence.runDir.indexOf(path.join('.agentloophub', 'runs')) !== -1, 'runDir is not an AgentLoopHub run: ' + evidence.runDir);
    assert((diagnostics.actual_rounds || result.actualRounds || result.currentRound || 0) >= 1, 'loop did not reach a worker/reviewer round');
    assert(['FINISHED', 'HUMAN_REQUIRED', 'BLOCKED'].includes(diagnostics.final_status), 'unexpected final status: ' + diagnostics.final_status);

    const userGoalPath = path.join(evidence.runDir, 'user_goal.md');
    const diagnosticsPath = path.join(evidence.runDir, 'run_diagnostics.json');
    const statePath = path.join(evidence.runDir, 'state.json');
    assert(fs.existsSync(userGoalPath), 'user_goal.md missing');
    assert(fs.readFileSync(userGoalPath, 'utf8').includes(token), 'user_goal.md lost smoke token');
    assert(fs.existsSync(diagnosticsPath), 'run_diagnostics.json missing');
    assert(fs.existsSync(statePath), 'state.json missing');

    const runState = readJson(statePath);
    assert(diagnostics.execution_mode === 'oneshot', 'mock path should use oneshot, got ' + diagnostics.execution_mode);
    assert(diagnostics.builder_results_count >= 1, 'builder result was not ingested');
    assert(diagnostics.auditor_results_count >= 1, 'auditor result was not ingested');
    assert(Array.isArray(runState.builderResults) && runState.builderResults.length >= 1, 'state missing builderResults');
    assert(Array.isArray(runState.auditorResults) && runState.auditorResults.length >= 1, 'state missing auditorResults');

    const uiEventsPath = findLatestUiEventsFile(targetDir);
    const eventTypes = readEventTypes(uiEventsPath);
    assert(eventTypes.includes('main_start_payload_received'), 'main_start_payload_received event missing');
    assert(eventTypes.includes('start_clicked'), 'start_clicked event missing');
    assert(eventTypes.includes('loop_finished'), 'loop_finished event missing');
    assert(!eventTypes.includes('payload_mismatch_blocked'), 'payload mismatch blocked unexpectedly');

    console.log('[PASS] w083 start-loop main path smoke');
    console.log('  targetDir=' + targetDir);
    console.log('  runDir=' + evidence.runDir);
    console.log('  status=' + diagnostics.final_status + ' phase=' + diagnostics.final_phase + ' rounds=' + diagnostics.actual_rounds);
    console.log('  uiEvents=' + (uiEventsPath || '(none)'));
  } catch (error) {
    console.error('[FAIL] w083 start-loop main path smoke: ' + error.message);
    if (stdoutTail) console.error('\n--- electron stdout tail ---\n' + stdoutTail);
    if (stderrTail) console.error('\n--- electron stderr tail ---\n' + stderrTail);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (_) {}
    try {
      if (electronProcess && !electronProcess.killed) {
        electronProcess.kill();
      }
    } catch (_) {}
  }
}

main();
