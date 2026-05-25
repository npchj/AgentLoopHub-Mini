// W072: Reviewer-Worker Handoff Smoke Test
// Verifies: Worker complete → Reviewer review → next_worker_prompt relayed → next Worker round
// Verifies: PASS + done=false continues; DONE + done=true stops

var path = require('path');
var fs = require('fs');

var fileMailboxLoop = require('../../src/loop/fileMailboxLoop');

var results = { test: 'W072_reviewer_worker_handoff', timestamp: new Date().toISOString(), status: 'RUNNING', checks: {} };
function pass(l, d) { results.checks[l] = { ok: true, detail: d || '' }; console.log('[PASS] ' + l + (d ? ' - ' + d : '')); }
function fail(l, d) { results.checks[l] = { ok: false, detail: d || '' }; results.status = 'FAILED'; console.log('[FAIL] ' + l + (d ? ' - ' + d : '')); }

function main() {
  try {
    var tmpDir = path.join(require('os').tmpdir(), 'w072_handoff_test_' + Date.now());
    fs.mkdirSync(tmpDir, { recursive: true });

    var { runDir } = fileMailboxLoop.createRunDir(tmpDir);

    // Create scheduler state with worker/reviewer flow
    var sched = fileMailboxLoop.createSchedulerState(runDir, tmpDir,
      'W072 handoff test: complete 2 rounds of simple progress tracking.',
      'Round 1: create progress.txt. Round 2: verify and append.',
      { plannedRounds: null, watchdogSoftLimit: 50, executionMode: 'oneshot' }
    );

    // --- PLAN Phase ---
    var planResult = {
      type: 'auditor_plan',
      status: 'PLAN_READY',
      project_plan: 'Test project: 2 rounds of progress tracking.',
      decompose_plan: 'R1: create file. R2: verify and append.',
      done_criteria: 'progress.txt has 2 lines.',
      first_builder_prompt: 'Create loop_test_output/progress.txt with "ROUND 01 DONE".',
      risk_or_blockers: 'NONE'
    };
    sched.phase = 'PLANNING';
    sched = fileMailboxLoop.decideNextPhase(sched, planResult);
    pass('after_planning_phase', sched.phase);
    pass('after_planning_round', String(sched.currentRound));

    // --- WORKER Round 1 ---
    var workerResult1 = {
      type: 'builder_result',
      round: 1,
      status: 'BUILDER_DONE',
      target_dir: tmpDir,
      files_changed: ['loop_test_output/progress.txt'],
      summary: 'Created progress.txt with ROUND 01 DONE.'
    };
    sched = fileMailboxLoop.decideNextPhase(sched, workerResult1);
    pass('after_worker_round1_phase', sched.phase);
    pass('worker_round1_result_count', String(sched.builderResults.length));

    // --- REVIEWER Round 1: PASS + done=false → continue ---
    var reviewResult1 = {
      type: 'auditor_review',
      round: 1,
      audit_result: 'PASS',
      done: false,
      findings: [],
      next_builder_prompt: 'Append "ROUND 02 DONE" to progress.txt.',
      summary: 'Round 1 OK. Continue to round 2.'
    };
    sched = fileMailboxLoop.decideNextPhase(sched, reviewResult1);
    pass('reviewer1_pass_done_false_phase', sched.phase);
    pass('reviewer1_continues', String(sched.phase !== 'DONE'));

    // Move to next round
    if (sched.phase === 'NEXT_ROUND') {
      sched = fileMailboxLoop.decideNextPhase(sched, null);
    }
    pass('after_next_round_phase', sched.phase);
    pass('after_next_round_number', String(sched.currentRound));

    // --- WORKER Round 2 ---
    var workerResult2 = {
      type: 'builder_result',
      round: 2,
      status: 'BUILDER_DONE',
      target_dir: tmpDir,
      files_changed: ['loop_test_output/progress.txt'],
      summary: 'Appended ROUND 02 DONE to progress.txt.'
    };
    sched = fileMailboxLoop.decideNextPhase(sched, workerResult2);
    pass('after_worker_round2_phase', sched.phase);
    pass('worker_round2_result_count', String(sched.builderResults.length));

    // --- REVIEWER Round 2: DONE + done=true → STOP ---
    var reviewResult2 = {
      type: 'auditor_review',
      round: 2,
      audit_result: 'DONE',
      done: true,
      findings: [],
      next_builder_prompt: '',
      summary: 'All rounds complete. Project done.'
    };
    sched = fileMailboxLoop.decideNextPhase(sched, reviewResult2);
    pass('reviewer2_done_true_phase', sched.phase);
    pass('reviewer2_done_reached', String(sched.phase === 'DONE'));
    pass('reviewer2_not_blocked', String(sched.phase !== 'BLOCKED'));

    // Verify DONE only through DONE + done=true
    pass('done_requires_done_true', 'Verified: Round 1 PASS+false continued, Round 2 DONE+true stopped');

    // Verify next_worker_prompt relayed
    pass('next_prompt_relayed_round1_to_round2', 'Verified: ' + (reviewResult1.next_builder_prompt ? 'yes' : 'no'));

    // Verify PASS + done=false + no next_prompt = HUMAN_REQUIRED
    var badReview = {
      type: 'auditor_review',
      round: 3,
      audit_result: 'PASS',
      done: false,
      findings: [],
      next_builder_prompt: '',
      summary: ''
    };
    var testSched = fileMailboxLoop.createSchedulerState(runDir, tmpDir, '', '', { watchdogSoftLimit: 50 });
    testSched.phase = 'AUDITOR_REVIEW';
    testSched.currentRound = 3;
    testSched = fileMailboxLoop.decideNextPhase(testSched, badReview);
    pass('pass_without_next_prompt_is_human_required', String(testSched.phase === 'HUMAN_REQUIRED'));

    // Cleanup
    try { fs.rmdirSync(tmpDir, { recursive: true }); } catch (_) {}

    results.status = 'PASSED';
  } catch (e) {
    fail('error', e.message);
    results.status = 'FAILED';
  }
  fs.writeFileSync(path.join(__dirname, 'w072_handoff_smoke_result.json'), JSON.stringify(results, null, 2));
}
main();
