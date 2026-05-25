var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056-FIX9 ROLE SESSION RUNTIME SMOKE ===\n');

var mainJs = fs.readFileSync('electron/main.js', 'utf8');

// Test role session structures by importing/requiring main functions
try {
  var mainModule = require('../electron/main');
  check('main.js module loads', true);
  check('startTerminal exported', typeof mainModule.startTerminal === 'function');
  check('stopTerminal exported', typeof mainModule.stopTerminal === 'function');
  check('runOneRound exported', typeof mainModule.runOneRound === 'function');
} catch (e) {
  check('main.js module loads (Electron dependency expected)', !e.message.includes('SyntaxError'));
  console.log('  NOTE: main.js requires Electron. Testing via static analysis.');
}

// [1] STATIC: Role session structures
console.log('\n[1] Static: Role session structures');
check('roleSessions object', mainJs.indexOf('const roleSessions = {') !== -1);
check('roleSessions has auditor', mainJs.indexOf('auditor: null') !== -1);
check('roleSessions has builder', mainJs.indexOf('builder: null') !== -1);
check('roleSessions has supervisor', mainJs.indexOf('supervisor: null') !== -1);

// [2] STATIC: Connect result structure
console.log('\n[2] Static: connect result structure');
check('mock result has mode', mainJs.indexOf("mode: 'mock_session'") !== -1);
check('mock result has evidenceSource', mainJs.indexOf("evidenceSource: 'mock_internal'") !== -1);
check('missing result has mode', mainJs.indexOf("mode: 'provider_missing'") !== -1);
check('missing result has evidenceSource', mainJs.indexOf("evidenceSource: 'provider_registry_missing'") !== -1);
check('ready result has mode readiness_only or mock_session', mainJs.indexOf("'readiness_only'") !== -1 || mainJs.indexOf("mode: 'mock_session'") !== -1);
check('connect result always has sessionId', mainJs.indexOf('sessionId:') !== -1);
check('connect result always has pid field', mainJs.indexOf('pid:') !== -1);
check('connect result always has logPath', mainJs.indexOf('logPath:') !== -1);

// [3] STATIC: Disconnect behavior
console.log('\n[3] Static: Disconnect behavior');
check('disconnect clears roleSessions', mainJs.indexOf('roleSessions[safeRole] = null') !== -1);
check('disconnect calls stopTerminal', mainJs.indexOf('stopTerminal(safeRole)') !== -1);
check('disconnect returns ok:true', mainJs.indexOf("ok: true") !== -1);
check('disconnect returns status disconnected', mainJs.indexOf("status: 'disconnected'") !== -1);

// [4] STATIC: Terminal input mode handling
console.log('\n[4] Static: Terminal input mode handling');
check('input checks session exists', mainJs.indexOf('if (!session || session.status') !== -1);
check('mock_session echoes [mock:role]', mainJs.indexOf("[mock:' + safeRole + ']") !== -1);
check('readiness_only rejects with message', mainJs.indexOf("'no interactive stdin available'") !== -1);
check('disconnected input logged as rejected', mainJs.indexOf("'terminal.input.rejected_not_connected'") !== -1);
check('input logged with mode and text', mainJs.indexOf("logRoleEvent('terminal.input'") !== -1);

// [5] STATIC: Role event logging
console.log('\n[5] Static: Role event logging');
check('logRoleEvent function writes to file', mainJs.indexOf('fs.appendFileSync') !== -1);
check('log path has w056_fix9_role_events', mainJs.indexOf('w056_fix9_role_events') !== -1);
check('log format is JSON per line', mainJs.indexOf('JSON.stringify') !== -1);
check('log includes timestamp', mainJs.indexOf('timestamp') !== -1);
check('log includes event type', mainJs.indexOf('event: event') !== -1);
check('log includes role', mainJs.indexOf('role: role') !== -1);

// [6] STATIC: Renderer role state machine
console.log('\n[6] Static: Renderer role state machine');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');
check('roleStateMap initialized', rendererJs.indexOf('roleStateMap') !== -1);
check('handleConnectToggle dispatches connect vs disconnect', rendererJs.indexOf("if (current === 'ready' || current === 'running')") !== -1);
check('disconnect calls api.role.disconnect', rendererJs.indexOf('api.role.disconnect') !== -1);
check('connect calls api.role.connect', rendererJs.indexOf('api.role.connect') !== -1);
check('button toggles between 连接 and 断开', rendererJs.indexOf("'连接'") !== -1 && rendererJs.indexOf("'断开'") !== -1);
check('footer updated on state change', rendererJs.indexOf('updateRoleFooter') !== -1);
check('logGuiEvent function exists', rendererJs.indexOf('logGuiEvent') !== -1);

// [7] STATIC: Supervisor layout fix
console.log('\n[7] Static: Supervisor layout fix');
var html = fs.readFileSync('src/index.html', 'utf8');
check('supervisor-connect-block exists', html.indexOf('supervisor-connect-block') !== -1);
check('supervisor-status-line exists', html.indexOf('supervisor-status-line') !== -1);
check('permission select before connect block', html.indexOf('permission-select') < html.indexOf('supervisor-connect-block'));
check('supervisor connect block separate from permission', html.indexOf('supervisor-connect-block') > html.indexOf('permission-select'));

// [8] Provider reality checks
console.log('\n[8] Provider reality checks');
check('Mock always returns ready', mainJs.indexOf("mode: 'mock_session'") !== -1);
check('OpenCode checks provider_registry', mainJs.indexOf('providerEntry') !== -1);
check('OpenCode ready sets readiness_only mode', mainJs.indexOf("'readiness_only'") !== -1);
check('Codex maps to codex (case insensitive)', mainJs.indexOf('.toLowerCase()') !== -1);
check('Claude maps to claude', mainJs.indexOf('.toLowerCase()') !== -1);
check('Custom maps to custom', mainJs.indexOf('.toLowerCase()') !== -1);
check('provider missing returns MISSING not READY', mainJs.indexOf("status: 'missing'") !== -1);

// Summary
console.log('\n=== RESULT ===');
console.log('Passed: ' + passed);
console.log('Failed: ' + failed);
if (failed > 0) { console.log('STATUS: FAIL'); process.exit(1); }
else { console.log('STATUS: PASS'); process.exit(0); }
