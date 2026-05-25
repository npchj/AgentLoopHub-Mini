/**
 * W070 SMOKE TEST: Scheduler must NOT false-DONE at round 2.
 * 
 * This test directly exercises the fileMailboxLoop state machine.
 * It simulates 10 rounds of PASS+done=false from Auditor,
 * verifying that the scheduler continues to round 10.
 * 
 * No GUI, no Electron, no real CLI — pure state machine logic test.
 */

const path = require('path');
const fs = require('fs');

// Import the module under test
const fileMailboxLoop = require('../../src/loop/fileMailboxLoop');

// Create a temp targetDir and actual test files
const os = require('os');
const targetDir = path.join(os.tmpdir(), '.w070_smoke_10round_' + Date.now());
fs.mkdirSync(targetDir, { recursive: true });

// Create the business file that builder claims to modify
const businessFilePath = path.join(targetDir, 'loop_test_output', 'progress.txt');
fs.mkdirSync(path.dirname(businessFilePath), { recursive: true });
fs.writeFileSync(businessFilePath, 'Round 00 done\n', 'utf8');

const PASS_COUNT = 0;
const FAIL_COUNT = 0;
const FALSE_DONE_EVENTS = [];

function log(msg) {
  process.stdout.write('[W070-SMOKE] ' + msg + '\n');
}

function assert(condition, message) {
  if (!condition) {
    log('FAIL: ' + message);
    process.exitCode = 1;
    FALSE_DONE_EVENTS.push(message);
  } else {
    PASS_COUNT.count = (PASS_COUNT.count || 0) + 1;
  }
}

// ---- TEST 1: Create scheduler state with watchdogSoftLimit=50 ----
log('=== TEST 1: createSchedulerState with new fields ===');

const { runDir } = fileMailboxLoop.createRunDir(targetDir);
const sched = fileMailboxLoop.createSchedulerState(runDir, targetDir, 'Test project', 'Decompose test', {
  plannedRounds: 10,
  watchdogSoftLimit: 50
});

assert(sched.plannedRounds === 10, 'plannedRounds should be 10, got ' + sched.plannedRounds);
assert(sched.watchdogSoftLimit === 50, 'watchdogSoftLimit should be 50, got ' + sched.watchdogSoftLimit);
assert(sched.actualRounds === 0, 'actualRounds should start at 0');
assert(sched.done === false, 'done should start false');
assert(sched.doneByAuditor === false, 'doneByAuditor should start false');
assert(sched.phase === 'IDLE', 'phase should start IDLE');
assert(sched.maxRounds === undefined, 'maxRounds should not exist in new state schema');
log('PASS: createSchedulerState has correct new fields');

// ---- TEST 2: Planning phase transition ----
log('=== TEST 2: Auditor planning flow ===');

const planJson = {
  type: 'auditor_plan',
  status: 'PLAN_READY',
  project_plan: 'Do 10 rounds of work',
  decompose_plan: 'Round by round',
  done_criteria: 'All 10 rounds completed',
  first_builder_prompt: 'Round 01: Do first step',
  risk_or_blockers: 'NONE'
};

sched.phase = 'PLANNING';
const postPlan = fileMailboxLoop.decideNextPhase(sched, planJson);

assert(postPlan.phase === 'BUILDER_ROUND', 'After PLAN_READY, phase should be BUILDER_ROUND, got ' + postPlan.phase);
assert(postPlan.currentRound === 1, 'currentRound should be 1 after planning, got ' + postPlan.currentRound);
assert(postPlan.planResult !== null, 'planResult should be set');
log('PASS: Planning transitions correctly');

// ---- TEST 3: Run 9 rounds of PASS + done=false, verify no false DONE ----
log('=== TEST 3: 9 rounds of PASS + done=false (must NOT DONE) ===');

for (let round = 1; round <= 9; round++) {
  // Builder round
  const builderJson = {
    type: 'builder_result',
    round: round,
    status: 'BUILDER_DONE',
    target_dir: targetDir,
    files_changed: ['loop_test_output/progress.txt'],
    commands_run: [],
    test_result: { ran: false, passed: false, summary: '' },
    summary: 'Round ' + round + ' done',
    known_issues: []
  };

  sched.phase = 'BUILDER_ROUND';
  const afterBuilder = fileMailboxLoop.decideNextPhase(sched, builderJson);
  assert(afterBuilder.phase === 'AUDITOR_REVIEW', 'Round ' + round + ' builder: phase should be AUDITOR_REVIEW, got ' + afterBuilder.phase);

  // Auditor review: PASS, done=false
  const auditJson = {
    type: 'auditor_review',
    round: round,
    audit_result: 'PASS',
    done: false,
    findings: ['Step ' + round + ' completed correctly'],
    next_builder_prompt: 'Round ' + (round + 1).toString().padStart(2, '0') + ': Continue with next step',
    summary: 'Auditor review round ' + round
  };

  sched.phase = 'AUDITOR_REVIEW';
  const afterAudit = fileMailboxLoop.decideNextPhase(sched, auditJson);
  assert(afterAudit.phase === 'NEXT_ROUND', 'Round ' + round + ' audit: phase should be NEXT_ROUND, got ' + afterAudit.phase);
  assert(afterAudit.done === false, 'Round ' + round + ': done must remain false');

  // Transition to next round
  sched.phase = 'NEXT_ROUND';
  const afterNext = fileMailboxLoop.decideNextPhase(sched, null);
  assert(afterNext.phase === 'BUILDER_ROUND', 'Round ' + round + ' next: phase should be BUILDER_ROUND, got ' + afterNext.phase);
  assert(afterNext.currentRound === round + 1, 'Round ' + round + ' next: currentRound should be ' + (round + 1) + ', got ' + afterNext.currentRound);
  assert(afterNext.done === false, 'Round ' + round + ' next: must NOT be done');
}

log('PASS: All 9 rounds correctly transitioned without false DONE');

// ---- TEST 4: Round 10: Auditor says DONE + done=true ----
log('=== TEST 4: Final round with Auditor DONE ===');

const finalBuilderJson = {
  type: 'builder_result',
  round: 10,
  status: 'BUILDER_DONE',
  target_dir: targetDir,
  files_changed: ['loop_test_output/progress.txt'],
  commands_run: [],
  test_result: { ran: false, passed: false, summary: '' },
  summary: 'Final round done',
  known_issues: []
};

sched.phase = 'BUILDER_ROUND';
const afterFinalBuilder = fileMailboxLoop.decideNextPhase(sched, finalBuilderJson);
assert(afterFinalBuilder.phase === 'AUDITOR_REVIEW', 'Final builder: phase should be AUDITOR_REVIEW');

const finalAuditJson = {
  type: 'auditor_review',
  round: 10,
  audit_result: 'DONE',
  done: true,
  findings: ['All 10 rounds completed successfully'],
  next_builder_prompt: '',
  summary: 'Project complete'
};

sched.phase = 'AUDITOR_REVIEW';
const afterFinalAudit = fileMailboxLoop.decideNextPhase(sched, finalAuditJson);
assert(afterFinalAudit.phase === 'DONE', 'Final audit: phase should be DONE, got ' + afterFinalAudit.phase);
assert(afterFinalAudit.done === true, 'Final audit: done must be true');
assert(afterFinalAudit.doneByAuditor === true, 'Final audit: doneByAuditor must be true');
assert(afterFinalAudit.actualRounds === 10, 'actualRounds should be 10 (all completed rounds including DONE)');
assert(afterFinalAudit.doneByEvidence === true, 'Final audit: doneByEvidence must be true');
assert(afterFinalAudit.finalEvidenceVerification !== null, 'Final audit: finalEvidenceVerification must exist');
assert(afterFinalAudit.finalEvidenceVerification.ok === true, 'Final audit: finalEvidenceVerification.ok must be true');

log('PASS: Final round correctly reaches DONE');

// ---- TEST 5: Verify watchdog soft limit behavior (not DONE) ----
log('=== TEST 5: Watchdog soft limit triggers HUMAN_REQUIRED, not DONE ===');

const { runDir: runDir2 } = fileMailboxLoop.createRunDir(targetDir);
const sched2 = fileMailboxLoop.createSchedulerState(runDir2, targetDir, 'Test', 'Test', {
  watchdogSoftLimit: 2
});

const planJson2 = {
  type: 'auditor_plan',
  status: 'PLAN_READY',
  project_plan: 'Test',
  decompose_plan: 'Test',
  done_criteria: 'Test',
  first_builder_prompt: 'Do something',
  risk_or_blockers: 'NONE'
};

sched2.phase = 'PLANNING';
fileMailboxLoop.decideNextPhase(sched2, planJson2);

// Round 1
const b1 = { type: 'builder_result', round: 1, status: 'BUILDER_DONE', target_dir: targetDir, files_changed: [], commands_run: [], test_result: { ran: false, passed: false, summary: '' }, summary: '', known_issues: [] };
sched2.phase = 'BUILDER_ROUND';
fileMailboxLoop.decideNextPhase(sched2, b1);

const a1 = { type: 'auditor_review', round: 1, audit_result: 'PASS', done: false, findings: [], next_builder_prompt: 'Round 02', summary: '' };
sched2.phase = 'AUDITOR_REVIEW';
fileMailboxLoop.decideNextPhase(sched2, a1);

// NEXT_ROUND should pass
sched2.phase = 'NEXT_ROUND';
const afterNext1 = fileMailboxLoop.decideNextPhase(sched2, null);
assert(afterNext1.phase === 'BUILDER_ROUND', 'watchdog round 1: should continue to builder round');
assert(afterNext1.currentRound === 2, 'watchdog round 1: currentRound should be 2');

// Round 2
const b2 = { type: 'builder_result', round: 2, status: 'BUILDER_DONE', target_dir: targetDir, files_changed: [], commands_run: [], test_result: { ran: false, passed: false, summary: '' }, summary: '', known_issues: [] };
sched2.phase = 'BUILDER_ROUND';
fileMailboxLoop.decideNextPhase(sched2, b2);

const a2 = { type: 'auditor_review', round: 2, audit_result: 'PASS', done: false, findings: [], next_builder_prompt: 'Round 03', summary: '' };
sched2.phase = 'AUDITOR_REVIEW';
fileMailboxLoop.decideNextPhase(sched2, a2);

// NEXT_ROUND with watchdogSoftLimit=2, currentRound=2 -> should be HUMAN_REQUIRED not DONE
sched2.phase = 'NEXT_ROUND';
const afterNext2 = fileMailboxLoop.decideNextPhase(sched2, null);
assert(afterNext2.phase !== 'DONE', 'watchdog limit: phase must NOT be DONE when auditor says continue');
assert(afterNext2.phase === 'HUMAN_REQUIRED', 'watchdog limit: phase should be HUMAN_REQUIRED, got ' + afterNext2.phase);
assert(afterNext2.blockedReason.indexOf('WATCHDOG_ROUND_LIMIT_REACHED') !== -1, 'watchdog limit: blockedReason should mention watchdog');
assert(afterNext2.done === false, 'watchdog limit: done must NOT be true');

log('PASS: Watchdog soft limit correctly triggers HUMAN_REQUIRED, not DONE');

// ---- TEST 6: Verify DONE requires both audit_result=DONE AND done=true ----
log('=== TEST 6: DONE requires both DONE and done=true ===');

const { runDir: runDir3 } = fileMailboxLoop.createRunDir(targetDir);
const sched3 = fileMailboxLoop.createSchedulerState(runDir3, targetDir, 'Test', 'Test', { watchdogSoftLimit: 10 });

const plan3 = {
  type: 'auditor_plan',
  status: 'PLAN_READY',
  project_plan: 'Test',
  decompose_plan: 'Test',
  done_criteria: 'Test',
  first_builder_prompt: 'Test',
  risk_or_blockers: 'NONE'
};
sched3.phase = 'PLANNING';
fileMailboxLoop.decideNextPhase(sched3, plan3);

const bDone1 = { type: 'builder_result', round: 1, status: 'BUILDER_DONE', target_dir: targetDir, files_changed: [], commands_run: [], test_result: { ran: false, passed: false, summary: '' }, summary: '', known_issues: [] };
sched3.phase = 'BUILDER_ROUND';
fileMailboxLoop.decideNextPhase(sched3, bDone1);

// Test: audit_result=DONE but done=false -> must not be DONE
const auditDONEbutFalse = { type: 'auditor_review', round: 1, audit_result: 'DONE', done: false, findings: [], next_builder_prompt: '', summary: '' };
sched3.phase = 'AUDITOR_REVIEW';
const afterBadDone = fileMailboxLoop.decideNextPhase(sched3, auditDONEbutFalse);
assert(afterBadDone.phase !== 'DONE', 'DONE+done=false: phase must NOT be DONE');
assert(afterBadDone.phase === 'HUMAN_REQUIRED', 'DONE+done=false: should be HUMAN_REQUIRED');
assert(afterBadDone.blockedReason.indexOf('INCONSISTENT') !== -1, 'DONE+done=false: should have INCONSISTENT in reason');

log('PASS: DONE with done=false correctly blocked');

// ---- TEST 7: Verify protocol pollution detection ----
log('=== TEST 7: Protocol pollution detection ===');

const pollutionCheck = fileMailboxLoop.detectProtocolArtifactPollution(targetDir);
assert(pollutionCheck.polluted === false, 'Pollution should not be detected in clean targetDir (got: ' + JSON.stringify(pollutionCheck.dirs) + ')');

// Create fake pollution dir
fs.mkdirSync(path.join(targetDir, 'round_02'), { recursive: true });
fs.writeFileSync(path.join(targetDir, 'round_02', 'input.md'), 'test', 'utf8');
const pollutionCheck2 = fileMailboxLoop.detectProtocolArtifactPollution(targetDir);
assert(pollutionCheck2.polluted === true, 'Pollution should be detected when round_02/input.md exists');
assert(pollutionCheck2.dirs.length > 0, 'Pollution dirs should not be empty');

// Cleanup pollution
try { fs.unlinkSync(path.join(targetDir, 'round_02', 'input.md')); } catch (_) {}
try { fs.rmdirSync(path.join(targetDir, 'round_02')); } catch (_) {}

log('PASS: Protocol pollution detection works');

// ---- CLEANUP ----
try {
  const rimraf = (dir) => {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) rimraf(fullPath);
      else fs.unlinkSync(fullPath);
    }
    fs.rmdirSync(dir);
  };
  rimraf(targetDir);
} catch (_) {}

// ---- FINAL REPORT ----
log('');
log('========================================');
log('W070 SMOKE TEST RESULTS');
log('========================================');
if (FALSE_DONE_EVENTS.length > 0) {
  log('FAILURES: ' + FALSE_DONE_EVENTS.length);
  FALSE_DONE_EVENTS.forEach(e => log('  - ' + e));
  process.exitCode = 1;
} else {
  log('ALL TESTS PASSED');
  log('  - false_done_fixed: true');
  log('  - no_fixed_maxRounds_completion: true');
  log('  - pass_done_false_continues: true');
  log('  - auditor_done_true_required_for_done: true');
  log('  - watchdog_soft_limit_not_done: true');
  log('  - protocol_pollution_detection: true');
  process.exitCode = 0;
}
