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

function check(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
  console.log(`[PASS] ${label}`);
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

  // TEST 1: Topbar buttons exist in correct order: 竞标模式 / 预览 / 设置
  const topbarBtns = await evaluate(`Array.from(document.querySelectorAll('.topbar button')).map(b => b.textContent.trim())`);
  check('Topbar: Bidding button exists', topbarBtns.includes('竞标模式'));
  check('Topbar: Preview button exists', topbarBtns.includes('预览'));
  check('Topbar: Settings button exists', topbarBtns.includes('设置'));
  check('Topbar order: 竞标模式/预览/设置', topbarBtns[0] === '竞标模式' && topbarBtns[1] === '预览' && topbarBtns[2] === '设置');

  // TEST 2: Start button label is "开始"
  const startText = await evaluate(`document.getElementById('start-loop').textContent.trim()`);
  check('Start button label is "开始"', startText === '开始');

  // TEST 3: No "回填 Archive Index" button in main panel
  const backfillBtn = await evaluate(`document.getElementById('backfill-archive-index')`);
  check('Archive Index backfill NOT in main panel', backfillBtn === null);

  // TEST 4: Archive Index backfill IS in settings
  const settingsBackfill = await evaluate(`document.getElementById('settings-backfill') !== null`);
  check('Archive Index backfill IS in settings', settingsBackfill);

  // TEST 5: No "完全权限" big button in main
  const fullPermBtn = await evaluate(`document.getElementById('full-permission') === null`);
  check('Full Permission button removed from main', fullPermBtn);

  // TEST 6: No "竞标模式" button in old button grid
  const bidBtnOld = await evaluate(`document.getElementById('bid-mode') === null`);
  check('Bid mode button removed from old location', bidBtnOld);

  // TEST 7: Permission row exists on main page (NOT inside Settings)
  const permInfo = await evaluate(`({
    select: Boolean(document.getElementById('permission-select')),
    options: Array.from(document.querySelectorAll('#permission-select option')).map(o => o.value),
    note: document.querySelector('.permission-note')?.textContent,
    inSettings: document.getElementById('settings-panel').contains(document.getElementById('permission-select'))
  })`);
  check('Permission select exists', permInfo.select);
  check('Permission has NONE option', permInfo.options.includes('NONE'));
  check('Permission has ALLOW_ONCE option', permInfo.options.includes('ALLOW_ONCE'));
  check('Permission has STAGE_FULL_PERMISSION option', permInfo.options.includes('STAGE_FULL_PERMISSION'));
  check('Permission has PROJECT_FULL_PERMISSION option', permInfo.options.includes('PROJECT_FULL_PERMISSION'));
  check('Permission note is state-only', permInfo.note === 'state-only');
  check('Permission is on main page (NOT in Settings)', !permInfo.inSettings);

  // TEST 8: Main action bar has correct buttons
  const actionBtns = await evaluate(`({
    start: Boolean(document.getElementById('start-loop')),
    run: Boolean(document.getElementById('run-one-round')),
    pause: Boolean(document.getElementById('pause-loop')),
    resume: Boolean(document.getElementById('resume-loop')),
    stop: Boolean(document.getElementById('stop-loop')),
    takeover: Boolean(document.getElementById('manual-takeover'))
  })`);
  check('Action bar: Start exists', actionBtns.start);
  check('Action bar: Run One Round exists', actionBtns.run);
  check('Action bar: Pause exists', actionBtns.pause);
  check('Action bar: Resume exists', actionBtns.resume);
  check('Action bar: Stop exists', actionBtns.stop);
  check('Action bar: Manual Takeover exists', actionBtns.takeover);

  // TEST 9: Settings panel exists and is hidden by default
  const settingsVisible = await evaluate(`document.getElementById('settings-panel').hidden`);
  check('Settings panel hidden by default', settingsVisible);

  // TEST 10: Preview panel exists and is hidden by default
  const previewVisible = await evaluate(`document.getElementById('preview-panel').hidden`);
  check('Preview panel hidden by default', previewVisible);

  // TEST 11: Open settings, verify no panel overlap
  await evaluate(`document.getElementById('topbar-settings').click(); true`);
  await wait(400);
  const layAfterSettings = await evaluate(`(() => {
    const TOL = 3;
    function R(el) { if(!el)return null; const r=el.getBoundingClientRect(); return{l:Math.round(r.left),r:Math.round(r.right)}; }
    const a=R(document.querySelector('[aria-label="Auditor CLI panel"]'));
    const c=R(document.querySelector('[aria-label="Supervisor CLI"]'));
    const b=R(document.querySelector('[aria-label="Builder CLI panel"]'));
    return { auditorOver: a&&c?a.r > c.l + TOL:null, builderOver: b&&c?b.l < c.r - TOL:null };
  })()`);
  check('Settings open: Auditor does NOT overlap Supervisor', !layAfterSettings.auditorOver);
  check('Settings open: Builder does NOT overlap Supervisor', !layAfterSettings.builderOver);

  // Close settings
  await evaluate(`document.getElementById('settings-panel').hidden = true; true`);

  // TEST 12: Open preview, verify no panel overlap
  await evaluate(`document.getElementById('topbar-preview').click(); true`);
  await wait(400);
  const layAfterPreview = await evaluate(`(() => {
    const TOL = 3;
    function R(el) { if(!el)return null; const r=el.getBoundingClientRect(); return{l:Math.round(r.left),r:Math.round(r.right)}; }
    const a=R(document.querySelector('[aria-label="Auditor CLI panel"]'));
    const c=R(document.querySelector('[aria-label="Supervisor CLI"]'));
    const b=R(document.querySelector('[aria-label="Builder CLI panel"]'));
    return { auditorOver: a&&c?a.r > c.l + TOL:null, builderOver: b&&c?b.l < c.r - TOL:null };
  })()`);
  check('Preview open: Auditor does NOT overlap Supervisor', !layAfterPreview.auditorOver);
  check('Preview open: Builder does NOT overlap Supervisor', !layAfterPreview.builderOver);

  await evaluate(`document.getElementById('preview-panel').hidden = true; true`);

  // TEST 13: Status grid has only 6 cards
  const statusCards = await evaluate(`document.querySelectorAll('.status-grid-compact .metric').length`);
  check('Status grid has 6 cards (simplified)', statusCards === 6);

  // TEST 14: Control panel content does not overflow
  const cpOverflow = await evaluate(`(() => {
    const cp = document.querySelector('[aria-label="Supervisor CLI"]');
    return cp.scrollWidth <= cp.clientWidth + 2;
  })()`);
  check('Supervisor panel does not overflow horizontally', cpOverflow);

  // TEST 17: Review/Handoff panel NOT on main page
  const reviewOnMain = await evaluate(`document.getElementById('memory-editor') !== null || document.getElementById('handoff-editor') !== null`);
  check('Review/Handoff panel NOT on main page', !reviewOnMain);

  // TEST 18: Main page does NOT show Settings content by default
  const settingsVisibleDefault = await evaluate(`document.getElementById('settings-panel') && !document.getElementById('settings-panel').hidden`);
  check('Settings panel NOT visible by default', !settingsVisibleDefault);

  // TEST 19: Permission visible by default on main page
  const permVisibleDefault = await evaluate(`document.getElementById('permission-select').offsetParent !== null`);
  check('Permission dropdown visible by default', permVisibleDefault);

  // TEST 20: BLOCKED panel is inside Settings (not on main page)
  const blockedInSettings = await evaluate(`
    document.getElementById('blocked-panel') && document.getElementById('settings-panel').contains(document.getElementById('blocked-panel'))
  `);
  check('BLOCKED panel exists and is inside Settings', blockedInSettings);

  // TEST 21: Click Settings, verify Review panel content visible in Settings
  await evaluate(`document.getElementById('topbar-settings').click(); true`);
  await wait(400);
  const reviewInSettings = await evaluate(`document.getElementById('settings-memory-editor') !== null`);
  check('Review/memory editor visible after clicking Settings', reviewInSettings);
  await evaluate(`document.getElementById('settings-panel').hidden = true; true`);

  // TEST 22: Preview shows placeholder only
  await evaluate(`document.getElementById('topbar-preview').click(); true`);
  await wait(400);
  const previewPlaceholderOnly = await evaluate(`document.querySelector('.preview-placeholder') !== null`);
  check('Preview shows placeholder', previewPlaceholderOnly);
  await evaluate(`document.getElementById('preview-panel').hidden = true; true`);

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
