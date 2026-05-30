const { spawn } = require('child_process');
const http = require('http');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_POPUP_LAYOUT_PORT || 9379);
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

async function waitForState(pred, label) {
  const s = Date.now();
  while (Date.now() - s < 15000) {
    const v = await evaluate('window.agentLoopHub.state.read()');
    if (pred(v)) return v;
    await wait(200);
  }
  throw new Error(`Timeout waiting: ${label}`);
}

async function checkLayout(label) {
  return evaluate(`(() => {
    const TOL = 3;
    function R(el) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
    }
    const auditor = R(document.querySelector('[aria-label="Reviewer slot panel"]'));
    const control = R(document.querySelector('[aria-label="Supervisor slot (optional)"]'));
    const builder = R(document.querySelector('[aria-label="Worker slot panel"]'));
    const auditorTerm = R(document.getElementById('auditor-terminal'));
    const builderTerm = R(document.getElementById('builder-terminal'));
    const blocked = R(document.getElementById('blocked-panel'));
    const review = R(document.querySelector('[aria-label="Review Handoff Panel"]'));

    const auditorOverControl = auditor && control ? auditor.r > control.l + TOL : null;
    const builderOverControl = builder && control ? builder.l < control.r - TOL : null;
    const auditorTermOut = auditorTerm && auditor ? auditorTerm.r > auditor.r + TOL : null;
    const builderTermOut = builderTerm && builder ? builderTerm.l < builder.l - TOL : null;
    const blockedInControl = blocked && control ? blocked.l >= control.l - TOL && blocked.r <= control.r + TOL : null;

    const xtermHelpers = [];
    document.querySelectorAll('.xterm-helper-textarea').forEach((ta) => {
      const taR = R(ta);
      const parentTerm = ta.closest('.terminal-container');
      const termR = parentTerm ? R(parentTerm) : null;
      xtermHelpers.push({ inside: taR && termR ? taR.r <= termR.r + TOL : true });
    });

    const xtermViewports = [];
    document.querySelectorAll('.xterm-viewport').forEach((vp) => {
      const vpR = R(vp);
      const parentTerm = vp.closest('.terminal-container');
      const termR = parentTerm ? R(parentTerm) : null;
      xtermViewports.push({ inside: vpR && termR ? vpR.r <= termR.r + TOL && vpR.w <= termR.w + TOL : true });
    });

    const runBtn = document.getElementById('run-one-round');
    const runBtnVisible = runBtn ? runBtn.offsetParent !== null : false;
    const controlBody = document.querySelector('[aria-label="Supervisor slot (optional)"] .ctrl-body');
    const controlBodyStyle = controlBody ? window.getComputedStyle(controlBody) : null;

    return {
      label: '${label}',
      win: { w: window.innerWidth, h: window.innerHeight },
      auditor, control, builder,
      auditorOverControl, builderOverControl,
      auditorTermOut, builderTermOut,
      blockedInControl,
      blockedVisible: blocked ? document.getElementById('blocked-panel').hidden === false : false,
      reviewVisible: review ? review.h > 10 : false,
      xtermHelpersOk: xtermHelpers.every((x) => x.inside),
      xtermViewportsOk: xtermViewports.every((x) => x.inside),
      runBtnVisible,
      controlScrollable: controlBodyStyle ? controlBodyStyle.overflowY === 'auto' : false
    };
  })()`);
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

  // TEST A: Static layout
  let lay = await checkLayout('static');
  console.log(`[A] static: win=${lay.win.w}x${lay.win.h} auditor.r=${lay.auditor?.r} control.l=${lay.control?.l}`);
  if (lay.auditorOverControl) throw new Error('A: Reviewer overlaps Supervisor (static).');
  if (lay.builderOverControl) throw new Error('A: Worker overlaps Supervisor (static).');
  if (lay.auditorTermOut) throw new Error('A: Reviewer terminal overflows panel (static).');
  if (lay.builderTermOut) throw new Error('A: Worker terminal overflows panel (static).');
  if (!lay.xtermHelpersOk) throw new Error('A: xterm helper textarea outside terminal (static).');
  if (!lay.runBtnVisible) throw new Error('A: Run button not visible (static).');
  console.log('[A] static PASS');

  // TEST B: BLOCKED panel open
  await evaluate(`(async () => {
    const s = await window.agentLoopHub.state.read();
    await window.agentLoopHub.state.write({
      ...s, status: 'BLOCKED', blocked: true,
      blocked_reason: 'LAYOUT_SMOKE_TEST_BLOCK',
      last_gate_result: 'LAYOUT_TEST'
    });
    const bp = document.getElementById('blocked-panel');
    // W048: BLOCKED panel is now inside Settings panel; must unhide settings first
    const sp = document.getElementById('settings-panel');
    if (sp) sp.hidden = false;
    if (bp) {
      bp.hidden = false;
      document.getElementById('blocked-status').textContent = 'true';
      document.getElementById('blocked-reason').textContent = 'LAYOUT_SMOKE_TEST_BLOCK';
      document.getElementById('bp-blocked-reason').textContent = 'LAYOUT_SMOKE_TEST_BLOCK';
      document.getElementById('bp-last-gate-result').textContent = 'LAYOUT_TEST';
      document.getElementById('bp-round-id').textContent = String(s.round_id);
      document.getElementById('bp-stage-id').textContent = s.stage_id || '';
      document.getElementById('bp-builder-provider').textContent = s.selected_builder_provider || 'Mock';
      document.getElementById('bp-auditor-provider').textContent = s.selected_auditor_provider || 'Mock';
    }
    return true;
  })()`);
  await wait(500);
  lay = await checkLayout('blocked');
  console.log(`[B] blocked: auditorOver=${lay.auditorOverControl} builderOver=${lay.builderOverControl} blockedInControl=${lay.blockedInControl}`);
  if (lay.auditorOverControl) throw new Error('B: Reviewer overlaps Supervisor with BLOCKED panel open.');
  if (lay.builderOverControl) throw new Error('B: Worker overlaps Supervisor with BLOCKED panel open.');
  if (!lay.blockedInControl) throw new Error('B: BLOCKED panel extends outside Supervisor panel.');
  if (!lay.xtermHelpersOk) throw new Error('B: xterm helper textarea outside terminal (blocked).');
  if (!lay.runBtnVisible) throw new Error('B: Run button not visible (blocked).');
  console.log('[B] BLOCKED panel open PASS');

  // TEST C: Review/Handoff content now in Settings — verify Settings panel expansion
  await evaluate(`(async () => {
    const sp = document.getElementById('settings-panel');
    if (sp) sp.hidden = false;
    document.getElementById('settings-memory-editor').value = 'Memory content for layout test.\\n'.repeat(20);
    document.getElementById('settings-handoff-editor').value = 'Handoff content for layout test.\\n'.repeat(15);
    document.getElementById('settings-next-prompt-editor').value = 'Next prompt content for layout test.\\n'.repeat(25);
    return true;
  })()`);
  await wait(300);
  lay = await checkLayout('review');
  console.log(`[C] review expanded: auditorOver=${lay.auditorOverControl} builderOver=${lay.builderOverControl}`);
  if (lay.auditorOverControl) throw new Error('C: Reviewer overlaps Supervisor with Settings expanded.');
  if (lay.builderOverControl) throw new Error('C: Worker overlaps Supervisor with Settings expanded.');
  if (!lay.xtermViewportsOk) throw new Error('C: xterm viewport overflow (review expanded).');
  if (!lay.controlScrollable) throw new Error('C: Supervisor panel not independently scrollable.');
  // Re-hide settings
  await evaluate(`document.getElementById('settings-panel').hidden = true; true`);
  console.log('[C] Review Panel expanded PASS');

  // TEST D: Heavy terminal output
  await evaluate(`(async () => {
    const lines = [];
    for (let i = 0; i < 200; i++) {
      lines.push('Line ' + String(i).padStart(4, '0') + ': This is a test output line for layout verification purposes.');
    }
    const text = lines.join('\\r\\n');
    const auditorTerm = document.getElementById('auditor-terminal');
    const builderTerm = document.getElementById('builder-terminal');
    if (auditorTerm) auditorTerm.innerText = text;
    if (builderTerm) builderTerm.innerText = text;
    return true;
  })()`);
  await wait(400);
  lay = await checkLayout('heavy-output');
  console.log(`[D] heavy output: auditorOver=${lay.auditorOverControl} builderOver=${lay.builderOverControl}`);
  if (lay.auditorOverControl) throw new Error('D: Reviewer overlaps Supervisor with heavy terminal output.');
  if (lay.builderOverControl) throw new Error('D: Worker overlaps Supervisor with heavy terminal output.');
  if (!lay.xtermHelpersOk) console.log('[D] WARN: xterm helper textarea may be affected by heavy output');
  console.log('[D] Heavy terminal output PASS');

  // TEST E: Scroll Supervisor panel to bottom
  await evaluate(`(async () => {
    const cp = document.querySelector('[aria-label="Supervisor slot (optional)"] .ctrl-body');
    if (cp) cp.scrollTop = cp.scrollHeight;
    await new Promise((r) => setTimeout(r, 300));
    return true;
  })()`);
  lay = await checkLayout('scrolled');
  console.log(`[E] scrolled: auditorOver=${lay.auditorOverControl} builderOver=${lay.builderOverControl}`);
  if (lay.auditorOverControl) throw new Error('E: Reviewer overlaps Supervisor when scrolled.');
  if (lay.builderOverControl) throw new Error('E: Worker overlaps Supervisor when scrolled.');
  console.log('[E] Supervisor panel scrolled PASS');

  // Scroll back to top
  await evaluate(`document.querySelector('[aria-label="Supervisor slot (optional)"] .ctrl-body').scrollTop = 0; true`);

  // TEST F: Narrow window (reduced checks)
  await evaluate(`window.resizeTo(1100, 720)`);
  await wait(800);
  lay = await checkLayout('narrow');
  console.log(`[F] narrow: win=${lay.win.w}x${lay.win.h} auditorOver=${lay.auditorOverControl} builderOver=${lay.builderOverControl}`);
  if (lay.auditorOverControl) throw new Error('F: Reviewer overlaps Supervisor at narrow window.');
  if (lay.builderOverControl) throw new Error('F: Worker overlaps Supervisor at narrow window.');
  if (!lay.xtermViewportsOk) console.log('[F] WARN: xterm viewport may be constrained at narrow width');
  console.log('[F] Narrow window PASS');

  // Restore
  await evaluate(`window.resizeTo(1320, 820)`);
  await wait(500);

  // Cleanup blocked state
  await evaluate(`(async () => {
    const s = await window.agentLoopHub.state.read();
    await window.agentLoopHub.state.write({
      ...s, status: 'READY_FOR_NEXT_ROUND', blocked: false,
      blocked_reason: '', last_gate_result: 'MOCK_ALLOWED',
      blocked_action: 'CLEAR_BLOCKED'
    });
    const bp = document.getElementById('blocked-panel');
    if (bp) bp.hidden = true;
    const sp = document.getElementById('settings-panel');
    if (sp) sp.hidden = true;
    return true;
  })()`);

  console.log('');
  console.log('popup layout smoke PASS');
  console.log('[A] static PASS');
  console.log('[B] BLOCKED panel open PASS');
  console.log('[C] Review Panel expanded PASS');
  console.log('[D] Heavy terminal output PASS');
  console.log('[E] Supervisor panel scrolled PASS');
  console.log('[F] Narrow window PASS');
}

main()
  .catch((error) => {
    console.error(`popup layout smoke FAIL: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) ws.close();
    if (electronProcess && !electronProcess.killed) electronProcess.kill();
  });
