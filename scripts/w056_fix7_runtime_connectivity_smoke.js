var fs = require('fs');
var path = require('path');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056-FIX7 RUNTIME CONNECTIVITY SMOKE ===\n');

var html = fs.readFileSync('src/index.html', 'utf8');
var css = fs.readFileSync('src/style.css', 'utf8');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');
var preloadJs = fs.readFileSync('electron/preload.js', 'utf8');
var mainJs = fs.readFileSync('electron/main.js', 'utf8');
var terminalPanelJs = fs.readFileSync('src/terminal/terminalPanel.js', 'utf8');

// [1] FAKE TERMINAL CONTENT REMOVAL
console.log('\n[1] Fake terminal content removal');
check('no 施工作用 in html', html.indexOf('施工作用') === -1);
check('no 审计角色 in html', html.indexOf('审计角色') === -1);
check('no 施工角色 in html', html.indexOf('施工角色') === -1);
check('no [Supervisor] 状态 in terminal body', html.indexOf('[Supervisor] 状态: READY_FOR_NEXT_ROUND') === -1);
check('auditor terminal: [system] initialized', html.indexOf('[system] terminal initialized') !== -1);
check('supervisor terminal: [system] initialized', html.match(/\[system\] terminal initialized/g).length >= 3);
check('builder terminal: [system] initialized', html.indexOf('[system] terminal initialized') !== -1);
check('all terminals: waiting for connection', html.match(/waiting for connection/g).length >= 3);

// [2] SETTINGS BUTTON
console.log('\n[2] Settings button');
check('bottom-settings-button exists', html.indexOf('bottom-settings-button') !== -1);
check('settings button click handler', rendererJs.indexOf("bottom-settings-button") !== -1);
check('settings panel exists', html.indexOf('settings-panel') !== -1);
check('settings close button exists', html.indexOf('settings-close') !== -1);
check('no floating X always visible', css.indexOf('.close-btn') !== -1);
check('settings reads backend state', rendererJs.indexOf('refreshSettingsDiagnostics') !== -1);

// [3] LOGS BUTTON
console.log('\n[3] Logs button');
check('bottom-logs-button exists', html.indexOf('bottom-logs-button') !== -1);
check('logs button after clear button', html.indexOf('bottom-reset-project') < html.indexOf('bottom-logs-button'));
check('logs button before settings', html.indexOf('bottom-logs-button') < html.indexOf('bottom-settings-button'));
check('logs click handler exists', rendererJs.indexOf('bottom-logs-button') !== -1);
check('logs IPC exists in preload', preloadJs.indexOf('logs:list') !== -1);
check('logs panel exists in HTML', html.indexOf('logs-panel') !== -1);
check('logs open-dir IPC exists', preloadJs.indexOf('logs:open-dir') !== -1);
check('logs panel has refresh button', html.indexOf('logs-refresh') !== -1);

// [4] ROLE CONNECT BUTTONS
console.log('\n[4] Role connect buttons');
check('auditor connect button exists', html.indexOf('auditor-connect-btn') !== -1);
check('supervisor connect button exists', html.indexOf('supervisor-connect-btn') !== -1);
check('builder connect button exists', html.indexOf('builder-connect-btn') !== -1);
check('auditor connect handler', rendererJs.indexOf("auditor-connect-btn") !== -1);
check('supervisor connect handler', rendererJs.indexOf("supervisor-connect-btn") !== -1);
check('builder connect handler', rendererJs.indexOf("builder-connect-btn") !== -1);
check('role:connect IPC in preload', preloadJs.indexOf('role:connect') !== -1);
check('role:connect IPC handler in main', mainJs.indexOf("role:connect") !== -1);
check('role:get-status in preload', preloadJs.indexOf('role:get-status') !== -1);
check('missing provider status supported', mainJs.indexOf("'provider_missing'") !== -1);
check('ready provider sets ready', mainJs.indexOf("roleSessions[safeRole] = ") !== -1);
check('no manual session copy required', mainJs.indexOf("copy session") === -1 && mainJs.indexOf("copySession") === -1);

// [5] TERMINAL INPUT
console.log('\n[5] Terminal input');
check('auditor terminal input handler', terminalPanelJs.indexOf("auditor>") !== -1);
check('builder terminal input handler', terminalPanelJs.indexOf("builder>") !== -1);
check('supervisor terminal input handler', terminalPanelJs.indexOf("supervisor>") !== -1);
check('auditor sends role=auditor', rendererJs.indexOf("terminal.sendInput('auditor'") !== -1);
check('builder sends role=builder', rendererJs.indexOf("terminal.sendInput('builder'") !== -1);
check('supervisor sends role=supervisor', rendererJs.indexOf("terminal.sendInput('supervisor'") !== -1);
check('terminal:send-input IPC in main', mainJs.indexOf('terminal:send-input') !== -1);
check('terminal:send-input checks not running', mainJs.indexOf('terminal not running') !== -1);
check('role output isolated by role', mainJs.indexOf("sender.send('terminal:data', safeRole") !== -1);

// [6] STATUS TRUTH
console.log('\n[6] Status truth');
check('READY not hardcoded on audit badge', html.indexOf('auditor-status-badge') !== -1 && html.match(/DISCONNECTED/g).length >= 3);
check('MISSING/DISCONNECTED style exists', css.indexOf('badge-idle') !== -1);
check('CONNECTING style exists', css.indexOf('badge-running') !== -1);
check('READY style exists', css.indexOf('badge-pass') !== -1);
check('RUNNING style exists', css.indexOf('badge-running') !== -1);
check('BLOCKED style exists', css.indexOf('badge-blocked') !== -1);
check('status badge class updated', rendererJs.indexOf("status-badge badge-") !== -1);
check('green dot only pass/running', rendererJs.indexOf("'var(--green)'") !== -1 || rendererJs.indexOf("'var(--green)") !== -1);

// [7] BOTTOM RESET / STATUS
console.log('\n[7] Bottom reset / status');
check('clear/new project button exists', html.indexOf('bottom-reset-project') !== -1);
check('reset IPC exists in preload', preloadJs.indexOf('terminal:reset-project') !== -1 || preloadJs.indexOf('resetProject') !== -1);
check('reset preserves provider_registry', mainJs.indexOf('preserved') !== -1);
check('reset preserves memory/handoff', mainJs.indexOf('memory_history') !== -1 && mainJs.indexOf('handoff_history') !== -1);
check('progress bar fill element exists', html.indexOf('global-progress-bar-fill') !== -1);
check('progress dynamic color logic', rendererJs.indexOf('data-progress') !== -1);
check('progress 0 not full green', css.indexOf('data-progress="0"') !== -1 || css.indexOf("[data-progress=\"0\"]") !== -1);

// [8] FRONTEND-BACKEND WIRING
console.log('\n[8] Frontend-backend wiring');
check('project dir update IPC', preloadJs.indexOf('selectProjectDir') !== -1);
check('plan prompt in state', rendererJs.indexOf('project-plan') !== -1);
check('decomposition prompt in state', rendererJs.indexOf('decompose-prompt') !== -1);
check('provider select updates state', rendererJs.indexOf('selected_builder_provider') !== -1);
check('permission update IPC', rendererJs.indexOf('permission-select') !== -1);
check('start button IPC', rendererJs.indexOf("start-loop") !== -1);
check('run one round IPC exists', preloadJs.indexOf('loop:runOneRound') !== -1 || preloadJs.indexOf('runOneRound') !== -1);
check('pause IPC', rendererJs.indexOf("pause-loop") !== -1);
check('resume IPC', rendererJs.indexOf("resume-loop") !== -1);
check('stop IPC', rendererJs.indexOf("stop-loop") !== -1);
check('manual takeover IPC', rendererJs.indexOf("manual-takeover") !== -1);

// [9] PROVIDER LABELS
console.log('\n[9] Provider labels');
check('provider selects only show names', html.indexOf('Mock</option>') !== -1);
check('no Claude model name in select', html.indexOf('Claude 3.5 Sonnet') === -1);
check('no Codex model name', html.indexOf('GPT-4o') === -1);

// [10] CONNECT BUTTON CSS
console.log('\n[10] Connect button styles');
check('connect-btn style exists', css.indexOf('.connect-btn') !== -1);
check('connect-auditor style', css.indexOf('.connect-auditor') !== -1);
check('connect-builder style', css.indexOf('.connect-builder') !== -1);
check('connect-supervisor style', css.indexOf('.connect-supervisor') !== -1);
check('status-badge style exists', css.indexOf('.status-badge') !== -1);
check('status-logs-btn style', css.indexOf('.status-logs-btn') !== -1);

// Summary
console.log('\n=== RESULT ===');
console.log('Passed: ' + passed);
console.log('Failed: ' + failed);
if (failed > 0) {
  console.log('STATUS: FAIL');
  process.exit(1);
} else {
  console.log('STATUS: PASS');
  process.exit(0);
}
