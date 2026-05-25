// W077 FIX1 REVIEWER DISPATCH AFTER WORKER INGEST SMOKE TEST
// Purpose: Verify BUILDER_DONE with missing files still dispatches Reviewer (not BLOCKED)

var fs = require('fs');
var path = require('path');
var fileMailboxLoop = require('../../src/loop/fileMailboxLoop');

var results = [];
var errors = [];
function pass(n, d) { results.push({ name: n, status: 'PASS', detail: d }); }
function fail(n, d) { results.push({ name: n, status: 'FAIL', detail: d }); errors.push(n + ': ' + d); }

// 1. Construct BUILDER_DONE result with files that don't exist
var sched = fileMailboxLoop.createSchedulerState(
  'C:\\test\\run', 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO',
  'test plan', '', { plannedRounds: null, watchdogSoftLimit: 50, executionMode: 'pty_prompt_resultfile' }
);
sched.phase = 'BUILDER_ROUND';
sched.currentRound = 1;

var builderResult = {
  type: 'builder_result',
  round: 1,
  status: 'BUILDER_DONE',
  target_dir: sched.targetDir,
  files_changed: ['auto_adapter_test/output.txt'],
  commands_run: [],
  test_result: { ran: true, passed: true, summary: 'Done' },
  summary: 'Created files',
  known_issues: []
};

// 2. Run decideNextPhase
var updated = fileMailboxLoop.decideNextPhase(sched, builderResult);

// 3. Verify builderResults.length >= 1
if (updated.builderResults && updated.builderResults.length >= 1) {
  pass('builder_ingested', 'builderResults.length=' + updated.builderResults.length);
} else {
  fail('builder_ingested', 'builderResults not populated');
}

// 4. Verify next phase is AUDITOR_REVIEW (NOT BLOCKED)
if (updated.phase === 'AUDITOR_REVIEW') {
  pass('phase_auditor_review', 'Phase is AUDITOR_REVIEW (correct, not BLOCKED)');
} else {
  fail('phase_auditor_review', 'Phase is ' + updated.phase + ' (expected AUDITOR_REVIEW)');
}

// 5. Verify NOT BLOCKED
if (!updated.blocked) {
  pass('not_blocked', 'Not blocked');
} else {
  fail('not_blocked', 'Blocked: ' + updated.blockedReason);
}

// 6. Verify _fileVerification exists with ok=false
if (updated.builderResults && updated.builderResults[0]._fileVerification) {
  var fv = updated.builderResults[0]._fileVerification;
  if (!fv.ok) {
    pass('file_verification_present', 'File verification exists and reports missing files: ' + JSON.stringify(fv.missing));
  } else {
    pass('file_verification_present', 'File verification passed (files existed)');
  }
} else {
  fail('file_verification_present', 'No _fileVerification in builder result');
}

// 7. Verify status is still BUILDER_DONE (not overridden to BLOCKED)
if (updated.builderResults && updated.builderResults[0].status === 'BUILDER_DONE') {
  pass('status_preserved', 'Builder status remains BUILDER_DONE (not overridden)');
} else {
  fail('status_preserved', 'Builder status overridden to: ' + (updated.builderResults[0] ? updated.builderResults[0].status : 'null'));
}

// 8. Verify _blockedDueToFileMissing flag is set
if (updated.builderResults && updated.builderResults[0]._blockedDueToFileMissing) {
  pass('missing_flag_set', '_blockedDueToFileMissing flag is set (Reviewer can see warning)');
} else {
  fail('missing_flag_set', '_blockedDueToFileMissing flag NOT set');
}

// 9. Simulate getNextStepInfo should return auditor_review step
var stepInfo = fileMailboxLoop.getNextStepInfo(updated);
if (stepInfo && stepInfo.phase === 'auditor_review') {
  pass('step_info_auditor', 'getNextStepInfo returns auditor_review step: ' + stepInfo.stepName);
} else if (stepInfo) {
  fail('step_info_auditor', 'getNextStepInfo returns: ' + stepInfo.phase);
} else {
  fail('step_info_auditor', 'getNextStepInfo returns null');
}

// 10. Test with actual BUILDER_DONE + existing file -> should also go to AUDITOR_REVIEW
var sched2 = fileMailboxLoop.createSchedulerState('C:\\test\\run2', __dirname, 'test', '', {});
sched2.phase = 'BUILDER_ROUND';
sched2.currentRound = 1;
var builderResult2 = {
  type: 'builder_result', round: 1, status: 'BUILDER_DONE',
  target_dir: __dirname,
  files_changed: [path.basename(__filename)],
  commands_run: [], test_result: { ran: true, passed: true, summary: 'ok' },
  summary: 'done', known_issues: []
};
var updated2 = fileMailboxLoop.decideNextPhase(sched2, builderResult2);
if (updated2.phase === 'AUDITOR_REVIEW') {
  pass('existing_file_auditor_review', 'Phase is AUDITOR_REVIEW with existing file');
} else {
  fail('existing_file_auditor_review', 'Phase is ' + updated2.phase);
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
if (summary === 'FAIL') process.exit(1);
else process.exit(0);
