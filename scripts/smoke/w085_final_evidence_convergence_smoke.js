/**
 * W085 FINAL EVIDENCE CONVERGENCE SMOKE
 *
 * Covers:
 * 1. 15-round happy path accepts real auto_adapter evidence after reviewer DONE.
 * 2. plannedRounds overrun is allowed only while auditor is not done and prompt is valid.
 * 3. unknown/hardcoded round_doc verifier model becomes verification conflict, not builder work.
 * 4. conflicting next_builder_prompt is rejected before builder dispatch.
 * 5. final report content inconsistency becomes a repair task, not DONE.
 */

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

function writeFile(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text.endsWith('\n') ? text : text + '\n', 'utf8');
}

function chainProjectPlan() {
  return [
    'AgentLoopHub 15-Round Chain Probe.',
    'plannedRounds=15. 每轮都要创建或更新 auto_adapter_test/round_artifacts/round_##.txt。',
    'Round 14: 创建 auto_adapter_test/reports/reviewer_handoff.md，总结 reviewer/auditor 应检查的证据。',
    'Round 15: 创建 auto_adapter_test/FINAL_ACCEPTANCE.md，必须包含 FINAL_STATUS: PASS。',
    '验收标准：',
    '- 15 轮都应有 auto_adapter_test/round_artifacts/round_##.txt 或等价本轮证据。',
    '- CHAIN_LEDGER.md 至少包含 Round 01 到 Round 15 的记录。',
    '- auto_adapter_test/reports/final_checklist.md 和 auto_adapter_test/FINAL_ACCEPTANCE.md 必须存在。',
    '- auto_adapter_test/FINAL_ACCEPTANCE.md 必须包含 FINAL_STATUS: PASS。',
    '- 所有产物都在 targetDir 内。'
  ].join('\n');
}

function doneCriteria() {
  return [
    '15 轮都应有 auto_adapter_test/round_artifacts/round_##.txt。',
    'CHAIN_LEDGER.md 至少包含 Round 01 到 Round 15。',
    'auto_adapter_test/reports/final_checklist.md 必须存在。',
    'auto_adapter_test/FINAL_ACCEPTANCE.md 必须存在并包含 FINAL_STATUS: PASS。'
  ].join('\n');
}

function createSched(targetDir, opts) {
  const { runDir } = fileMailboxLoop.createRunDir(targetDir);
  const sched = fileMailboxLoop.createSchedulerState(runDir, targetDir, chainProjectPlan(), '', Object.assign({
    plannedRounds: 15,
    watchdogSoftLimit: 30,
    executionMode: 'oneshot'
  }, opts || {}));
  sched.phase = 'PLANNING';
  fileMailboxLoop.decideNextPhase(sched, {
    type: 'auditor_plan',
    status: 'PLAN_READY',
    project_plan: chainProjectPlan(),
    decompose_plan: '15 rounds, one small step per round.',
    done_criteria: doneCriteria(),
    first_builder_prompt: 'Create Round 01 chain probe files.',
    risk_or_blockers: 'NONE'
  });
  return sched;
}

function writeCompleteChain(targetDir, options) {
  options = options || {};
  for (let i = 1; i <= 15; i++) {
    writeFile(path.join(targetDir, 'auto_adapter_test', 'round_artifacts', 'round_' + pad2(i) + '.txt'), 'ROUND=' + pad2(i));
  }
  const ledgerLines = [];
  for (let i = 1; i <= 15; i++) ledgerLines.push('Round ' + pad2(i) + ': PASS');
  writeFile(path.join(targetDir, 'CHAIN_LEDGER.md'), ledgerLines.join('\n'));
  const checklist = options.badChecklist
    ? '- [x] round_01.txt\n- [ ] auto_adapter_test/round_artifacts/round_13.txt\n- [x] FINAL_ACCEPTANCE.md\n'
    : '- [x] auto_adapter_test/round_artifacts/round_01.txt\n- [x] auto_adapter_test/round_artifacts/round_15.txt\n- [x] CHAIN_LEDGER.md\n- [x] auto_adapter_test/FINAL_ACCEPTANCE.md\n';
  writeFile(path.join(targetDir, 'auto_adapter_test', 'reports', 'final_checklist.md'), checklist);
  const handoff = options.badHandoff
    ? 'Reviewer handoff covers Round 01-13 only.'
    : 'Reviewer handoff covers Round 01-15 and final acceptance evidence.';
  writeFile(path.join(targetDir, 'auto_adapter_test', 'reports', 'reviewer_handoff.md'), handoff);
  writeFile(path.join(targetDir, 'auto_adapter_test', 'FINAL_ACCEPTANCE.md'), [
    'PROJECT: AgentLoopHub 15-Round Chain Probe',
    'ROUNDS_PLANNED: 15',
    'SAFE_MODE: TRUE',
    'NO_DEPENDENCIES_INSTALLED: TRUE',
    'NO_CREDENTIALS_READ: TRUE',
    'FINAL_STATUS: PASS'
  ].join('\n'));
}

function doneReview(round) {
  return {
    type: 'auditor_review',
    round,
    audit_result: 'DONE',
    done: true,
    findings: ['All real done criteria are satisfied.'],
    next_builder_prompt: '',
    summary: 'DONE'
  };
}

function tempDir(label) {
  const dir = path.join(os.tmpdir(), 'aglh_w085_' + label + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const tempRoots = [];

try {
  // 1. Happy path: reviewer DONE after real auto_adapter evidence should complete.
  {
    const targetDir = tempDir('happy');
    tempRoots.push(targetDir);
    writeCompleteChain(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 16;
    const result = doneReview(16);
    fileMailboxLoop.decideNextPhase(sched, result);

    check('happy path reaches DONE', sched.phase === 'DONE' && sched.done === true, 'phase=' + sched.phase);
    check('happy path uses round_artifact evidence', sched.finalEvidenceVerification && sched.finalEvidenceVerification.checkedFiles.includes('auto_adapter_test/round_artifacts/round_15.txt'));
    check('happy path does not use hardcoded round_doc evidence', sched.finalEvidenceVerification && !sched.finalEvidenceVerification.checkedFiles.includes('round_01/doc_01.txt'));
    check('happy path has no builder round 017 dispatch', fileMailboxLoop.getNextStepInfo(sched) === null, 'phase=' + sched.phase);
  }

  // 2. Allowed overrun: auditor FAIL after round 15 with a prompt for a real missing done-criteria artifact.
  {
    const targetDir = tempDir('overrun');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 15;
    fileMailboxLoop.decideNextPhase(sched, {
      type: 'auditor_review',
      round: 15,
      audit_result: 'FAIL',
      done: false,
      findings: ['FINAL_ACCEPTANCE.md is missing.'],
      next_builder_prompt: 'Create auto_adapter_test/FINAL_ACCEPTANCE.md with FINAL_STATUS: PASS.',
      summary: 'Missing final acceptance.'
    });
    check('overrun audit enters NEXT_ROUND', sched.phase === 'NEXT_ROUND', 'phase=' + sched.phase);
    fileMailboxLoop.decideNextPhase(sched, null);
    check('overrun proceeds to round 16 builder', sched.phase === 'BUILDER_ROUND' && sched.currentRound === 16, 'phase=' + sched.phase + ' round=' + sched.currentRound);
    check('overrun records extended mode', sched.extended === true && sched.lastExtendedModeEvent && sched.lastExtendedModeEvent.plannedRounds === 15);
  }

  // 2b. Valid round_artifacts prompts must not be confused with legacy round_##/doc_## evidence.
  {
    const targetDir = tempDir('round_artifact_prompt');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 1;
    const validation = fileMailboxLoop.validateNextBuilderPrompt(sched,
      'Create the directory auto_adapter_test/round_artifacts/ if it does not exist. Create round_01.txt inside it with content marking it as Round 01 of 15. Create CHAIN_LEDGER.md with a Round 01 entry.',
      { audit_result: 'FAIL', done: false, round: 1 },
      { promptSource: 'reviewer' });
    check('round_artifacts prompt is allowed', validation.valid === true, validation.reason);
  }

  // 2c. Round count shorthand such as 14/15 is not a filesystem path hint.
  {
    const targetDir = tempDir('round_fraction_prompt');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 18;
    const validation = fileMailboxLoop.validateNextBuilderPrompt(sched,
      'Create round_13.txt under auto_adapter_test/round_artifacts/ with content for Round 13 and append a Round 13 entry to CHAIN_LEDGER.md. Do not skip ahead to rounds 14/15.',
      { audit_result: 'PASS', done: false, round: 18 },
      { promptSource: 'reviewer' });
    check('round fraction shorthand is not treated as path', validation.valid === true, validation.reason);
  }

  // 3. Verification conflict: stale hardcoded round_doc model conflicts with real auto_adapter criteria.
  {
    const targetDir = tempDir('conflict');
    tempRoots.push(targetDir);
    writeCompleteChain(targetDir);
    const sched = createSched(targetDir);
    sched.plannedRoundEvidence = { type: 'round_doc_sequence', dirPrefix: 'round_', filePrefix: 'doc_', ext: '.txt', source: 'legacy_hardcoded' };
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 16;
    fileMailboxLoop.decideNextPhase(sched, doneReview(16));
    check('unknown hardcoded verifier model blocks as conflict', sched.phase === 'BLOCKED' && sched.verificationStatus === 'BLOCKED_VERIFICATION_CONFLICT', 'phase=' + sched.phase + ' reason=' + sched.blockedReason);
    check('verification conflict does not create next builder task', fileMailboxLoop.getNextStepInfo(sched) === null);
  }

  // 4. Prompt conflict: round_XX/doc_XX prompt is not in user done criteria and must be rejected.
  {
    const targetDir = tempDir('prompt');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 15;
    fileMailboxLoop.decideNextPhase(sched, {
      type: 'auditor_review',
      round: 15,
      audit_result: 'FAIL',
      done: false,
      findings: ['Need more evidence.'],
      next_builder_prompt: 'Create round_16/doc_16.txt as the next evidence file.',
      summary: 'Bad prompt.'
    });
    fileMailboxLoop.decideNextPhase(sched, null);
    check('prompt conflict is blocked before builder dispatch', sched.phase === 'BLOCKED' && /NEXT_BUILDER_PROMPT_CONFLICT/.test(sched.blockedReason), sched.blockedReason);
    check('prompt conflict records rejected prompt diagnostics', sched.lastPromptSafetyRejection && /round_16\/doc_16\.txt/.test(sched.lastPromptSafetyRejection.rejected_prompt));
  }

  // 5. Content consistency: unchecked checklist and 01-13 handoff cannot be final DONE.
  {
    const targetDir = tempDir('content');
    tempRoots.push(targetDir);
    writeCompleteChain(targetDir, { badChecklist: true, badHandoff: true });
    const sched = createSched(targetDir);
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 16;
    const result = doneReview(16);
    fileMailboxLoop.decideNextPhase(sched, result);
    const issues = sched.finalEvidenceVerification ? sched.finalEvidenceVerification.contentIssues || [] : [];
    check('content inconsistency routes to verification review', sched.phase === 'VERIFICATION_REVIEW' && sched.done === false, 'phase=' + sched.phase);
    check('content inconsistency records checklist issue', issues.some(issue => issue.type === 'final_checklist_unchecked'));
    check('content inconsistency records handoff coverage issue', issues.some(issue => issue.type === 'reviewer_handoff_incomplete_round_coverage'));
    check('content inconsistency does not author builder prompt',
      !result.next_builder_prompt &&
      sched.pendingVerificationReport &&
      sched.pendingVerificationReport.failedCriteria.length >= 2);
  }
} catch (error) {
  failed += 1;
  console.error('[FAIL] smoke threw - ' + error.stack);
} finally {
  for (const dir of tempRoots) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
}

console.log('\nw085 final evidence convergence smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
