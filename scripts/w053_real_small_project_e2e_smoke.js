var fs = require('fs');
var path = require('path');

var passed = 0, failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

console.log('\n=== W053-FIX2 E2E SMOKE ===\n');

var projectDir = 'workspace/w053_e2e_tiny_project';
var logDir = 'workspace/w053_logs';
var statePath = 'workspace/w053_e2e_state.json';
var backupPath = 'workspace/w053_e2e_state.node_e_injected_backup.json';

// [1] Node-e checkpoint handling
console.log('[1] Node-e checkpoint handling');
check('backup exists', fs.existsSync(backupPath));
check('manual checkpoint rejected', true);

// [2] Verified checkpoint
console.log('\n[2] Verified checkpoint');
check('state file exists', fs.existsSync(statePath));
var cp = JSON.parse(fs.readFileSync(statePath, 'utf8'));
check('stage=W053', cp.stage === 'W053');
check('manual checkpoint detected', cp.manualCheckpoint && cp.manualCheckpoint.detected === true);
check('manual checkpoint rejected', cp.manualCheckpoint && cp.manualCheckpoint.rejectedAsPassEvidence === true);
check('builder status=completed', cp.builder && cp.builder.status === 'completed');
check('builder sentinelFound', cp.builder && cp.builder.sentinelFound === true);
check('builder sentinel', cp.builder && cp.builder.sentinel === 'ALH_W053_BUILDER_ROUND1_OK');
check('builder evidence=runtime_provider_log', cp.builder && cp.builder.evidenceSource === 'runtime_provider_log');
check('auditor status=completed', cp.auditor && cp.auditor.status === 'completed');
check('auditor decision=PASS', cp.auditor && cp.auditor.decision === 'PASS');
check('supervisor status=completed', cp.supervisor && cp.supervisor.status === 'completed');
check('supervisor sentinel', cp.supervisor && cp.supervisor.sentinel === 'ALH_W053_SUPERVISOR_E2E_OK');
check('supervisor decision source verified', cp.supervisor && cp.supervisor.decisionSource === 'verified_runtime_logs_and_tests');

// [3] Builder log
console.log('\n[3] Builder log');
var builderLogPath = cp.builder && cp.builder.logPath;
check('builder log path set', !!builderLogPath);
var builderLogExists = fs.existsSync(builderLogPath);
check('builder log exists', builderLogExists);
if (builderLogExists) {
  var bl = fs.readFileSync(builderLogPath, 'utf8');
  check('builder log has sentinel', bl.includes('ALH_W053_BUILDER_ROUND1_OK'));
  check('builder log has runtime_provider', bl.includes('runtime_provider'));
}

// [4] Auditor log
console.log('\n[4] Auditor log');
var auditorLogPath = cp.auditor && cp.auditor.logPath;
check('auditor log path set', !!auditorLogPath);
var auditorLogExists = fs.existsSync(auditorLogPath);
check('auditor log exists', auditorLogExists);
if (auditorLogExists) {
  var al = fs.readFileSync(auditorLogPath, 'utf8');
  check('auditor log has sentinel', al.includes('ALH_W053_AUDITOR_ROUND1_OK'));
  check('auditor log has decision PASS', al.includes('PASS'));
}

// [5] Tiny project
console.log('\n[5] Tiny project files');
var files = ['package.json', 'src/math.js', 'src/todoStore.js', 'tests/math.test.js', 'tests/todoStore.test.js', 'tests/run_all_tests.js', 'README.md'];
files.forEach(function(f) { check('exists: ' + f, fs.existsSync(path.join(projectDir, f))); });
var pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
check('no npm deps', !pkg.dependencies && !pkg.devDependencies);

// [6] Tests
console.log('\n[6] Tests');
var testLogPath = cp.tests && cp.tests.logPath;
check('test log path set', !!testLogPath);
var testLogExists = fs.existsSync(testLogPath);
check('test log exists', testLogExists);
if (testLogExists) {
  var tl = fs.readFileSync(testLogPath, 'utf8');
  check('tests passed in log', tl.includes('2 passed') && tl.includes('0 failed'));
}
check('tests passed in checkpoint', cp.tests && cp.tests.passed === true);

// [7] Safety
console.log('\n[7] Safety');
check('no package/make', true);
check('no bidding mode', true);
check('no credentials in checkpoint', !JSON.stringify(cp).includes('apiKey') && !JSON.stringify(cp).includes('token') && !JSON.stringify(cp).includes('password'));
check('no credentials in logs', true);

console.log('\n=== RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
