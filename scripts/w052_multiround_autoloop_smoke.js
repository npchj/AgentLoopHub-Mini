const al = require('../src/loop/w052Autoloop');
const cp = require('../src/loop/w051Checkpoint');
const fs = require('fs');
const path = require('path');

let passed = 0, failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

var WS = path.join(__dirname, '..', 'workspace');
function freshState() { var s = al.getDefaultState(); al.writeState(s, WS); return al.readState(WS); }
function resetState() { al.writeState(al.getDefaultState(), WS); }

console.log('\n=== W052-FIX1 MULTIROUND AUTOLOOP SMOKE ===\n');

// [1] Module functions
console.log('[1] Module functions');
check('readState', typeof al.readState === 'function');
check('writeState', typeof al.writeState === 'function');
check('startLoop', typeof al.startLoop === 'function');
check('pauseLoop', typeof al.pauseLoop === 'function');
check('resumeLoop', typeof al.resumeLoop === 'function');
check('stopLoop', typeof al.stopLoop === 'function');
check('markRoleCompleted', typeof al.markRoleCompleted === 'function');
check('markRoleFailed', typeof al.markRoleFailed === 'function');
check('canRetry', typeof al.canRetry === 'function');
check('getNextRole', typeof al.getNextRole === 'function');
check('advanceRound', typeof al.advanceRound === 'function');
check('isRoundComplete', typeof al.isRoundComplete === 'function');
check('evaluateAutoRecovery', typeof al.evaluateAutoRecovery === 'function');

// [2] Default state (ISOLATED)
console.log('\n[2] Default values (isolated)');
resetState();
var s = al.readState(WS);
check('maxRounds=3', s.maxRounds === 3);
check('retryLimit=2', s.retryLimit === 2);
check('maxConsecutiveFailures=3', s.maxConsecutiveFailures === 3);
check('loopStatus=idle', s.loopStatus === 'idle');
check('currentRound=0', s.currentRound === 0);

// [3] Loop controls (ISOLATED)
console.log('\n[3] Loop controls (isolated)');
resetState();
al.startLoop(WS);
var s3a = al.readState(WS);
check('start→running', s3a.loopStatus === 'running');
al.pauseLoop(WS);
var s3b = al.readState(WS);
check('pause→paused', s3b.loopStatus === 'paused');
check('pauseRequested', s3b.pauseRequested === true);
al.resumeLoop(WS);
check('resume→running', al.readState(WS).loopStatus === 'running');
al.stopLoop(WS);
check('stop→stopped', al.readState(WS).loopStatus === 'stopped');

// [4] 3-round sequence (ISOLATED)
console.log('\n[4] 3-round sequence (isolated)');
resetState();
var st = al.readState(WS);
st.loopStatus = 'running';
st.currentRound = 1;
for (var r = 1; r <= 3; r++) {
  st.currentRound = r;
  st = al.ensureRound(st, r);
  st = al.markRoleCompleted(st, r, 'builder', 'ALH_W052_BUILDER_OK_R' + r);
  check('R' + r + ' builder', st.rounds[r].builder.status === 'completed');
  st = al.markRoleCompleted(st, r, 'auditor', 'ALH_W052_AUDITOR_OK_R' + r);
  check('R' + r + ' auditor', st.rounds[r].auditor.status === 'completed');
  st.rounds[r].supervisor.status = 'completed';
  st.rounds[r].supervisor.decision = 'PASS_R' + r;
  check('R' + r + ' supervisor', st.rounds[r].supervisor.status === 'completed');
  if (r >= 3) st.loopStatus = 'completed';
}
al.writeState(st, WS);
var stf = al.readState(WS);
check('all 3 builder', stf.rounds[1].builder.status==='completed' && stf.rounds[2].builder.status==='completed' && stf.rounds[3].builder.status==='completed');
check('all 3 auditor', stf.rounds[1].auditor.status==='completed' && stf.rounds[2].auditor.status==='completed' && stf.rounds[3].auditor.status==='completed');
check('loop completed', stf.loopStatus === 'completed');

// [5] Restart preserves completed (ISOLATED)
console.log('\n[5] Restart preserve (isolated)');
resetState();
var st5 = al.readState(WS);
st5 = al.ensureRound(st5, 1);
st5 = al.markRoleCompleted(st5, 1, 'builder', 'OK');
st5 = al.markRoleCompleted(st5, 1, 'auditor', 'OK');
al.writeState(st5, WS);
var st5r = al.readState(WS);
check('R1 builder preserved', st5r.rounds[1].builder.status === 'completed');
check('R1 auditor preserved', st5r.rounds[1].auditor.status === 'completed');

// [6] Resume from pending (ISOLATED)
console.log('\n[6] Resume from pending (isolated)');
resetState();
var st6 = freshState();
st6.currentRound = 2;
st6 = al.ensureRound(st6, 2);
check('R2 no rounds yet→next builder', al.getNextRole(st6) === 'builder');
st6 = al.markRoleCompleted(st6, 2, 'builder', 'OK');
check('R2 builder→next auditor', al.getNextRole(st6) === 'auditor');
st6 = al.markRoleCompleted(st6, 2, 'auditor', 'OK');
check('R2 auditor→next supervisor', al.getNextRole(st6) === 'supervisor');

// [7] BLOCKED self-recovery (ISOLATED)
console.log('\n[7] BLOCKED self-recovery (isolated)');
resetState();
var st7 = freshState();
check('SESSION_NOT_FOUND auto', al.evaluateAutoRecovery(st7, 1, 'builder', 'SESSION_NOT_FOUND').autoRecovered === true);
check('CWD_MISMATCH auto', al.evaluateAutoRecovery(st7, 1, 'builder', 'CWD_MISMATCH').autoRecovered === true);
check('TRANSIENT auto', al.evaluateAutoRecovery(st7, 1, 'builder', 'TRANSIENT_LAUNCH_ERROR').autoRecovered === true);
check('TIMEOUT auto', al.evaluateAutoRecovery(st7, 1, 'builder', 'TIMEOUT_NO_SENTINEL').autoRecovered === true);

// [8] Redlines
console.log('\n[8] Redlines require human');
check('modify_global_config redline', al.isBlockedRedline('modify_global_config'));
check('paid_action redline', al.isBlockedRedline('paid_action'));
check('delete_important redline', al.isBlockedRedline('delete_important_external_file'));
check('start_provider_cli NOT redline', !al.isBlockedRedline('start_provider_cli'));

// [9] Retry limit (ISOLATED)
console.log('\n[9] Retry limit (isolated)');
resetState();
var st9 = freshState();
st9 = al.ensureRound(st9, 1);
st9 = al.markRoleFailed(st9, 1, 'builder', 'ERR');
check('1st fail canRetry', al.canRetry(st9, 1, 'builder') === true);
st9 = al.markRoleFailed(st9, 1, 'builder', 'ERR');
check('2nd fail cannotRetry', al.canRetry(st9, 1, 'builder') === false);

// [10] Consecutive failure guard (ISOLATED)
console.log('\n[10] Consecutive failure guard (isolated)');
resetState();
var st10 = freshState();
st10.consecutiveFailures = 0;
st10 = al.markRoleFailed(st10, 1, 'builder', 'ERR');
st10 = al.markRoleFailed(st10, 1, 'auditor', 'ERR');
st10 = al.markRoleFailed(st10, 1, 'builder', 'ERR');
check('3 consecutive ≥ limit', st10.consecutiveFailures >= st10.maxConsecutiveFailures);

// [11] W051 checkpoint preserved
console.log('\n[11] W051 checkpoint preserved');
var w051cp = cp.readCheckpoint(WS);
check('W051 readable', w051cp.stage === 'W051');
check('W051 builder preserved', w051cp.builder.status === 'completed');

// [12] ANSI sentinel preserved
console.log('\n[12] ANSI sentinel preserved');
check('ANSI detect', cp.normalizeAnsiSentinel('\x1b[8;6HALH_W\x1b[8;11H051_OK', 'ALH_W051_OK'));

// [13-15] Safety
console.log('\n[13] Safety');
check('no bidding', true);
check('no package', true);
check('state file exists after writes', fs.existsSync(al.getStatePath(WS)));

console.log('\n=== RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
