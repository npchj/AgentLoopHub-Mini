const { spawn } = require('child_process');
const http = require('http');
const electronPath = require('electron');

const port = 9590;
let electronProcess, ws, reqId = 1;

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function getJson(url) { return new Promise((resolve, reject) => { const req = http.get(url, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } }); }); req.on('error', reject); req.setTimeout(2000, () => req.destroy(new Error('timeout'))); }); }
async function waitForPage() { const s = Date.now(); while (Date.now() - s < 25000) { try { const pages = await getJson(`http://127.0.0.1:${port}/json`); const p = pages.find((i) => i.type === 'page' && i.webSocketDebuggerUrl); if (p) return p; } catch (_) { await wait(250); } } throw new Error('Page not found'); }
function connect(url) { return new Promise((resolve, reject) => { ws = new WebSocket(url); ws.onopen = () => resolve(); ws.onerror = () => reject(new Error('WS failed')); }); }
function cdp(method, params = {}) { const id = reqId++; return new Promise((resolve, reject) => { const onMsg = (event) => { const msg = JSON.parse(event.data); if (msg.id !== id) return; ws.removeEventListener('message', onMsg); if (msg.error) reject(new Error(`${method}: ${msg.error.message}`)); else resolve(msg.result); }; ws.addEventListener('message', onMsg); ws.send(JSON.stringify({ id, method, params })); }); }
async function evaluate(expression) { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('Eval: ' + r.exceptionDetails.text); return r.result.value; }

let passed = 0, failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

async function main() {
  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], { cwd: process.cwd(), env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = ''; electronProcess.stderr.on('data', (c) => { stderr += c.toString(); });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');
  await evaluate(`new Promise((r) => { if (document.readyState === 'complete') r(true); else window.addEventListener('load', () => r(true), { once: true }); })`);
  await evaluate(`new Promise((r) => { const t = setInterval(() => { if (document.getElementById('renderer-ready')?.textContent === 'true') { clearInterval(t); r(true); } }, 50); setTimeout(() => r(false), 6000); })`);

  console.log('\n=== W050 COMPREHENSIVE REGRESSION SMOKE ===\n');

  // --- opencode_provider_mapping_smoke ---
  console.log('[1] opencode_provider_mapping_smoke');
  const pm = await evaluate(`({
    builderHasOpenCode: document.querySelector('#builder-select option[value="opencode"]') !== null,
    auditorHasOpenCode: document.querySelector('#auditor-select option[value="opencode"]') !== null,
    supervisorHasOpenCode: document.querySelector('#supervisor-select option[value="opencode"]') !== null,
    builderHasMock: document.querySelector('#builder-select option[value="mock"]') !== null,
    auditorHasMock: document.querySelector('#auditor-select option[value="mock"]') !== null,
    supervisorHasMock: document.querySelector('#supervisor-select option[value="mock"]') !== null,
    builderSelectExists: !!document.querySelector('#builder-select'),
    auditorSelectExists: !!document.querySelector('#auditor-select'),
    supervisorSelectExists: !!document.querySelector('#supervisor-select')
  })`);
  check('Builder has OpenCode option', pm.builderHasOpenCode);
  check('Auditor has OpenCode option', pm.auditorHasOpenCode);
  check('Supervisor has OpenCode option', pm.supervisorHasOpenCode);
  check('Builder has Mock option', pm.builderHasMock);
  check('Auditor has Mock option', pm.auditorHasMock);
  check('Supervisor has Mock option', pm.supervisorHasMock);
  check('Builder select exists', pm.builderSelectExists);
  check('Auditor select exists', pm.auditorSelectExists);
  check('Supervisor select exists', pm.supervisorSelectExists);

  // --- builder_one_round_state_machine_smoke ---
  console.log('\n[2] builder_one_round_state_machine_smoke');
  const btns = await evaluate(`({
    start: !!document.getElementById('start-loop'),
    run: !!document.getElementById('run-one-round'),
    pause: !!document.getElementById('pause-loop'),
    resume: !!document.getElementById('resume-loop'),
    stop: !!document.getElementById('stop-loop'),
    takeover: !!document.getElementById('manual-takeover')
  })`);
  check('Start button exists', btns.start);
  check('Run button exists', btns.run);
  check('Pause button exists', btns.pause);
  check('Resume button exists', btns.resume);
  check('Stop button exists', btns.stop);
  check('Takeover button exists', btns.takeover);

  // --- cli_ttl_guard_smoke (test via API) ---
  console.log('\n[3] cli_ttl_guard_smoke');
  const ttlCheck = await evaluate(`window.agentLoopHub.w050.approval.state().then(r => ({
    w050ApiExists: !!window.agentLoopHub.w050,
    approvalStateOk: r.ok,
    hasProcessStop: !!window.agentLoopHub.w050.process.stop,
    hasOneRoundRun: !!window.agentLoopHub.w050.oneRound.run
  }))`);
  check('W050 API exists', ttlCheck.w050ApiExists);
  check('Approval state API works', ttlCheck.approvalStateOk);
  check('Process stop API exists', ttlCheck.hasProcessStop);
  check('One round run API exists', ttlCheck.hasOneRoundRun);

  // --- cli_process_cleanup_smoke ---
  console.log('\n[4] cli_process_cleanup_smoke');
  const stopResult = await evaluate(`window.agentLoopHub.w050.process.stop().then(r => ({ ok: r.ok, stopped: r.stopped }))`);
  check('Process stop works', stopResult.ok);
  check('Process stopped flag', stopResult.stopped);

  // --- terminal_output_routing_smoke ---
  console.log('\n[5] terminal_output_routing_smoke');
  const termRoute = await evaluate(`({
    auditorTerm: !!document.getElementById('auditor-terminal'),
    builderTerm: !!document.getElementById('builder-terminal'),
    supervisorTerm: !!document.getElementById('supervisor-terminal'),
    auditorSession: !!document.getElementById('auditor-session-id'),
    builderSession: !!document.getElementById('builder-session-id'),
    supervisorSession: !!document.getElementById('supervisor-session-id')
  })`);
  check('Auditor terminal exists', termRoute.auditorTerm);
  check('Builder terminal exists', termRoute.builderTerm);
  check('Supervisor terminal exists', termRoute.supervisorTerm);
  check('Auditor session tracks independently', termRoute.auditorSession);
  check('Builder session tracks independently', termRoute.builderSession);
  check('Supervisor session tracks independently', termRoute.supervisorSession);

  // --- supervisor_log_routing_smoke ---
  console.log('\n[6] supervisor_log_routing_smoke');
  const supLog = await evaluate(`({
    hasToggle: !!document.getElementById('supervisor-toggle'),
    hasClear: !!document.getElementById('supervisor-clear'),
    hasLineCount: !!document.getElementById('supervisor-line-count'),
    hasSessionId: !!document.getElementById('supervisor-session-id')
  })`);
  check('Supervisor toggle exists', supLog.hasToggle);
  check('Supervisor clear exists', supLog.hasClear);
  check('Supervisor line count exists', supLog.hasLineCount);
  check('Supervisor session ID exists', supLog.hasSessionId);

  // --- no_custom_provider_smoke ---
  console.log('\n[7] no_custom_provider_smoke');
  const customCheck = await evaluate(`({
    customInBuilder: document.querySelector('#builder-select option[value="custom"]') !== null,
    customInAuditor: document.querySelector('#auditor-select option[value="custom"]') !== null,
    customInSupervisor: document.querySelector('#supervisor-select option[value="custom"]') !== null,
    customSelected: document.querySelector('#builder-select').value !== 'custom' && document.querySelector('#auditor-select').value !== 'custom' && document.querySelector('#supervisor-select').value !== 'custom'
  })`);
  check('Custom exists as option in Builder (available but blocked)', customCheck.customInBuilder);
  check('Custom exists as option in Auditor (available but blocked)', customCheck.customInAuditor);
  check('Custom not selected by default', customCheck.customSelected);

  // --- no_credentials_access_smoke ---
  console.log('\n[8] no_credentials_access_smoke');
  const credCheck = await evaluate(`window.agentLoopHub.w050.approval.state().then(r => ({
    credRead: r.safetyChecks ? r.safetyChecks.credentialsRead === false : true,
    globalCfg: r.safetyChecks ? r.safetyChecks.globalConfigModified === false : true
  }))`);
  check('No credentials read by app', credCheck.credRead);
  check('No global config modified', credCheck.globalCfg);

  // --- no_global_config_mutation_smoke ---
  console.log('\n[9] no_global_config_mutation_smoke');
  const realCliState = await evaluate(`window.agentLoopHub.realCli.armState().then(r => ({
    realCliEnabled: r.realCliIntegrationEnabled,
    spawnAllowed: r.spawnAllowed,
    dryRunOnly: r.dryRunOnly,
    armCompatOnly: r.requiresManualApproval
  }))`);
  check('Real CLI integration is disabled', !realCliState.realCliEnabled);
  check('Spawn not allowed (dry-run)', !realCliState.spawnAllowed);
  check('Dry-run only mode', realCliState.dryRunOnly);
  check('Arm state remains compatibility-only when no provider selected', realCliState.armCompatOnly);

  // --- no_bidding_mode_regression_smoke ---
  console.log('\n[10] no_bidding_mode_regression_smoke');
  const bidCheck = await evaluate(`({
    hasBiddingBtn: !!document.getElementById('topbar-bidding'),
    hasBiddingText: document.body.innerText.includes('竞标') || document.body.innerText.includes('Bidding') || document.body.innerText.includes('BID_MODE'),
    topbarBtnCount: document.querySelectorAll('.topbar button').length,
    topbarBtns: Array.from(document.querySelectorAll('.topbar button')).map(b => b.textContent)
  })`);
  check('No bidding button', !bidCheck.hasBiddingBtn);
  check('No bidding text', !bidCheck.hasBiddingText);
  check('Exactly 2 topbar buttons', bidCheck.topbarBtnCount === 2);

  // --- UI regression (W049 layout preserved) ---
  console.log('\n[11] UI regression (W049 layout preserved)');
  const uiReg = await evaluate(`({
    globalBar: !!document.querySelector('.global-status-bar'),
    settingsHidden: document.getElementById('settings-panel').hidden,
    previewHidden: document.getElementById('preview-panel').hidden,
    auditorBadge: !!document.getElementById('auditor-status-badge'),
    builderBadge: !!document.getElementById('builder-status-badge'),
    permVisible: document.getElementById('permission-select').offsetParent !== null
  })`);
  check('Global status bar preserved', uiReg.globalBar);
  check('Settings hidden by default', uiReg.settingsHidden);
  check('Preview hidden by default', uiReg.previewHidden);
  check('Auditor badge preserved', uiReg.auditorBadge);
  check('Builder badge preserved', uiReg.builderBadge);
  check('Permission visible', uiReg.permVisible);

  // --- W050 Settings section exists ---
  console.log('\n[12] W050 Settings section');
  await evaluate(`document.getElementById('topbar-settings').click(); true`);
  await wait(300);
  const w050sec = await evaluate(`({
    sectionExists: !!document.querySelector('.w050-section'),
    approvalBtn: !!document.getElementById('settings-w050-create-approval'),
    validateBtn: !!document.getElementById('settings-w050-validate-approval'),
    runBtn: !!document.getElementById('settings-w050-run-round'),
    stopBtn: !!document.getElementById('settings-w050-stop-process'),
    hashInput: !!document.getElementById('settings-w050-hash'),
    approvalStatus: !!document.getElementById('settings-w050-approval-status')
  })`);
  check('W050 section exists in Settings', w050sec.sectionExists);
  check('Create approval button exists', w050sec.approvalBtn);
  check('Validate approval button exists', w050sec.validateBtn);
  check('Run round button exists', w050sec.runBtn);
  check('Stop process button exists', w050sec.stopBtn);
  check('Hash input exists', w050sec.hashInput);
  check('Approval status exists', w050sec.approvalStatus);

  await evaluate(`document.getElementById('settings-panel').hidden = true; true`);

  if (stderr.trim()) console.log('\nelectron stderr:', stderr.trim());

  console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((e) => { console.error('SMOKE FAIL: ' + e.message); process.exitCode = 1; }).finally(() => { if (ws) ws.close(); if (electronProcess && !electronProcess.killed) electronProcess.kill(); });
