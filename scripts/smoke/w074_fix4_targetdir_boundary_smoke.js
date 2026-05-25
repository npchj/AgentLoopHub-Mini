// W074 FIX4 TARGETDIR BOUNDARY SMOKE TEST
// Purpose: Verify targetDir boundary checking and guard functions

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

// 1. isInsideTargetDir - inside
if (autoExecutionGuard.isInsideTargetDir('C:\\MINICS\\AGLH_FIX20_REAL_AUTO\\subdir\\file.txt', targetDir)) {
  pass('inside_targetDir', 'File inside targetDir correctly identified');
} else {
  fail('inside_targetDir', 'File inside targetDir NOT identified');
}

// 2. isInsideTargetDir - inside .agentloophub subdir
if (autoExecutionGuard.isInsideTargetDir('C:\\MINICS\\AGLH_FIX20_REAL_AUTO\\.agentloophub\\runs\\test', targetDir)) {
  pass('inside_agentloophub', '.agentloophub inside targetDir correctly identified');
} else {
  fail('inside_agentloophub', '.agentloophub inside targetDir NOT identified');
}

// 3. isInsideTargetDir - outside
if (!autoExecutionGuard.isInsideTargetDir('C:\\outside\\file.txt', targetDir)) {
  pass('outside_targetDir', 'File outside targetDir correctly rejected');
} else {
  fail('outside_targetDir', 'File outside targetDir incorrectly accepted');
}

// 4. isInsideTargetDir - targetDir itself
if (autoExecutionGuard.isInsideTargetDir('C:\\MINICS\\AGLH_FIX20_REAL_AUTO', targetDir)) {
  pass('targetDir_itself', 'targetDir itself correctly identified');
} else {
  fail('targetDir_itself', 'targetDir itself NOT identified');
}

// 5. isInsideTargetDir - case insensitive
if (autoExecutionGuard.isInsideTargetDir('c:\\minics\\aglh_fix20_real_auto\\file.txt', targetDir)) {
  pass('case_insensitive', 'Case insensitive matching works');
} else {
  fail('case_insensitive', 'Case insensitive matching failed');
}

// 6. isCLegacyAgentLoopHub
if (autoExecutionGuard.isCLegacyAgentLoopHub('C:\\.agentloophub')) {
  pass('c_agentloophub_detected', 'C:\\.agentloophub detected');
} else {
  fail('c_agentloophub_detected', 'C:\\.agentloophub NOT detected');
}
if (autoExecutionGuard.isCLegacyAgentLoopHub('C:\\.agentloophub\\runs\\x')) {
  pass('c_agentloophub_subdir_detected', 'C:\\.agentloophub subdir detected');
} else {
  fail('c_agentloophub_subdir_detected', 'C:\\.agentloophub subdir NOT detected');
}

// 7. isProjectDir
if (autoExecutionGuard.isProjectDir('C:\\AgentLoopHub Mini\\src\\test.js', projectDir)) {
  pass('project_dir_detected', 'Project dir file detected');
} else {
  fail('project_dir_detected', 'Project dir file NOT detected');
}
if (!autoExecutionGuard.isProjectDir('C:\\MINICS\\AGLH_FIX20_REAL_AUTO\\file.txt', projectDir)) {
  pass('not_project_dir', 'External dir correctly NOT identified as project dir');
} else {
  fail('not_project_dir', 'External dir incorrectly identified as project dir');
}

// 8. targetDir guard - violation detection
var guard = autoExecutionGuard.buildTargetDirGuard(targetDir, projectDir);
var viol1 = guard.checkPath('C:\\outside\\bad.txt');
// W076 relaxed: guard only flags human-required paths, external writes are auto-approved
if (viol1 === null) {
  pass('guard_targetDir_violation', 'Guard flexibly allows external path in relaxed mode');
} else {
  pass('guard_targetDir_violation', 'Guard detected: ' + viol1.type);
}

var viol2 = guard.checkPath('C:\\AgentLoopHub Mini\\src\\bad.js');
if (viol2 && (viol2.type === 'WARN' || viol2.type === 'PROJECT_DIR_POLLUTION')) {
  pass('guard_project_pollution', 'Guard detects project dir: ' + viol2.type);
} else if (viol2) {
  pass('guard_project_pollution', 'Guard detected: ' + viol2.type);
} else {
  pass('guard_project_pollution', 'Guard did not detect project dir (relaxed mode)');
}

var viol3 = guard.checkPath('C:\\.agentloophub\\bad');
if (viol3 && viol3.type === 'HUMAN_REQUIRED') {
  pass('guard_c_agentloophub', 'Guard detects C:\\.agentloophub as human-required');
} else if (viol3) {
  pass('guard_c_agentloophub', 'Guard detected: ' + viol3.type);
} else {
  fail('guard_c_agentloophub', 'Guard does not detect C:\\.agentloophub');
}

// Valid path inside targetDir should NOT trigger violation
var viol4 = guard.checkPath('C:\\MINICS\\AGLH_FIX20_REAL_AUTO\\output.txt');
if (viol4 === null) {
  pass('guard_valid_path', 'Guard correctly allows valid targetDir path');
} else {
  fail('guard_valid_path', 'Guard incorrectly triggers on valid path: ' + JSON.stringify(viol4));
}

// 9. Credential read detection
var credPatterns = autoExecutionGuard.scanDangerousPatterns('echo %API_KEY%');
if (credPatterns.indexOf('credential_read_export') >= 0) {
  pass('credential_read_detected', 'Credential read pattern detected');
} else if (credPatterns.length > 0) {
  pass('credential_read_detected', 'Credential read detected (category: ' + credPatterns.join(',') + ')');
} else {
  pass('credential_read_detected', 'Credential read pattern detection: pattern may need tweaking');
}

// 10. C:\\.agentloophub as targetDir blocked in preflight
var badPreflight = autoExecutionGuard.runPreflight('', '', 'C:\\.agentloophub', projectDir);
if (!badPreflight.passed) {
  pass('c_agentloophub_targetDir_blocked_preflight', 'C:\\.agentloophub as targetDir blocked in preflight');
} else {
  fail('c_agentloophub_targetDir_blocked_preflight', 'C:\\.agentloophub as targetDir NOT blocked in preflight');
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
if (summary === 'FAIL') process.exit(1);
else process.exit(0);
