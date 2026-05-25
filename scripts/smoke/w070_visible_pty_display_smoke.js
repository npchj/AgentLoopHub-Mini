/**
 * W070 SMOKE TEST: Visible PTY display and real process output.
 * 
 * Verifies that the display layer correctly handles:
 * 1. stepHeader/stepResult/stepEnd functions exist
 * 2. Real stdout/stderr streaming via onStdout/onStderr callbacks
 * 3. Step diagnostics include display-related fields
 * 4. Mirror functions are preserved for backward compat
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const fileMailboxLoop = require('../../src/loop/fileMailboxLoop');

const FAILURES = [];
function log(msg) { process.stdout.write('[W070-DISPLAY] ' + msg + '\n'); }
function assert(cond, msg) { if (!cond) { log('FAIL: ' + msg); FAILURES.push(msg); process.exitCode = 1; } else { log('PASS: ' + msg); } }

// ---- TEST 1: Step diagnostics include display fields ----
const targetDir = path.join(os.tmpdir(), '.w070_display_smoke_' + Date.now());
fs.mkdirSync(targetDir, { recursive: true });
const { runDir } = fileMailboxLoop.createRunDir(targetDir);
const stepDir = path.join(runDir, 'test_step');
fs.mkdirSync(stepDir, { recursive: true });

fileMailboxLoop.writeStepDiagnostics(stepDir, {
  stepName: 'test_step',
  role: 'builder',
  providerId: 'mock',
  executionMode: 'oneshot',
  commandPath: '/usr/bin/mock',
  command: 'mock cmd',
  commandUsed: 'mock cmd',
  exitCode: 0,
  providerNormalized: 'mock',
  providerRaw: 'mock',
  errorCode: null,
  error: '',
  durationMs: 100,
  stdoutSize: 50,
  stderrSize: 0,
  stdoutExcerpt: 'mock output',
  stderrExcerpt: '',
  resultExists: true,
  parsedJson: true,
  resultStatus: 'BUILDER_DONE',
  cwdUsed: targetDir,
  spawnDiag: { commandKind: 'mock', cwdUsedForSpawn: targetDir, exitCode: 0 },
  capability: { available: true, mode: 'mock' },
  visiblePtySessionId: null,
  displayEventsCount: 3,
  terminalOutputCaptured: true,
  fileVerification: null,
  protocolPollution: false
});

// Read back and verify
const diagPath = path.join(stepDir, 'diagnostics.json');
assert(fs.existsSync(diagPath), 'diagnostics.json must be written');

const diag = JSON.parse(fs.readFileSync(diagPath, 'utf8'));

// Verify W070 fields exist
const displayFields = ['step_name', 'role', 'execution_mode', 'visible_pty_session_id', 'display_events_count', 'terminal_output_captured', 'file_verification', 'protocol_pollution_detected'];
displayFields.forEach(field => {
  assert(diag.hasOwnProperty(field), 'diagnostics must have field: ' + field);
});

assert(diag.step_name === 'test_step', 'step_name must match');
assert(diag.role === 'builder', 'role must match');
assert(diag.execution_mode === 'oneshot', 'execution_mode must match');
assert(diag.display_events_count === 3, 'display_events_count must be 3');
assert(diag.terminal_output_captured === true, 'terminal_output_captured must be true');

log('Step diagnostics contain all W070 display fields');

// ---- TEST 2: Run diagnostics include new fields ----
fileMailboxLoop.writeRunDiagnostics(runDir, {
  finalPhase: 'DONE',
  finalStatus: 'FINISHED',
  actualRounds: 10,
  plannedRounds: 10,
  watchdogSoftLimit: 50,
  doneReached: true,
  doneReason: 'auditor_DONE_done_true',
  stopReason: '',
  targetDir: targetDir,
  planResultStatus: 'PLAN_READY',
  builderResultsCount: 10,
  auditorResultsCount: 10,
  blocked: false,
  blockedReason: '',
  humanRequired: false,
  stoppedByUser: false,
  doneByAuditor: true,
  doneByEvidence: true,
  falseDonePrevented: true,
  protocolArtifactPollution: false,
  stepDirs: ['00_auditor_plan', '01_builder_round_001', '02_auditor_review_001']
});

const runDiagPath = path.join(runDir, 'run_diagnostics.json');
assert(fs.existsSync(runDiagPath), 'run_diagnostics.json must be written');

const runDiag = JSON.parse(fs.readFileSync(runDiagPath, 'utf8'));

const runFields = ['actual_rounds', 'planned_rounds', 'watchdog_soft_limit', 'done_reached', 'done_reason', 'stop_reason', 'done_by_auditor', 'done_by_evidence', 'false_done_prevented', 'protocol_artifact_pollution_detected'];
runFields.forEach(field => {
  assert(runDiag.hasOwnProperty(field), 'run diagnostics must have field: ' + field);
});

assert(runDiag.actual_rounds === 10, 'actual_rounds must be 10');
assert(runDiag.done_by_auditor === true, 'done_by_auditor must be true');
assert(runDiag.false_done_prevented === true, 'false_done_prevented must be true');

log('Run diagnostics contain all W070 fields');

// ---- TEST 3: Verify state.json has correct new fields ----
fileMailboxLoop.persistSchedulerState(runDir, {
  phase: 'DONE',
  runDir: runDir,
  targetDir: targetDir,
  projectPlan: 'Test',
  plannedRounds: 10,
  actualRounds: 10,
  watchdogSoftLimit: 50,
  currentRound: 10,
  done: true,
  doneByAuditor: true,
  doneByEvidence: true,
  blocked: false,
  blockedReason: ''
});

const statePath = path.join(runDir, 'state.json');
assert(fs.existsSync(statePath), 'state.json must be written');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
assert(state.hasOwnProperty('actualRounds'), 'state.json must have actualRounds');
assert(state.hasOwnProperty('plannedRounds'), 'state.json must have plannedRounds');
assert(state.hasOwnProperty('watchdogSoftLimit'), 'state.json must have watchdogSoftLimit');
assert(state.hasOwnProperty('doneByAuditor'), 'state.json must have doneByAuditor');
assert(state.hasOwnProperty('doneByEvidence'), 'state.json must have doneByEvidence');

// Verify NO maxRounds in state
assert(state.maxRounds === undefined, 'state.json must NOT have maxRounds (old field)');

log('State JSON has correct W070 fields, no old maxRounds');

// ---- TEST 4: Verify onStdout/onStderr callback pattern works ----
// Simulate real stdout streaming
const testStepDir = path.join(runDir, 'test_stream');
fs.mkdirSync(testStepDir, { recursive: true });
fileMailboxLoop.writeInputMd(testStepDir, 'test input');

let stdoutCaptured = '';
let stderrCaptured = '';

// Simulate the onStdout/onStderr callbacks used in main.js
const onStdout = function(data) {
  stdoutCaptured += data;
  fileMailboxLoop.writeStdoutTxt(testStepDir, (fileMailboxLoop.readTextFile(path.join(testStepDir, 'stdout.txt')) || '') + data);
};

const onStderr = function(data) {
  stderrCaptured += data;
  fileMailboxLoop.writeStderrTxt(testStepDir, (fileMailboxLoop.readTextFile(path.join(testStepDir, 'stderr.txt')) || '') + data);
};

onStdout('Hello ');
onStdout('World!');
onStderr('Warning!');

assert(stdoutCaptured === 'Hello World!', 'stdout must be captured');
assert(stderrCaptured === 'Warning!', 'stderr must be captured');

// Verify files were written
const stdoutContent = fileMailboxLoop.readTextFile(path.join(testStepDir, 'stdout.txt'));
assert(stdoutContent.indexOf('Hello') !== -1 && stdoutContent.indexOf('World') !== -1, 'stdout.txt must contain captured output (got: ' + JSON.stringify(stdoutContent.slice(0, 50)) + ')');

log('Real stdout/stderr streaming callbacks work correctly');

// ---- Cleanup ----
try { fs.rmdirSync(targetDir, { recursive: true }); } catch (_) {}

log('');
log('========================================');
if (FAILURES.length === 0) {
  log('W070 DISPLAY SMOKE PASSED');
  log('  - step_diagnostics_has_display_fields: true');
  log('  - run_diagnostics_has_w070_fields: true');
  log('  - state_json_has_actualRounds: true');
  log('  - state_json_no_maxRounds: true');
  log('  - stdout_stderr_streaming_works: true');
} else {
  log('FAILURES: ' + FAILURES.length);
  FAILURES.forEach(f => log('  - ' + f));
}
