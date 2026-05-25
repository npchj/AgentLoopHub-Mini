/**
 * W070 SMOKE TEST: Watchdog limit must NOT cause DONE.
 * 
 * When watchdogSoftLimit is reached and Auditor says continue (PASS+done=false),
 * the system must block with HUMAN_REQUIRED, never DONE.
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const fileMailboxLoop = require('../../src/loop/fileMailboxLoop');

const targetDir = path.join(os.tmpdir(), '.w070_watchdog_smoke_' + Date.now());
fs.mkdirSync(targetDir, { recursive: true });

const FAILURES = [];

function log(msg) { process.stdout.write('[W070-WATCHDOG] ' + msg + '\n'); }
function assert(cond, msg) { if (!cond) { log('FAIL: ' + msg); FAILURES.push(msg); process.exitCode = 1; } }

// Create sched with watchdogSoftLimit=2
const { runDir } = fileMailboxLoop.createRunDir(targetDir);
const sched = fileMailboxLoop.createSchedulerState(runDir, targetDir, 'Test', 'Test', {
  watchdogSoftLimit: 2,
  plannedRounds: null
});

// Planning
const plan = {
  type: 'auditor_plan', status: 'PLAN_READY',
  project_plan: 'Test', decompose_plan: 'Test', done_criteria: 'Test',
  first_builder_prompt: 'Do step 1', risk_or_blockers: 'NONE'
};
sched.phase = 'PLANNING';
fileMailboxLoop.decideNextPhase(sched, plan);

// Round 1
const b1 = { type: 'builder_result', round: 1, status: 'BUILDER_DONE', target_dir: targetDir, files_changed: [], commands_run: [], test_result: { ran: false, passed: false, summary: '' }, summary: '', known_issues: [] };
sched.phase = 'BUILDER_ROUND';
fileMailboxLoop.decideNextPhase(sched, b1);

const a1 = { type: 'auditor_review', round: 1, audit_result: 'PASS', done: false, findings: [], next_builder_prompt: 'Round 02: Continue', summary: '' };
sched.phase = 'AUDITOR_REVIEW';
fileMailboxLoop.decideNextPhase(sched, a1);

// NEXT_ROUND: currentRound=1, watchdogSoftLimit=2 — should pass
sched.phase = 'NEXT_ROUND';
const afterNext1 = fileMailboxLoop.decideNextPhase(sched, null);
assert(afterNext1.phase === 'BUILDER_ROUND', 'Round 1: should continue to builder round, got ' + afterNext1.phase);
assert(afterNext1.currentRound === 2, 'Round 1: currentRound should be 2, got ' + afterNext1.currentRound);

// Round 2
const b2 = { type: 'builder_result', round: 2, status: 'BUILDER_DONE', target_dir: targetDir, files_changed: [], commands_run: [], test_result: { ran: false, passed: false, summary: '' }, summary: '', known_issues: [] };
sched.phase = 'BUILDER_ROUND';
fileMailboxLoop.decideNextPhase(sched, b2);

// Auditor says PASS+done=false for round 2 — wants to continue to round 3
const a2 = { type: 'auditor_review', round: 2, audit_result: 'PASS', done: false, findings: [], next_builder_prompt: 'Round 03: Continue', summary: '' };
sched.phase = 'AUDITOR_REVIEW';
fileMailboxLoop.decideNextPhase(sched, a2);

// NEXT_ROUND: currentRound=2, watchdogSoftLimit=2 — should NOT DONE
sched.phase = 'NEXT_ROUND';
const afterNext2 = fileMailboxLoop.decideNextPhase(sched, null);

assert(afterNext2.phase !== 'DONE', 'MUST NOT BE DONE when auditor says continue despite watchdog limit');
assert(afterNext2.phase === 'HUMAN_REQUIRED', 'Should be HUMAN_REQUIRED, got ' + afterNext2.phase);
assert(afterNext2.done === false, 'done must remain false');
assert(afterNext2.blockedReason.indexOf('WATCHDOG_ROUND_LIMIT_REACHED_BUT_NOT_DONE') === 0,
  'blockedReason must start with WATCHDOG_ROUND_LIMIT_REACHED_BUT_NOT_DONE, got: ' + afterNext2.blockedReason);

// Cleanup
try { fs.rmdirSync(targetDir, { recursive: true }); } catch (_) {}

log('');
if (FAILURES.length === 0) {
  log('ALL TESTS PASSED');
  log('  - watchdog_soft_limit_not_done: true');
  log('  - human_required_on_limit: true');
} else {
  log('FAILURES: ' + FAILURES.length);
  FAILURES.forEach(f => log('  - ' + f));
}
