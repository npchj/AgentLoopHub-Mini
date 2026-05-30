const { spawn } = require('child_process');
const http = require('http');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_UI_SMOKE_PORT || 9390);
const timeoutMs = 30000;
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
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const pages = await getJson(`http://127.0.0.1:${port}/json`);
      const page = pages.find((i) => i.type === 'page' && i.webSocketDebuggerUrl);
      if (page) return page;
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

function check(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
  console.log(`[PASS] ${label}`);
}

async function waitForRendererReady() {
  const started = Date.now();
  while (Date.now() - started < 12000) {
    if (await evaluate(`document.getElementById('renderer-ready')?.textContent === 'true'`)) return;
    await wait(150);
  }
  throw new Error('Renderer did not become ready.');
}

async function main() {
  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], {
    cwd: process.cwd(),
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
  await waitForRendererReady();

  const layout = await evaluate(`({
    reviewerTitle: document.querySelector('[aria-label="Reviewer slot panel"] h1')?.textContent,
    supervisorTitle: document.querySelector('[aria-label="Supervisor slot (optional)"] h1')?.textContent,
    workerTitle: document.querySelector('[aria-label="Worker slot panel"] h1')?.textContent,
    bottomActions: Array.from(document.querySelectorAll('.status-actions button')).map((b) => b.id),
    hasSettingsPanel: Boolean(document.getElementById('settings-panel')),
    hasLogsPanel: Boolean(document.getElementById('logs-panel')),
    hasBiddingTopbar: Boolean(document.getElementById('topbar-bidding')),
    hasPreviewPanel: Boolean(document.getElementById('preview-panel'))
  })`);
  check('Reviewer slot title exists', layout.reviewerTitle === 'Reviewer (Slot)');
  check('Supervisor console title exists', layout.supervisorTitle === '控制台');
  check('Worker slot title exists', layout.workerTitle === 'Worker (Slot)');
  check('Bottom Settings action exists', layout.bottomActions.includes('bottom-settings-button'));
  check('Bottom Logs action exists', layout.bottomActions.includes('bottom-logs-button'));
  check('Bottom Clear action exists', layout.bottomActions.includes('bottom-reset-project'));
  check('No old bidding topbar', !layout.hasBiddingTopbar);
  check('No old preview panel', !layout.hasPreviewPanel);
  check('Settings panel exists', layout.hasSettingsPanel);
  check('Logs panel exists', layout.hasLogsPanel);

  const startText = await evaluate(`document.getElementById('start-loop').textContent.trim()`);
  check('Start button label is "开始"', startText === '开始');

  const permInfo = await evaluate(`({
    select: Boolean(document.getElementById('permission-select')),
    options: Array.from(document.querySelectorAll('#permission-select option')).map(o => o.value),
    note: document.querySelector('.perm-note')?.textContent,
    inSettings: document.getElementById('settings-panel').contains(document.getElementById('permission-select'))
  })`);
  check('Permission select exists', permInfo.select);
  check('Permission has NONE option', permInfo.options.includes('NONE'));
  check('Permission has ALLOW_ONCE option', permInfo.options.includes('ALLOW_ONCE'));
  check('Permission has STAGE_FULL_PERMISSION option', permInfo.options.includes('STAGE_FULL_PERMISSION'));
  check('Permission has PROJECT_FULL_PERMISSION option', permInfo.options.includes('PROJECT_FULL_PERMISSION'));
  check('Permission note points to scheduler-controlled CLI startup', String(permInfo.note || '').includes('调度器控制'));
  check('Permission is on main page', !permInfo.inSettings);

  const actionBtns = await evaluate(`({
    start: Boolean(document.getElementById('start-loop')),
    run: Boolean(document.getElementById('run-one-round')),
    pause: Boolean(document.getElementById('pause-loop')),
    resume: Boolean(document.getElementById('resume-loop')),
    stop: Boolean(document.getElementById('stop-loop')),
    takeover: Boolean(document.getElementById('manual-takeover'))
  })`);
  for (const [name, exists] of Object.entries(actionBtns)) {
    check(`Action bar: ${name} exists`, exists);
  }

  check('Settings panel hidden by default', await evaluate(`document.getElementById('settings-panel').hidden`));
  await evaluate(`document.getElementById('bottom-settings-button').click(); true`);
  await wait(300);
  check('Settings opens from bottom action', await evaluate(`!document.getElementById('settings-panel').hidden`));
  check('Review/memory editor visible in Settings', await evaluate(`document.getElementById('settings-memory-editor') !== null`));
  check('BLOCKED panel is inside Settings', await evaluate(`document.getElementById('settings-panel').contains(document.getElementById('blocked-panel'))`));

  const noOverlap = await evaluate(`(() => {
    const TOL = 3;
    function R(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, r: r.right }; }
    const a = R(document.querySelector('[aria-label="Reviewer slot panel"]'));
    const c = R(document.querySelector('[aria-label="Supervisor slot (optional)"]'));
    const b = R(document.querySelector('[aria-label="Worker slot panel"]'));
    return Boolean(a && c && b && a.r <= c.l + TOL && b.l >= c.r - TOL);
  })()`);
  check('Slot panels do not overlap', noOverlap);

  const cpOverflow = await evaluate(`(() => {
    const cp = document.querySelector('[aria-label="Supervisor slot (optional)"]');
    return cp.scrollWidth <= cp.clientWidth + 2;
  })()`);
  check('Supervisor panel does not overflow horizontally', cpOverflow);

  console.log('');
  console.log('control panel UI smoke PASS');
}

main()
  .catch((error) => {
    console.error(`control panel UI smoke FAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) ws.close();
    if (electronProcess && !electronProcess.killed) electronProcess.kill();
  });
