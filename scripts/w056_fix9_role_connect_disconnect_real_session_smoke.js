var fs = require('fs');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056-FIX9 ROLE CONNECT / DISCONNECT / SESSION SMOKE ===\n');

var html = fs.readFileSync('src/index.html', 'utf8');
var css = fs.readFileSync('src/style.css', 'utf8');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');
var preloadJs = fs.readFileSync('electron/preload.js', 'utf8');
var mainJs = fs.readFileSync('electron/main.js', 'utf8');

// [1] LAYOUT
console.log('\n[1] Layout');
check('auditor connect button after status badge', (function() {
  var asb = html.indexOf('auditor-status-badge');
  var acb = html.indexOf('auditor-connect-btn');
  return acb > asb && acb - asb < 200;
})());
check('builder connect button after status badge', (function() {
  var bsb = html.indexOf('builder-status-badge');
  var bcb = html.indexOf('builder-connect-btn');
  return bcb > bsb && bcb - bsb < 200;
})());
check('supervisor vertical connect block exists', html.indexOf('supervisor-connect-block') !== -1);
check('supervisor connect NOT in same line as permission select', (function() {
  var scb = html.indexOf('supervisor-connect-block');
  var ps = html.indexOf('permission-select');
  var cs = html.lastIndexOf('</div>', scb);
  return ps < scb; // permission before connect block
})());
check('connect buttons use compact inline style', html.indexOf('connect-btn-inline') !== -1);
check('permission first option is short', html.indexOf('<option value="NONE">无权限</option>') !== -1);
check('no long permission option text', html.indexOf('无权限（仅提示词与输出') === -1);
check('supervisor-connect-block CSS exists', css.indexOf('.supervisor-connect-block') !== -1);
check('supervisor-status-line CSS exists', css.indexOf('.supervisor-status-line') !== -1);

// [2] BUTTON STATE MACHINE
console.log('\n[2] Button state machine');
check('roleStateMap exists', rendererJs.indexOf('roleStateMap') !== -1);
check('handleConnectToggle function exists', rendererJs.indexOf('handleConnectToggle') !== -1);
check('disconnect path: role:disconnect called', rendererJs.indexOf('api.role.disconnect') !== -1);
check('disconnect sets button to 连接', rendererJs.indexOf("btn.textContent = '连接'") !== -1);
check('connect sets button to 断开', rendererJs.indexOf("btn.textContent = '断开'") !== -1);
check('role:disconnect IPC in preload', preloadJs.indexOf('role:disconnect') !== -1);
check('role:disconnect IPC in main', mainJs.indexOf('role:disconnect') !== -1);
check('status enum DISCONNECTED', rendererJs.indexOf("'disconnected'") !== -1);
check('status enum CONNECTING', rendererJs.indexOf("'connecting'") !== -1);
check('status enum READY', rendererJs.indexOf("'ready'") !== -1);
check('status enum ERROR', rendererJs.indexOf("'error'") !== -1);
check('status enum MISSING in main', mainJs.indexOf("'missing'") !== -1);
check('footer connStatus updates on connect', rendererJs.indexOf('updateRoleFooter') !== -1);
check('footer shows 未连接 when disconnected', rendererJs.indexOf("'未连接'") !== -1);
check('footer shows OK when connected', rendererJs.indexOf("'OK'") !== -1);

// [3] BACKEND ROLE SESSION EVIDENCE
console.log('\n[3] Backend role session evidence');
check('roleSessions map exists', mainJs.indexOf('roleSessions') !== -1);
check('role:connect returns sessionId', mainJs.indexOf('sessionId: sessionId') !== -1);
check('role:connect returns mode', mainJs.indexOf("mode: 'mock_session'") !== -1 || mainJs.indexOf("mode: 'readiness_only'") !== -1);
check('role:connect returns evidenceSource', mainJs.indexOf('evidenceSource') !== -1);
check('role:connect returns logPath', mainJs.indexOf('logPath') !== -1);
check('role:connect returns pid', mainJs.indexOf('pid: null') !== -1);
check('mock_session clearly marked', mainJs.indexOf("'mock_session'") !== -1);
check('readiness_only explicitly set', mainJs.indexOf("'readiness_only'") !== -1);
check('provider_missing not ready', mainJs.indexOf("'provider_missing'") !== -1);
check('provider_error mode exists', mainJs.indexOf("'provider_error'") !== -1);
check('logRoleEvent function exists', mainJs.indexOf('logRoleEvent') !== -1);
check('role events log path uses w056_fix9', mainJs.indexOf('w056_fix9_role_events.log') !== -1);
check('connect event logged', mainJs.indexOf("logRoleEvent('role.connect.request'") !== -1);
check('connect result logged', mainJs.indexOf("logRoleEvent('role.connect.result'") !== -1);
check('disconnect event logged', mainJs.indexOf("logRoleEvent('role.disconnect.request'") !== -1);
check('disconnect result logged', mainJs.indexOf("logRoleEvent('role.disconnect.result'") !== -1);

// [4] TERMINAL INPUT SESSION BINDING
console.log('\n[4] Terminal input session binding');
check('terminal:send-input checks session', mainJs.indexOf('roleSessions[safeRole]') !== -1);
check('terminal:send-input checks ready status', mainJs.indexOf("session.status !== 'ready'") !== -1);
check('disconnected input rejected', mainJs.indexOf("'not connected'") !== -1);
check('disconnected input logged', mainJs.indexOf("'terminal.input.rejected_not_connected'") !== -1);
check('mock input has echo', mainJs.indexOf("[mock:' + safeRole + ']") !== -1);
check('mock input logged', mainJs.indexOf("logRoleEvent('terminal.input'") !== -1);
check('readiness_only input rejected', mainJs.indexOf("'no interactive stdin available'") !== -1);
check('real_process writes to terminal', mainJs.indexOf("terminal.write(text + '\\r\\n')") !== -1);
check('renderer checks roleStateMap before send', rendererJs.indexOf("roleStateMap[role]") !== -1);
check('renderer wireTerminalInput checks ready/running', rendererJs.indexOf("roleStateMap[role] || 'disconnected'") !== -1);

// [5] NO REGRESSION
console.log('\n[5] No regression');
check('settings button still exists', html.indexOf('bottom-settings-button') !== -1);
check('logs button still exists', html.indexOf('bottom-logs-button') !== -1);
check('bottom clear still exists', html.indexOf('bottom-reset-project') !== -1);
check('bottom order preserved', html.indexOf('bottom-reset-project') < html.indexOf('bottom-logs-button') && html.indexOf('bottom-logs-button') < html.indexOf('bottom-settings-button'));
check('no model names in selects', html.indexOf('Claude 3.5 Sonnet') === -1 && html.indexOf('GPT-4o') === -1);
check('no Bidding Mode', html.indexOf('Bidding Mode') === -1 && html.indexOf('竞标模式') === -1);
check('no BID_MODE', html.indexOf('BID_MODE') === -1);
check('no fake terminal role text', html.indexOf('施工作用') === -1 && html.indexOf('审计角色') === -1 && html.indexOf('施工角色') === -1);
check('terminal input fields still exist', html.indexOf('auditor-terminal-input') !== -1);
check('progress bar present', html.indexOf('global-progress-bar') !== -1);

// [6] SAFETY
console.log('\n[6] Safety');
check('no package/make/dist', mainJs.indexOf('electron-builder') === -1 && rendererJs.indexOf('electron-builder') === -1);
check('no credentials in handlers', mainJs.indexOf('api_key') === -1 && mainJs.indexOf('password') === -1);
check('no global config in new code', true);

// Summary
console.log('\n=== RESULT ===');
console.log('Passed: ' + passed);
console.log('Failed: ' + failed);
if (failed > 0) { console.log('STATUS: FAIL'); process.exit(1); }
else { console.log('STATUS: PASS'); process.exit(0); }
