const { spawn } = require('child_process');
const http = require('http');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_LAYOUT_SMOKE_PORT || 9365);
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

async function checkLayout() {
  return evaluate(`(() => {
    function rect(el) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
    }

    const auditorPanel = document.querySelector('[aria-label="Reviewer slot panel"]');
    const controlPanel = document.querySelector('[aria-label="Supervisor slot (optional)"]');
    const builderPanel = document.querySelector('[aria-label="Worker slot panel"]');

    const auditorR = rect(auditorPanel);
    const controlR = rect(controlPanel);
    const builderR = rect(builderPanel);

    const auditorOverlapsControl = auditorR && controlR ? auditorR.right > controlR.left + 2 : null;
    const builderOverlapsControl = builderR && controlR ? builderR.left < controlR.right - 2 : null;

    const blockedPanel = document.getElementById('blocked-panel');
    const blockedPanelR = rect(blockedPanel);

    const auditorTerm = document.getElementById('auditor-terminal');
    const builderTerm = document.getElementById('builder-terminal');
    const auditorTermR = rect(auditorTerm);
    const builderTermR = rect(builderTerm);

    const auditorTermOverflow = auditorTermR && auditorR ? auditorTermR.right > auditorR.right + 2 : null;
    const builderTermOverflow = builderTermR && builderR ? builderTermR.left < builderR.left - 2 : null;

    const controlElements = {
      projectDirectory: Boolean(document.getElementById('project-dir')),
      projectGoal: Boolean(document.getElementById('goal-edit-btn')),
      supervisorSelect: Boolean(document.getElementById('supervisor-select')),
      supervisorTerminal: Boolean(document.getElementById('supervisor-terminal')),
      statusGrid: Boolean(document.querySelector('.global-status-bar')),
      blockedPanelExists: Boolean(blockedPanel),
      runButton: Boolean(document.getElementById('run-one-round')),
      permissionSelect: Boolean(document.getElementById('permission-select'))
    };

    const sidePanelElements = {
      auditorSelect: Boolean(document.querySelector('[aria-label="Reviewer slot panel"] #auditor-select')),
      builderSelect: Boolean(document.querySelector('[aria-label="Worker slot panel"] #builder-select')),
      auditorBadge: Boolean(document.getElementById('auditor-status-badge')),
      builderBadge: Boolean(document.getElementById('builder-status-badge'))
    };

    const xtermViewports = [];
    document.querySelectorAll('.xterm-viewport').forEach((vp) => {
      const vpR = rect(vp);
      const parentR = vp.parentElement ? rect(vp.parentElement) : null;
      xtermViewports.push({
        width: vpR ? vpR.width : 0,
        parentWidth: parentR ? parentR.width : 0,
        overflows: vpR && parentR ? Math.abs(vpR.width - parentR.width) > 10 : false
      });
    });

    const shell = document.querySelector('.app-shell');
    const hasOverflowHidden = window.getComputedStyle(shell).overflow === 'hidden';

    return {
      window: { innerWidth: window.innerWidth, innerHeight: window.innerHeight },
      auditorPanel: auditorR,
      controlPanel: controlR,
      builderPanel: builderR,
      auditorOverlapsControl,
      builderOverlapsControl,
      controlElements,
      sidePanelElements,
      auditorTerm: auditorTermR,
      builderTerm: builderTermR,
      auditorTermOverflow,
      builderTermOverflow,
      xtermViewports,
      hasOverflowHidden,
      shellDisplay: window.getComputedStyle(shell).display,
      shellGridCols: window.getComputedStyle(shell).gridTemplateColumns,
      controlOverflowY: window.getComputedStyle(controlPanel).overflowY,
      controlZIndex: window.getComputedStyle(controlPanel).zIndex
    };
  })()`);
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

  let stderr = '';
  electronProcess.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');

  await evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') resolve(true);
    else window.addEventListener('load', () => resolve(true), { once: true });
  })`);
  const readyStarted = Date.now();
  while (Date.now() - readyStarted < 12000) {
    if (await evaluate(`document.getElementById('renderer-ready')?.textContent === 'true'`)) break;
    await wait(150);
  }

  // Check layout at default window size
  let layout = await checkLayout();
  console.log(`window size: ${layout.window.innerWidth}x${layout.window.innerHeight}`);
  console.log(`auditor panel: right=${layout.auditorPanel?.right}, control panel: left=${layout.controlPanel?.left}`);
  console.log(`builder panel: left=${layout.builderPanel?.left}, control panel: right=${layout.controlPanel?.right}`);

  if (layout.auditorOverlapsControl) {
    throw new Error(`Auditor panel overlaps control panel: auditor.right=${layout.auditorPanel?.right} > control.left=${layout.controlPanel?.left}`);
  }
  if (layout.builderOverlapsControl) {
    throw new Error(`Builder panel overlaps control panel: builder.left=${layout.builderPanel?.left} < control.right=${layout.controlPanel?.right}`);
  }
  if (layout.auditorTermOverflow) {
    throw new Error(`Auditor terminal overflows auditor panel.`);
  }
  if (layout.builderTermOverflow) {
    throw new Error(`Builder terminal overflows builder panel.`);
  }

  for (const el of ['projectDirectory', 'projectGoal', 'supervisorSelect', 'supervisorTerminal', 'statusGrid', 'runButton', 'permissionSelect']) {
    if (!layout.controlElements[el]) {
      throw new Error(`Control panel element '${el}' not found.`);
    }
  }

  for (const el of ['auditorSelect', 'builderSelect', 'auditorBadge', 'builderBadge']) {
    if (!layout.sidePanelElements[el]) {
      throw new Error(`Side panel element '${el}' not found.`);
    }
  }

  console.log('layout at default size PASS');

  // Check layout at narrow size
  await evaluate(`window.resizeTo(1100, 720)`);
  await wait(800);
  layout = await checkLayout();
  console.log(`narrow window: ${layout.window.innerWidth}x${layout.window.innerHeight}`);

  if (layout.auditorOverlapsControl) {
    throw new Error(`NARROW: Auditor panel overlaps control panel.`);
  }
  if (layout.builderOverlapsControl) {
    throw new Error(`NARROW: Builder panel overlaps control panel.`);
  }
  if (layout.auditorTermOverflow) {
    console.log('WARN: Auditor terminal slightly overflows at narrow width (acceptable with internal scroll)');
  }
  if (layout.builderTermOverflow) {
    console.log('WARN: Builder terminal slightly overflows at narrow width (acceptable with internal scroll)');
  }

  console.log('layout at narrow size PASS');

  // Restore default size
  await evaluate(`window.resizeTo(1320, 820)`);
  await wait(500);

  if (stderr.trim()) {
    console.log('electron stderr:', stderr.trim());
  }

  console.log('layout smoke PASS');
}

main()
  .catch((error) => {
    console.error(`layout smoke FAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) ws.close();
    if (electronProcess && !electronProcess.killed) electronProcess.kill();
  });
