const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_W049_PORT || 9490);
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
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      ws.removeEventListener('message', onMessage);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
      else resolve(msg.result);
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`Eval failed: ${r.exceptionDetails.text}`);
  return r.result.value;
}

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.error(`  FAIL: ${label}`);
  }
}

async function main() {
  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], {
    cwd: process.cwd(),
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stderr = '';
  electronProcess.stderr.on('data', (c) => { stderr += c.toString(); });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');
  await evaluate(`new Promise((r) => { if (document.readyState === 'complete') r(true); else window.addEventListener('load', () => r(true), { once: true }); })`);
  await evaluate(`new Promise((r) => { const t = setInterval(() => { if (document.getElementById('renderer-ready')?.textContent === 'true') { clearInterval(t); r(true); } }, 50); setTimeout(() => r(false), 6000); })`);

  console.log('\n=== W049 REGRESSION SMOKE ===\n');

  // === TEST 1: Three-slot independent layout ===
  console.log('[1] Three-slot independent layout');
  const layout = await evaluate(`(() => {
    const a = document.querySelector('[aria-label="Reviewer slot panel"]');
    const s = document.querySelector('[aria-label="Supervisor slot (optional)"]');
    const b = document.querySelector('[aria-label="Worker slot panel"]');
    const aR = a?.getBoundingClientRect();
    const sR = s?.getBoundingClientRect();
    const bR = b?.getBoundingClientRect();
    return {
      auditorExists: !!a, supervisorExists: !!s, builderExists: !!b,
      auditorTitle: document.querySelector('[aria-label="Reviewer slot panel"] h1')?.textContent,
      supervisorTitle: document.querySelector('[aria-label="Supervisor slot (optional)"] h1')?.textContent,
      builderTitle: document.querySelector('[aria-label="Worker slot panel"] h1')?.textContent,
      auditorOver: aR && sR ? aR.right > sR.left + 3 : null,
      builderOver: bR && sR ? bR.left < sR.right - 3 : null
    };
  })()`);
  check('Reviewer panel exists', layout.auditorExists);
  check('Supervisor panel exists', layout.supervisorExists);
  check('Worker panel exists', layout.builderExists);
  check('Reviewer title = Reviewer (Slot)', layout.auditorTitle === 'Reviewer (Slot)');
  check('Supervisor title = control console', layout.supervisorTitle === '\u63a7\u5236\u53f0');
  check('Worker title = Worker (Slot)', layout.builderTitle === 'Worker (Slot)');
  check('Reviewer does NOT overlap Supervisor', !layout.auditorOver);
  check('Worker does NOT overlap Supervisor', !layout.builderOver);

  // === TEST 2: No Bidding Mode ===
  console.log('\n[2] No Bidding Mode regression');
  const bidding = await evaluate(`({
    hasBiddingButton: !!document.getElementById('topbar-bidding'),
    hasBiddingText: document.body.innerText.includes('竞标') || document.body.innerText.includes('Bidding') || document.body.innerText.includes('BID_MODE')
  })`);
  check('Bidding button does NOT exist', !bidding.hasBiddingButton);
  check('No bidding text in page', !bidding.hasBiddingText);

  // === TEST 3: Global Status Bar ===
  console.log('\n[3] Global Status Bar');
  const gsb = await evaluate(`({
    barExists: !!document.querySelector('.global-status-bar'),
    hasStatus: !!document.getElementById('global-status'),
    hasRound: !!document.getElementById('global-round-id'),
    hasStage: !!document.getElementById('global-stage-id'),
    hasAudit: !!document.getElementById('global-audit-result'),
    hasFail: !!document.getElementById('global-fail-count'),
    hasProgress: !!document.getElementById('global-progress-label'),
    hasLog: !!document.getElementById('global-log-status'),
    statusText: document.getElementById('global-status')?.textContent,
    roundText: document.getElementById('global-round-id')?.textContent
  })`);
  check('Global status bar exists', gsb.barExists);
  check('Global status field', gsb.hasStatus);
  check('Global round ID field', gsb.hasRound);
  check('Global stage ID field', gsb.hasStage);
  check('Global audit result field', gsb.hasAudit);
  check('Global fail count field', gsb.hasFail);
  check('Global progress field', gsb.hasProgress);
  check('Global log status field', gsb.hasLog);

  // === TEST 4: Panel toolbars with provider selectors and badges ===
  console.log('\n[4] Panel toolbars (provider + badge)');
  const toolbars = await evaluate(`({
    auditorHasProvider: !!document.querySelector('[aria-label="Reviewer slot panel"] #auditor-select'),
    auditorHasBadge: !!document.getElementById('auditor-status-badge'),
    builderHasProvider: !!document.querySelector('[aria-label="Worker slot panel"] #builder-select'),
    builderHasBadge: !!document.getElementById('builder-status-badge'),
    supervisorHasProvider: !!document.getElementById('supervisor-select')
  })`);
  check('Reviewer provider selector exists', toolbars.auditorHasProvider);
  check('Reviewer status badge exists', toolbars.auditorHasBadge);
  check('Worker provider selector exists', toolbars.builderHasProvider);
  check('Worker status badge exists', toolbars.builderHasBadge);
  check('Supervisor provider selector exists', toolbars.supervisorHasProvider);

  // === TEST 5: Panel session info (session ID, connection, line count, clear) ===
  console.log('\n[5] Panel session info');
  const sessionInfo = await evaluate(`({
    auditorHasSession: !!document.getElementById('auditor-session-id'),
    auditorHasConn: !!document.getElementById('auditor-conn-status'),
    auditorHasLineCount: !!document.getElementById('auditor-line-count'),
    auditorHasClear: !!document.getElementById('auditor-clear'),
    builderHasSession: !!document.getElementById('builder-session-id'),
    builderHasConn: !!document.getElementById('builder-conn-status'),
    builderHasLineCount: !!document.getElementById('builder-line-count'),
    builderHasClear: !!document.getElementById('builder-clear'),
    supervisorHasSession: !!document.getElementById('supervisor-session-id'),
    supervisorHasLineCount: !!document.getElementById('supervisor-line-count'),
    supervisorHasClear: !!document.getElementById('supervisor-clear')
  })`);
  check('Auditor session ID exists', sessionInfo.auditorHasSession);
  check('Auditor connection status exists', sessionInfo.auditorHasConn);
  check('Auditor line count exists', sessionInfo.auditorHasLineCount);
  check('Auditor clear button exists', sessionInfo.auditorHasClear);
  check('Builder session ID exists', sessionInfo.builderHasSession);
  check('Builder connection status exists', sessionInfo.builderHasConn);
  check('Builder line count exists', sessionInfo.builderHasLineCount);
  check('Builder clear button exists', sessionInfo.builderHasClear);
  check('Supervisor session ID exists', sessionInfo.supervisorHasSession);
  check('Supervisor line count exists', sessionInfo.supervisorHasLineCount);
  check('Supervisor clear button exists', sessionInfo.supervisorHasClear);

  // === TEST 6: Supervisor Terminal expand/collapse ===
  console.log('\n[6] Supervisor Terminal expand/collapse');
  const toggleCheck = await evaluate(`(() => {
    const st = document.getElementById('supervisor-terminal');
    const btn = document.getElementById('supervisor-toggle');
    if (!st || !btn) return { toggleBtnExists: false, terminalExists: !!st };
    const wasExpanded = !st.classList.contains('collapsed');
    btn.click();
    const isCollapsed = st.classList.contains('collapsed');
    btn.click();
    const isExpandedAgain = !st.classList.contains('collapsed');
    return { toggleBtnExists: true, terminalExists: true, wasExpanded, isCollapsed, isExpandedAgain };
  })()`);
  check('Supervisor toggle button exists', toggleCheck.toggleBtnExists);
  check('Supervisor terminal exists', toggleCheck.terminalExists);
  check('Collapse works', toggleCheck.isCollapsed);
  check('Expand works', toggleCheck.isExpandedAgain);

  // === TEST 7: Control buttons state transition ===
  console.log('\n[7] Control buttons existence');
  const btnCheck = await evaluate(`({
    hasStart: !!document.getElementById('start-loop'),
    hasRun: !!document.getElementById('run-one-round'),
    hasPause: !!document.getElementById('pause-loop'),
    hasResume: !!document.getElementById('resume-loop'),
    hasStop: !!document.getElementById('stop-loop'),
    hasTakeover: !!document.getElementById('manual-takeover'),
    hasPermission: !!document.getElementById('permission-select')
  })`);
  check('Start button exists', btnCheck.hasStart);
  check('Run one round button exists', btnCheck.hasRun);
  check('Pause button exists', btnCheck.hasPause);
  check('Resume button exists', btnCheck.hasResume);
  check('Stop button exists', btnCheck.hasStop);
  check('Manual takeover button exists', btnCheck.hasTakeover);
  check('Permission select exists', btnCheck.hasPermission);

  // === TEST 8: Terminals are independent ===
  console.log('\n[8] Terminal independence');
  const termCheck = await evaluate(`({
    hasAuditorTerm: !!document.getElementById('auditor-terminal'),
    hasSupervisorTerm: !!document.getElementById('supervisor-terminal'),
    hasBuilderTerm: !!document.getElementById('builder-terminal')
  })`);
  check('Auditor terminal exists', termCheck.hasAuditorTerm);
  check('Supervisor terminal exists', termCheck.hasSupervisorTerm);
  check('Builder terminal exists', termCheck.hasBuilderTerm);

  // === TEST 9: Settings panel hidden, Review/Handoff in Settings ===
  console.log('\n[9] Settings panel - Review/Handoff hidden');
  const settingsCheck = await evaluate(`({
    settingsHidden: document.getElementById('settings-panel')?.hidden === true,
    memoryInSettings: !!document.getElementById('settings-memory-editor'),
    handoffInSettings: !!document.getElementById('settings-handoff-editor'),
    nextPromptInSettings: !!document.getElementById('settings-next-prompt-editor'),
    reviewOnMain: !!document.getElementById('memory-editor') || !!document.getElementById('handoff-editor'),
    previewHidden: document.getElementById('preview-panel')?.hidden === true
  })`);
  check('Settings panel hidden by default', settingsCheck.settingsHidden);
  check('Memory editor in Settings', settingsCheck.memoryInSettings);
  check('Handoff editor in Settings', settingsCheck.handoffInSettings);
  check('Next prompt editor in Settings', settingsCheck.nextPromptInSettings);
  check('Review/Handoff NOT on main page', !settingsCheck.reviewOnMain);
  check('Preview panel hidden by default', settingsCheck.previewHidden);

  // === TEST 10: Project directory picker safe ===
  console.log('\n[10] Project directory picker safety');
  const dirCheck = await evaluate(`({
    dirInputExists: !!document.getElementById('project-dir'),
    selectBtnExists: !!document.getElementById('select-project-dir'),
    dirIsReadonly: document.getElementById('project-dir')?.readOnly === true,
    dirValue: document.getElementById('project-dir')?.value
  })`);
  check('Project dir input exists', dirCheck.dirInputExists);
  check('Select dir button exists', dirCheck.selectBtnExists);
  check('Dir input is readonly', dirCheck.dirIsReadonly);
  check('Default dir value set', dirCheck.dirValue === 'C:\\AgentLoopHub Mini');

  // === TEST 11: Settings button opens settings ===
  console.log('\n[11] Settings open/close');
  await evaluate(`document.getElementById('topbar-settings').click(); true`);
  await wait(200);
  const settingsOpened = await evaluate(`!document.getElementById('settings-panel').hidden`);
  check('Settings panel opens on click', settingsOpened);
  
  await evaluate(`document.getElementById('settings-close').click(); true`);
  await wait(200);
  const settingsClosed = await evaluate(`document.getElementById('settings-panel').hidden`);
  check('Settings panel closes on close button', settingsClosed);

  // === TEST 12: Permission visible on home page ===
  console.log('\n[12] Permission visible on home page');
  const permCheck = await evaluate(`document.getElementById('permission-select').offsetParent !== null`);
  check('Permission dropdown visible on home page', permCheck);

  // === TEST 13: Topbar only has Preview and Settings ===
  console.log('\n[13] Topbar buttons');
  const topbarCheck = await evaluate(`({
    previewExists: !!document.getElementById('topbar-preview'),
    settingsExists: !!document.getElementById('topbar-settings'),
    biddingExists: !!document.getElementById('topbar-bidding'),
    buttonCount: document.querySelectorAll('.topbar button').length
  })`);
  check('Preview button exists', topbarCheck.previewExists);
  check('Settings button exists', topbarCheck.settingsExists);
  check('Bidding button does NOT exist', !topbarCheck.biddingExists);
  check('Exactly 2 topbar buttons', topbarCheck.buttonCount === 2);

  // === TEST 14: No real CLI integration ===
  console.log('\n[14] No real CLI');
  const realCliCheck = await evaluate(`window.agentLoopHub.state.read().then(s => ({
    realCliEnabled: s.real_cli_integration_enabled,
    status: s.status
  }))`);
  check('Real CLI integration is disabled', realCliCheck.realCliEnabled === false);

  if (stderr.trim()) console.log('\nelectron stderr:', stderr.trim());

  console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(`W049 regression smoke FAIL: ${e.message}`);
  process.exitCode = 1;
}).finally(() => {
  if (ws) ws.close();
  if (electronProcess && !electronProcess.killed) electronProcess.kill();
});
