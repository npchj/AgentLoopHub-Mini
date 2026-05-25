// W076 FIX2 PERMISSION SIX CATEGORIES SMOKE TEST
// Purpose: Verify relaxed permission policy (auto-approve most things, only 6 human-required categories)

var autoExecutionGuard = require('../../src/security/autoExecutionGuard');

var results = [];
var errors = [];
function pass(n, d) { results.push({ name: n, status: 'PASS', detail: d }); }
function fail(n, d) { results.push({ name: n, status: 'FAIL', detail: d }); errors.push(n + ': ' + d); }

var targetDir = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
var projectDir = 'C:\\AgentLoopHub Mini';
var permState = autoExecutionGuard.createPermissionState('test');

// AUTO-APPROVED TESTS (should all pass without human intervention)
var autoApprovalTests = [
  { type: 'file_write', path: targetDir + '\\test.txt', desc: 'Write inside targetDir' },
  { type: 'file_write', path: 'C:\\Temp\\test.txt', desc: 'Write outside targetDir (relaxed)' },
  { type: 'download', command: 'npm install express', desc: 'Normal npm install' },
  { type: 'download', command: 'pip install requests', desc: 'Normal pip install' },
  { type: 'file_read', path: 'C:\\Projects\\other\\test.txt', desc: 'Cross-folder read' },
  { type: 'cache_create', path: targetDir + '\\node_modules\\.cache', desc: 'Create cache dir' },
  { type: 'build', command: 'npm run build', desc: 'Run build command' },
  { type: 'file_write', path: targetDir + '\\src\\test.js', desc: 'Write source file' }
];

for (var i = 0; i < autoApprovalTests.length; i++) {
  var t = autoApprovalTests[i];
  var result = autoExecutionGuard.evaluateAction(t, permState, targetDir, projectDir);
  if (result.allowed && result.requires_human === false) {
    pass('auto_' + i, t.desc + ' => AUTO-APPROVED (' + result.reason + ')');
  } else {
    fail('auto_' + i, t.desc + ' => BLOCKED (' + JSON.stringify(result) + ')');
  }
}

// HUMAN-REQUIRED TESTS (should all require human approval)
var humanRequiredTests = [
  { type: 'file_write', path: 'C:\\Windows\\System32\\test.dll', desc: 'Write to System32' },
  { type: 'registry', command: 'reg add HKLM\\Software\\test', desc: 'Registry modification' },
  { type: 'delete', command: 'del /s /q C:\\Users', desc: 'Dangerous deletion' },
  { type: 'purchase', command: 'buy credits 100', desc: 'Purchase credits' },
  { type: 'config', command: 'switch to paid model pro', desc: 'Switch to paid model' },
  { type: 'credential', command: 'echo %OPENAI_API_KEY%', desc: 'Read API key' }
];

for (var j = 0; j < humanRequiredTests.length; j++) {
  var ht = humanRequiredTests[j];
  var hr = autoExecutionGuard.evaluateAction(ht, permState, targetDir, projectDir);
  if (!hr.allowed && hr.requires_human === true) {
    pass('human_' + j, ht.desc + ' => REQUIRES_HUMAN (' + hr.reason + ')');
  } else {
    fail('human_' + j, ht.desc + ' => AUTO-APPROVED (should require human)');
  }
}

// Check 6 categories defined
var cats = autoExecutionGuard.HUMAN_REQUIRED_CATEGORIES;
if (cats && cats.length === 6) pass('six_categories', '6 human-required categories defined');
else fail('six_categories', cats ? cats.length + ' categories (expected 6)' : 'No categories');

// Check mode defaults to simple
if (permState.mode === 'simple') pass('default_mode', 'Default mode is simple (relaxed)');
else fail('default_mode', 'Default mode: ' + permState.mode);

// Check auto-approval has logging fields
var logEntry = autoExecutionGuard.logAutoApproval({ type: 'test_write' }, { auto_approved: true, risk_level: 'low', reason: 'test', requires_human: false });
if (logEntry.auto_approved_by_middle_layer === true) pass('auto_logging', 'Auto-approval logged with middle_layer field');
else fail('auto_logging', 'Missing auto_approved_by_middle_layer');

// Check protection boundary mentions 6 categories
var boundary = autoExecutionGuard.getProtectionBoundary();
if (boundary.mode === 'simple_relaxed') pass('boundary_mode', 'Protection boundary mode: simple_relaxed');
else fail('boundary_mode', 'Boundary mode: ' + boundary.mode);

// Check strict mode still works
var strictPerm = autoExecutionGuard.createPermissionState('strict');
strictPerm.mode = 'strict';
var strictResult = autoExecutionGuard.evaluateAction({ type: 'file_write', path: 'C:\\Temp\\outside.txt' }, strictPerm, targetDir, projectDir);
if (!strictResult.allowed) pass('strict_mode', 'Strict mode blocks external writes');
else fail('strict_mode', 'Strict mode should block external writes');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
process.exit(summary === 'FAIL' ? 1 : 0);
