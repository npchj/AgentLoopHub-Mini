const fs = require('fs');
const os = require('os');
const path = require('path');

const fileMailboxLoop = require('../../src/loop/fileMailboxLoop');

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failed += 1;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function writeRoundDoc(targetDir, round) {
  const nn = pad2(round);
  const dir = path.join(targetDir, 'round_' + nn);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'doc_' + nn + '.txt'), 'round ' + nn + ' evidence\n', 'utf8');
}

const targetDir = path.join(os.tmpdir(), 'aglh_w083_premature_done_' + Date.now());

try {
  fs.mkdirSync(targetDir, { recursive: true });
  for (let i = 1; i <= 12; i++) writeRoundDoc(targetDir, i);

  const projectPlan = [
    '完成 20轮交付。',
    '每轮创建一个业务证据目录和文档：round_01 到 round_20 / doc_01.txt 到 doc_20.txt。',
    'Reviewer 只能在 20个文本文档全部存在后返回 DONE。'
  ].join('\n');

  const { runDir } = fileMailboxLoop.createRunDir(targetDir);
  let sched = fileMailboxLoop.createSchedulerState(runDir, targetDir, projectPlan, '', {
    watchdogSoftLimit: 30,
    executionMode: 'oneshot'
  });

  check('planned rounds inferred from project plan', sched.plannedRounds === 20, 'plannedRounds=' + sched.plannedRounds);
  check('round/doc evidence spec inferred', sched.plannedRoundEvidence && sched.plannedRoundEvidence.type === 'round_doc_sequence');

  sched.phase = 'PLANNING';
  sched = fileMailboxLoop.decideNextPhase(sched, {
    type: 'auditor_plan',
    status: 'PLAN_READY',
    project_plan: projectPlan,
    decompose_plan: 'round 1-20, one doc per round',
    done_criteria: '必须存在 round_01 到 round_20，且每个目录内存在 doc_01.txt 到 doc_20.txt，共 20个文件。',
    first_builder_prompt: '继续第 01 轮。',
    risk_or_blockers: 'NONE'
  });
  check('planning enters builder round', sched.phase === 'BUILDER_ROUND' && sched.currentRound === 1, 'phase=' + sched.phase + ' round=' + sched.currentRound);
  check('planned rounds retained after plan result', sched.plannedRounds === 20, 'plannedRounds=' + sched.plannedRounds);

  sched.phase = 'AUDITOR_REVIEW';
  sched.currentRound = 12;
  sched.builderResults = [];
  for (let i = 1; i <= 12; i++) {
    const nn = pad2(i);
    sched.builderResults.push({
      type: 'builder_result',
      round: i,
      status: 'BUILDER_DONE',
      target_dir: targetDir,
      files_changed: ['round_' + nn + '/doc_' + nn + '.txt'],
      commands_run: [],
      test_result: { ran: false, passed: false, summary: '' },
      summary: 'round ' + nn,
      known_issues: []
    });
  }

  const prematureDone = {
    type: 'auditor_review',
    round: 12,
    audit_result: 'DONE',
    done: true,
    findings: ['Reviewer claimed all work was complete at round 12.'],
    next_builder_prompt: '',
    summary: 'All 20 rounds complete.'
  };

  sched = fileMailboxLoop.decideNextPhase(sched, prematureDone);

  check('premature done is routed to verification review', sched.phase === 'VERIFICATION_REVIEW' && sched.done === false, 'phase=' + sched.phase + ' done=' + sched.done);
  check('review result is mutated to pass false', prematureDone.audit_result === 'PASS' && prematureDone.done === false, 'audit=' + prematureDone.audit_result + ' done=' + prematureDone.done);
  check('premature rejection is recorded', sched.falseDonePrevented === true && sched.lastPrematureDoneRejection && sched.lastPrematureDoneRejection.eventType === 'premature_done_rejected');
  check('missing planned evidence is listed', sched.finalEvidenceVerification && sched.finalEvidenceVerification.checkedFiles.length === 20 && sched.finalEvidenceVerification.missing.includes('round_13/doc_13.txt'));
  check('verification report targets round 13 without supervisor-authored prompt',
    sched.pendingVerificationReport &&
    sched.pendingVerificationReport.missingEvidence.includes('round_13/doc_13.txt') &&
    !prematureDone.next_builder_prompt,
    'missing=' + (sched.pendingVerificationReport ? sched.pendingVerificationReport.missingEvidence.slice(0, 3).join(',') : 'none'));

  sched = fileMailboxLoop.decideNextPhase(sched, {
    type: 'auditor_review',
    round: 12,
    audit_result: 'FAIL',
    done: false,
    step_done: false,
    project_done: false,
    findings: ['Verification report shows round_13/doc_13.txt is missing from explicit doneCriteria.'],
    next_builder_prompt: 'Create round_13/doc_13.txt as required by the existing round_01 to round_20 done criteria.',
    summary: 'Repair explicit missing evidence.'
  });
  check('verification reviewer generates repair task', sched.phase === 'NEXT_ROUND', 'phase=' + sched.phase);

  sched = fileMailboxLoop.decideNextPhase(sched, null);
  check('scheduler continues with builder round 13', sched.phase === 'BUILDER_ROUND' && sched.currentRound === 13, 'phase=' + sched.phase + ' round=' + sched.currentRound);

  for (let i = 13; i <= 20; i++) writeRoundDoc(targetDir, i);
  sched.phase = 'AUDITOR_REVIEW';
  sched.currentRound = 20;
  const finalDone = {
    type: 'auditor_review',
    round: 20,
    audit_result: 'DONE',
    done: true,
    findings: ['All 20 planned evidence files exist.'],
    next_builder_prompt: '',
    summary: 'Complete.'
  };
  sched = fileMailboxLoop.decideNextPhase(sched, finalDone);

  check('final done accepted with complete evidence', sched.phase === 'DONE' && sched.done === true, 'phase=' + sched.phase + ' done=' + sched.done);
  check('final evidence checks all 20 files', sched.finalEvidenceVerification && sched.finalEvidenceVerification.ok === true && sched.finalEvidenceVerification.checkedFiles.length === 20 && sched.finalEvidenceVerification.missing.length === 0);
} catch (error) {
  failed += 1;
  console.error('[FAIL] smoke threw - ' + error.stack);
} finally {
  try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch (_) {}
}

console.log('\nw083 premature done planned rounds smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
