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

function tempDir(label) {
  const dir = path.join(os.tmpdir(), 'aglh_w086_flow_' + label + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeFile(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text.endsWith('\n') ? text : text + '\n', 'utf8');
}

function createSched(targetDir, opts) {
  const { runDir } = fileMailboxLoop.createRunDir(targetDir);
  return fileMailboxLoop.createSchedulerState(runDir, targetDir, [
    'Create docs/step1.txt and docs/step2.txt.',
    'Global doneCriteria: docs/step1.txt and docs/step2.txt must exist.'
  ].join('\n'), '', Object.assign({ plannedRounds: 2, watchdogSoftLimit: 8, executionMode: 'oneshot' }, opts || {}));
}

function structuredPlan() {
  return {
    type: 'auditor_plan',
    status: 'PLAN_READY',
    goal: 'Create two business evidence files.',
    plannedRounds: 2,
    project_plan: 'Two planned business steps.',
    decompose_plan: 'Step 1 creates docs/step1.txt. Step 2 creates docs/step2.txt.',
    steps: [
      { stepId: 'plan_step_alpha', title: 'Create first evidence', builderTask: 'Create docs/step1.txt with first-step evidence.', requiredEvidence: ['docs/step1.txt'] },
      { stepId: 'plan_step_beta', title: 'Create second evidence', builderTask: 'Create docs/step2.txt with second-step evidence.', requiredEvidence: ['docs/step2.txt'] }
    ],
    doneCriteria: ['docs/step1.txt exists', 'docs/step2.txt exists'],
    done_criteria: 'docs/step1.txt exists\ndocs/step2.txt exists',
    forbiddenActions: ['Do not write outside targetDir'],
    first_builder_prompt: 'Create docs/step1.txt with first-step evidence.',
    risk_or_blockers: 'NONE'
  };
}

const tempRoots = [];

try {
  {
    const targetDir = tempDir('planner_first');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'PLANNING';
    fileMailboxLoop.decideNextPhase(sched, structuredPlan());
    const next = fileMailboxLoop.getNextStepInfo(sched);
    check('planner-first dispatch starts with planner step', sched.phase === 'BUILDER_ROUND' && sched.currentPlanStepId === 'plan_step_alpha', 'phase=' + sched.phase + ' step=' + sched.currentPlanStepId);
    check('first builder prompt source is planner', sched.lastBuilderPromptDispatch && sched.lastBuilderPromptDispatch.promptSource === 'planner');
    check('execution round and plan step are separate', next && next.executionRound === 1 && next.planStep === 'plan_step_alpha', JSON.stringify(next));
  }

  {
    const targetDir = tempDir('needs_plan_review');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'PLANNING';
    fileMailboxLoop.decideNextPhase(sched, {
      type: 'auditor_plan',
      status: 'NEEDS_PLAN_REVIEW',
      steps: [],
      doneCriteria: [],
      done_criteria: '',
      first_builder_prompt: '',
      risk_or_blockers: 'Goal is ambiguous.'
    });
    check('needs plan review blocks before builder', sched.phase === 'BLOCKED' && !fileMailboxLoop.getNextStepInfo(sched), 'phase=' + sched.phase);
  }

  {
    const targetDir = tempDir('no_author');
    tempRoots.push(targetDir);
    writeFile(path.join(targetDir, 'docs', 'step1.txt'), 'ok');
    const sched = createSched(targetDir);
    sched.phase = 'PLANNING';
    fileMailboxLoop.decideNextPhase(sched, structuredPlan());
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 1;
    const doneTooSoon = {
      type: 'auditor_review',
      round: 1,
      audit_result: 'DONE',
      done: true,
      project_done: true,
      findings: ['Claimed globally complete.'],
      next_builder_prompt: '',
      summary: 'done'
    };
    fileMailboxLoop.decideNextPhase(sched, doneTooSoon);
    check('verification failure routes to reviewer', sched.phase === 'VERIFICATION_REVIEW' && sched.pendingVerificationReport, 'phase=' + sched.phase);
    check('supervisor does not author repair prompt', !doneTooSoon.next_builder_prompt && sched.pendingVerificationReport.missingEvidence.includes('docs/step2.txt'));

    fileMailboxLoop.decideNextPhase(sched, {
      type: 'auditor_review',
      round: 1,
      audit_result: 'FAIL',
      done: false,
      step_done: false,
      project_done: false,
      findings: ['docs/step2.txt is missing from explicit doneCriteria.'],
      next_builder_prompt: 'Create docs/step2.txt with second-step evidence.',
      summary: 'repair required'
    });
    check('reviewer-authored prompt can dispatch builder', sched.phase === 'NEXT_ROUND', 'phase=' + sched.phase);
    fileMailboxLoop.decideNextPhase(sched, null);
    check('repair dispatch keeps prompt source reviewer', sched.phase === 'BUILDER_ROUND' && sched.currentRound === 2 && sched.lastBuilderPromptDispatch.promptSource === 'reviewer', 'phase=' + sched.phase + ' round=' + sched.currentRound);
  }

  {
    const targetDir = tempDir('plan_step');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'PLANNING';
    fileMailboxLoop.decideNextPhase(sched, structuredPlan());
    sched.phase = 'BUILDER_ROUND';
    fileMailboxLoop.decideNextPhase(sched, {
      type: 'builder_result',
      round: 1,
      status: 'BUILDER_DONE',
      target_dir: targetDir,
      files_changed: ['docs/step1.txt'],
      commands_run: [],
      test_result: { ran: false, passed: false, summary: '' },
      summary: 'step 1',
      known_issues: []
    });
    sched.phase = 'AUDITOR_REVIEW';
    fileMailboxLoop.decideNextPhase(sched, {
      type: 'auditor_review',
      round: 1,
      audit_result: 'PASS',
      done: false,
      step_done: true,
      project_done: false,
      findings: ['Step 1 passed.'],
      next_builder_prompt: '',
      summary: 'step done'
    });
    fileMailboxLoop.decideNextPhase(sched, null);
    check('plan step advances independently from execution round', sched.phase === 'BUILDER_ROUND' && sched.currentRound === 2 && sched.currentPlanStepId === 'plan_step_beta', 'round=' + sched.currentRound + ' step=' + sched.currentPlanStepId);
  }

  {
    const targetDir = tempDir('extended');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir, { plannedRounds: 1 });
    const plan = structuredPlan();
    plan.plannedRounds = 1;
    sched.phase = 'PLANNING';
    fileMailboxLoop.decideNextPhase(sched, plan);
    sched.phase = 'AUDITOR_REVIEW';
    sched.currentRound = 1;
    fileMailboxLoop.decideNextPhase(sched, {
      type: 'auditor_review',
      round: 1,
      audit_result: 'FAIL',
      done: false,
      findings: ['Need explicit second file.'],
      next_builder_prompt: 'Create docs/step2.txt with second-step evidence.',
      summary: 'continue'
    });
    fileMailboxLoop.decideNextPhase(sched, null);
    check('plannedRounds is soft and records extended mode', sched.phase === 'BUILDER_ROUND' && sched.currentRound === 2 && sched.extended === true && sched.extendedReason === 'AUDITOR_NOT_DONE_AFTER_PLANNED_ROUNDS');
  }

  {
    const targetDir = tempDir('prompt_source');
    tempRoots.push(targetDir);
    const sched = createSched(targetDir);
    sched.phase = 'PLANNING';
    fileMailboxLoop.decideNextPhase(sched, structuredPlan());
    const badSource = fileMailboxLoop.validateNextBuilderPrompt(sched, 'Create docs/step1.txt', null, { promptSource: 'supervisor' });
    check('prompt source validation rejects supervisor-authored task', badSource.valid === false && /PROMPT_SOURCE_NOT_AUTHORIZED/.test(badSource.reason), badSource.reason);
    const badProtocol = fileMailboxLoop.validateNextBuilderPrompt(sched, 'Create .agentloophub/runs/result.json', null, { promptSource: 'reviewer' });
    check('prompt validation rejects protocol path', badProtocol.valid === false && /PROTOCOL|BUSINESS_SCOPE/.test(badProtocol.reason), badProtocol.reason);
  }
} catch (error) {
  failed += 1;
  console.error('[FAIL] smoke threw - ' + error.stack);
} finally {
  for (const dir of tempRoots) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
}

console.log('\nw086 planner flow semantics smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
