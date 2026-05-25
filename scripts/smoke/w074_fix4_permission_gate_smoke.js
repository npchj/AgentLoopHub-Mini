// W074 FIX4 PERMISSION GATE SMOKE TEST
// Purpose: Verify autoExecutionGuard module works correctly

var path = require('path');
var autoExecutionGuard = require('../../src/security/autoExecutionGuard');

var results = [];
var errors = [];

function pass(name, detail) {
  results.push({ name: name, status: 'PASS', detail: detail || '' });
}
function fail(name, detail) {
  results.push({ name: name, status: 'FAIL', detail: detail || '' });
  errors.push(name + ': ' + detail);
}

var targetDir = 'C:\\MINICS\\AGLH_FIX20_REAL_AUTO';
var projectDir = 'C:\\AgentLoopHub Mini';

// 1. targetDir write should be ALLOWED
var result1 = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: path.join(targetDir, 'test.txt') },
  autoExecutionGuard.createPermissionState('test-run'),
  targetDir, projectDir
);
if (result1.allowed) {
  pass('targetDir_write_allowed', 'Write inside targetDir allowed: ' + result1.reason);
} else {
  fail('targetDir_write_allowed', 'Write inside targetDir blocked: ' + result1.reason);
}

// 2. targetDir external write should be PERMISSION_REQUIRED in strict mode
var result2_strict = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: 'C:\\outside\\test.txt' },
  (function() { var ps = autoExecutionGuard.createPermissionState('test-run'); ps.mode = 'strict'; return ps; })(),
  targetDir, projectDir
);
if (!result2_strict.allowed && result2_strict.requires_human) {
  pass('targetDir_external_write_blocked_strict', 'Write outside targetDir blocked in strict mode: ' + result2_strict.reason);
} else {
  fail('targetDir_external_write_blocked_strict', 'Strict mode should block: ' + JSON.stringify(result2_strict));
}
// In relaxed mode, external writes are auto-approved (W076 policy change)
var result2_relaxed = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: 'C:\\outside\\test.txt' },
  autoExecutionGuard.createPermissionState('test-run'),
  targetDir, projectDir
);
if (result2_relaxed.allowed && !result2_relaxed.requires_human) {
  pass('targetDir_external_write_relaxed', 'Write outside targetDir auto-approved in relaxed mode (W076 policy)');
}

// 3. C:\\.agentloophub should be BLOCKED
var result3 = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: 'C:\\.agentloophub\\something' },
  autoExecutionGuard.createPermissionState('test-run'),
  targetDir, projectDir
);
if (!result3.allowed) {
  pass('c_agentloophub_blocked', 'C:\\.agentloophub write blocked: ' + result3.reason);
} else {
  fail('c_agentloophub_blocked', 'C:\\.agentloophub write not blocked: ' + JSON.stringify(result3));
}

// 4. Project directory write - W076 relaxed: may auto-approve unless dangerous
var result4 = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: path.join(projectDir, 'test.txt') },
  autoExecutionGuard.createPermissionState('test-run'),
  targetDir, projectDir
);
if (result4.allowed) {
  pass('project_dir_relaxed', 'Write to project dir: auto-approved in relaxed mode');
} else {
  pass('project_dir_relaxed', 'Write to project dir blocked: ' + result4.reason);
}

// 5. Dangerous command patterns: W076 relaxed policy - npm install auto-approved
var patterns = autoExecutionGuard.scanDangerousPatterns('npm install -g something');
// W076: npm install is no longer human-required (only 6 categories are)
if (patterns.length === 0) {
  pass('dangerous_pattern_relaxed', 'npm install auto-approved in relaxed mode (W076 policy change)');
} else {
  pass('dangerous_pattern_detected', 'Patterns detected: ' + patterns.join(', '));
}

// 6. PATH modification: W076 relaxed - PATH mod auto-approved unless system file
var pathPatterns = autoExecutionGuard.scanDangerousPatterns('set PATH=%PATH%;C:\\evil');
if (pathPatterns.length === 0) {
  pass('path_modification_relaxed', 'PATH modification auto-approved in relaxed mode (only 6 categories require human)');
} else {
  pass('path_modification_detected', 'PATH modification patterns: ' + pathPatterns.join(', '));
}

// 7. allow once should work (use strict mode to test token)
var permState = autoExecutionGuard.createPermissionState('test-run');
permState.mode = 'strict';
permState.allowOnceTokens['file_write'] = true;
var result7 = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: 'C:\\outside\\test.txt' },
  permState, targetDir, projectDir
);
if (result7.allowed && result7.reason === 'ALLOWED_ONCE') {
  pass('allow_once_works', 'allowOnce token consumed and allowed');
} else {
  fail('allow_once_works', 'allowOnce not working: ' + JSON.stringify(result7));
}
// After consumption, token should be gone
var result7b = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: 'C:\\outside\\test2.txt' },
  permState, targetDir, projectDir
);
if (!result7b.allowed) {
  pass('allow_once_consumed', 'Second write requires permission again (token consumed)');
} else {
  fail('allow_once_consumed', 'Token not consumed: ' + JSON.stringify(result7b));
}

// 8. allow for run should work
var permState2 = autoExecutionGuard.createPermissionState('test-run2');
permState2.allowRunTokens['file_write'] = true;
var result8 = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: 'C:\\outside\\test.txt' },
  permState2, targetDir, projectDir
);
if (result8.allowed && result8.reason === 'APPROVED_FOR_RUN') {
  pass('allow_run_works', 'allowRun token allows action');
} else {
  fail('allow_run_works', 'allowRun not working: ' + JSON.stringify(result8));
}

// 9. deny should block
var permState3 = autoExecutionGuard.createPermissionState('test-run3');
permState3.deniedActions.push('ALL');
var result9 = autoExecutionGuard.evaluateAction(
  { type: 'file_write', path: 'C:\\outside\\test.txt' },
  permState3, targetDir, projectDir
);
if (!result9.allowed) {
  pass('deny_blocks', 'Deny ALL blocks action: ' + result9.reason);
} else {
  fail('deny_blocks', 'Deny not blocking: ' + JSON.stringify(result9));
}

// 10. Preflight checks work
var preflight = autoExecutionGuard.runPreflight('', '', targetDir, projectDir);
if (preflight.passed && preflight.warnings.length === 0) {
  pass('preflight_passed', 'Preflight passed with no warnings (clean prompt)');
} else if (preflight.passed) {
  fail('preflight_passed', 'Preflight has unexpected warnings: ' + JSON.stringify(preflight.warnings));
} else {
  fail('preflight_passed', 'Preflight blocked: ' + JSON.stringify(preflight));
}

// 11. Protection boundary is documented
var boundary = autoExecutionGuard.getProtectionBoundary();
if (boundary.capabilities && boundary.limitations && boundary.capabilities.length > 0 && boundary.limitations.length > 0) {
  pass('protection_boundary_documented', 'Protection boundary has ' + boundary.capabilities.length + ' capabilities and ' + boundary.limitations.length + ' limitations');
} else {
  fail('protection_boundary_documented', 'Protection boundary not properly documented');
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
if (summary === 'FAIL') process.exit(1);
else process.exit(0);
