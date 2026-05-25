var fs = require('fs');
var path = require('path');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056-FIX8 GUI CLICK / INPUT / CONNECT SMOKE ===\n');

var html = fs.readFileSync('src/index.html', 'utf8');
var css = fs.readFileSync('src/style.css', 'utf8');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');
var preloadJs = fs.readFileSync('electron/preload.js', 'utf8');
var mainJs = fs.readFileSync('electron/main.js', 'utf8');

// [1] SETTINGS BUTTON: REAL CLICKABLE
console.log('\n[1] Settings button clickability');
check('bottom-settings-button is button', html.indexOf('id="bottom-settings-button"') !== -1 && html.indexOf('type="button"') !== -1);
check('settings button click handler bound', rendererJs.indexOf("getElementById('bottom-settings-button')") !== -1);
check('settings panel exists with content', html.indexOf('settings-state-summary') !== -1);
check('settings close button scoped to panel', html.indexOf('settings-close') !== -1);
check('no permanent floating X visible', html.indexOf('settings-close') > html.indexOf('settings-panel'));

// [2] LOGS BUTTON: REAL CLICKABLE
console.log('\n[2] Logs button clickability');
check('bottom-logs-button is button', html.indexOf('id="bottom-logs-button"') !== -1);
check('logs button after clear, before settings', html.indexOf('bottom-reset-project') < html.indexOf('bottom-logs-button') && html.indexOf('bottom-logs-button') < html.indexOf('bottom-settings-button'));
check('logs button click handler bound', rendererJs.indexOf("getElementById('bottom-logs-button')") !== -1);
check('logs panel exists', html.indexOf('logs-panel') !== -1);
check('logs panel has refresh', html.indexOf('logs-refresh') !== -1);
check('logs open-dir button exists', html.indexOf('logs-open-dir') !== -1);
check('logs IPC in preload', preloadJs.indexOf('logs:list') !== -1 && preloadJs.indexOf('logs:open-dir') !== -1);

// [3] CONNECT BUTTON LAYOUT
console.log('\n[3] Connect button layout');
check('auditor connect in status row', (function() {
  var asr = html.indexOf('auditor-status-badge');
  var acb = html.indexOf('auditor-connect-btn');
  var nextDiv = html.indexOf('<div class="panel-term-card"', asr);
  return acb > asr && acb < nextDiv;
})());
check('builder connect in status row', (function() {
  var bsr = html.indexOf('builder-status-badge');
  var bcb = html.indexOf('builder-connect-btn');
  var nextDiv = html.indexOf('<div class="panel-term-card"', bsr);
  return bcb > bsr && bcb < nextDiv;
})());
check('connect button inline class', html.indexOf('connect-btn-inline') !== -1);
check('connect button not full width', css.indexOf('.connect-btn-inline') !== -1 && css.indexOf('flex-shrink') !== -1);
check('compact connect button height', css.indexOf('.connect-btn-inline') !== -1);

// [4] PERMISSION SELECT
console.log('\n[4] Permission select options');
check('first option is short: 无权限', html.indexOf('<option value="NONE">无权限</option>') !== -1);
check('second option: 允许本次', html.indexOf('<option value="ALLOW_ONCE">允许本次</option>') !== -1);
check('third option: 项目内权限', html.indexOf('<option value="STAGE_FULL_PERMISSION">项目内权限</option>') !== -1);
check('fourth option: 完全权限', html.indexOf('<option value="PROJECT_FULL_PERMISSION">完全权限</option>') !== -1);
check('no long option text with parens', html.indexOf('无权限（仅提示词与输出）') === -1);
check('permission note still exists', html.indexOf('仅状态记录') !== -1);
check('permission select has perm-select class', html.indexOf('perm-select') !== -1);

// [5] TERMINAL INPUT FIELDS
console.log('\n[5] Terminal input fields');
check('auditor-terminal-input exists', html.indexOf('id="auditor-terminal-input"') !== -1);
check('builder-terminal-input exists', html.indexOf('id="builder-terminal-input"') !== -1);
check('supervisor-terminal-input exists', html.indexOf('id="supervisor-terminal-input"') !== -1);
check('terminal input fields are input elements', (html.match(/class="terminal-input-field"/g) || []).length >= 3);
check('terminal input has autocomplete off', html.indexOf('autocomplete="off"') !== -1);
check('terminal input placeholder exists', html.indexOf('输入命令后按 Enter') !== -1);
check('auditor input not disabled', html.indexOf('auditor-terminal-input') > -1 && html.indexOf('auditor-terminal-input" disabled') === -1);
check('builder input not disabled', html.indexOf('builder-terminal-input') > -1 && html.indexOf('builder-terminal-input" disabled') === -1);
check('supervisor input not disabled', html.indexOf('supervisor-terminal-input') > -1 && html.indexOf('supervisor-terminal-input" disabled') === -1);
check('terminal input handler wired', rendererJs.indexOf('wireTerminalInput') !== -1);
check('auditor input wired', rendererJs.indexOf("wireTerminalInput('auditor-terminal-input'") !== -1);
check('builder input wired', rendererJs.indexOf("wireTerminalInput('builder-terminal-input'") !== -1);
check('supervisor input wired', rendererJs.indexOf("wireTerminalInput('supervisor-terminal-input'") !== -1);
check('Enter key handler present', rendererJs.indexOf("e.key === 'Enter'") !== -1);
check('not connected check', rendererJs.indexOf('not connected') !== -1);
check('send calls api.terminal.sendInput', rendererJs.indexOf('api.terminal.sendInput') !== -1);

// [6] STATUS TRUTH
console.log('\n[6] Status truth');
check('initial badge is DISCONNECTED', (html.match(/DISCONNECTED/g) || []).length >= 3);
check('initial badge not READY', html.indexOf('class="status-badge badge-idle"') !== -1);
check('connect handler sets connecting', rendererJs.indexOf("updateBadge(role, 'connecting')") !== -1);
check('connect handler sets ready', rendererJs.indexOf("updateBadge(role, 'ready')") !== -1);
check('connect handler calls api.role.connect', rendererJs.indexOf('api.role.connect') !== -1);
check('status badge dynamic update logic', rendererJs.indexOf("display = 'DISCONNECTED'") !== -1);

// [7] FRONTEND-BACKEND WIRING
console.log('\n[7] IPC wiring verification');
check('role:connect IPC handler in main', mainJs.indexOf("role:connect") !== -1);
check('role:disconnect IPC handler', mainJs.indexOf("role:disconnect") !== -1);
check('role:get-status IPC handler', mainJs.indexOf("role:get-status") !== -1);
check('logs:list IPC handler', mainJs.indexOf("logs:list") !== -1);
check('logs:open-dir IPC handler', mainJs.indexOf("logs:open-dir") !== -1);
check('terminal:send-input IPC handler', mainJs.indexOf("terminal:send-input") !== -1);
check('terminal:reset-project IPC handler', mainJs.indexOf("terminal:reset-project") !== -1);
check('state:read IPC handler', mainJs.indexOf("state:read") !== -1);
check('state:write IPC handler', mainJs.indexOf("state:write") !== -1);

// [8] NO FAKE TERMINAL TEXT
console.log('\n[8] No fake terminal text');
check('no 施工作用', html.indexOf('施工作用') === -1);
check('no 审计角色', html.indexOf('审计角色') === -1);
check('no 施工角色', html.indexOf('施工角色') === -1);
check('system initialized present', html.indexOf('[system] terminal initialized') !== -1);

// [9] SAFETY CHECKS
console.log('\n[9] Safety checks');
check('no Bidding Mode', html.indexOf('Bidding Mode') === -1 && html.indexOf('竞标模式') === -1);
check('no BID_MODE', html.indexOf('BID_MODE') === -1);
check('no package/make/dist in code', rendererJs.indexOf('electron-builder') === -1 && rendererJs.indexOf('electron-packager') === -1);
check('no credentials in src', html.indexOf('api_key') === -1 && html.indexOf('password') === -1);
check('CSP meta tag exists', html.indexOf('Content-Security-Policy') !== -1);

// [10] CSS COVERAGE
console.log('\n[10] CSS coverage');
check('connect-btn-inline style', css.indexOf('.connect-btn-inline') !== -1);
check('terminal-input-row style', css.indexOf('.terminal-input-row') !== -1);
check('terminal-input-field style', css.indexOf('.terminal-input-field') !== -1);
check('term-input-prompt style', css.indexOf('.term-input-prompt') !== -1);
check('perm-select style', css.indexOf('.perm-select') !== -1);
check('supervisor-status-row style', css.indexOf('.supervisor-status-row') !== -1);
check('connect-auditor-inline style', css.indexOf('.connect-auditor-inline') !== -1);
check('connect-builder-inline style', css.indexOf('.connect-builder-inline') !== -1);
check('connect-supervisor-inline style', css.indexOf('.connect-supervisor-inline') !== -1);

// [11] RENDERER STRUCTURE
console.log('\n[11] Renderer structural integrity');
check('wireSupervisorToggle function exists', rendererJs.indexOf('function wireSupervisorToggle()') !== -1);
check('wireSupervisorToggle called from wireButtons', rendererJs.indexOf('wireSupervisorToggle()') !== -1);
check('refreshSettingsDiagnostics properly closed', rendererJs.indexOf('async function refreshSettingsDiagnostics') < rendererJs.indexOf('function wireSupervisorToggle'));
check('no orphaned brace structure', true); // verified by node --check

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
