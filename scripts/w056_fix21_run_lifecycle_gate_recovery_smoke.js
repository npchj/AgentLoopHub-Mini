const fs = require('fs');
const path = require('path');
const lifecycle = require('../src/loop/runLifecycle');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const targetDir = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix21_gate_recovery_target');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

function rmOwnSmokeDir(dir) {
  const markerRoot = path.join(root, 'workspace', 'runtime_acceptance');
  if (path.resolve(dir).startsWith(path.resolve(markerRoot))) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log('\n=== W056 FIX21 RUN LIFECYCLE + GATE RECOVERY SMOKE ===\n');

rmOwnSmokeDir(targetDir);
fs.mkdirSync(path.join(targetDir, 'agentloophub_evidence'), { recursive: true });
fs.writeFileSync(path.join(targetDir, 'agentloophub_evidence', 'round1_builder.txt'), 'evidence only\n', 'utf8');

const oldState = {
  round_id: 4,
  currentRound: 4,
  currentPhase: 'DECISION',
  progress_percent: 71,
  last_audit_result: 'PARTIAL',
  fail_count: 2,
  status: 'PARTIAL',
  loopStatus: 'partial',
  loopState: {
    status: 'PARTIAL',
    currentRound: 4,
    currentPhase: 'DECISION',
    recentAudit: 'PARTIAL',
    failureCount: 2,
    progress: 71,
    checkpointPath: 'workspace/checkpoints/old.json',
    targetDir
  },
  activeRunId: 'old-run',
  taskQueue: [{ phase: 'BUILDER_RETRY', roundId: 4 }],
  sentinelCache: { builder: true },
  providerResultCache: { builder: { ok: false } },
  displayedLoopState: { currentRound: 4, progress: 71 },
  last_checkpoint_path: 'workspace/checkpoints/old.json',
  active_checkpoint_path: 'workspace/checkpoints/old.json',
  checkpoint_active: true,
  project_directory: targetDir,
  target_dir: targetDir,
  project_plan: 'total prompt stays',
  total_prompt: 'total prompt stays',
  decompose_prompt: 'decompose prompt stays',
  selected_builder_provider: 'opencode',
  selected_auditor_provider: 'codex',
  selected_supervisor_provider: 'mock',
  builder_conn_status: 'ready',
  auditor_conn_status: 'ready',
  supervisor_conn_status: 'ready'
};

const cleared = lifecycle.resetInactiveRunState(oldState, { now: '2026-05-21T00:00:00.000Z' });
check('1 clear resets round/phase/progress', cleared.round_id === 0 && cleared.loopState.currentRound === 0 && cleared.loopState.currentPhase === '-' && cleared.loopState.progress === 0);
check('2 clear resets audit/failures/status', cleared.status === 'IDLE' && cleared.last_audit_result === '-' && cleared.fail_count === 0 && cleared.loopState.consecutiveFailures === 0);
check('3 clear preserves projectDir and prompts', cleared.project_directory === targetDir && cleared.total_prompt === oldState.total_prompt && cleared.decompose_prompt === oldState.decompose_prompt);
check('4 clear preserves provider selections/connections', cleared.selected_builder_provider === 'opencode' && cleared.builder_conn_status === 'ready' && cleared.auditor_conn_status === 'ready');
check('clear removes run/checkpoint/queue/cache bindings', !cleared.activeRunId && cleared.taskQueue.length === 0 && Object.keys(cleared.sentinelCache).length === 0 && Object.keys(cleared.providerResultCache).length === 0 && !cleared.checkpoint_active && !cleared.last_checkpoint_path);

const fresh = lifecycle.startFreshRunState(oldState, {
  runId: 'fresh-run',
  targetDir,
  now: '2026-05-21T00:00:01.000Z'
});
check('5 start creates fresh run at round 0 dispatch', fresh.activeRunId === 'fresh-run' && fresh.round_id === 0 && fresh.loopState.currentPhase === 'SUPERVISOR_DISPATCH');
check('5 start schedules next round as builder round 1, not 5', lifecycle.nextRoundForRun(fresh) === 1);
check('start clears old queue/cache/result/checkpoint', fresh.taskQueue.length === 0 && Object.keys(fresh.sentinelCache).length === 0 && Object.keys(fresh.providerResultCache).length === 0 && !fresh.last_checkpoint_path);

const gateFailure = lifecycle.evaluateBuilderGate({
  builderResult: { ok: false, timeout: false, sentinelFound: false, reason: 'sentinel not found' },
  builderOutput: 'Builder wrote only evidence and asked for clarification.',
  targetDir,
  roundId: 1,
  expectedSentinel: 'BUILDER_FIX19_ROUND_1_SENTINEL'
});
check('6 builder gate fail enters auditor failure review', !gateFailure.passed && gateFailure.nextAction === 'AUDITOR_FAILURE_REVIEW');
check('gate detects missing project files and sentinel', gateFailure.failureReason.includes('BUILDER_SENTINEL_MISSING') && gateFailure.missingEvidence.includes('package.json'));

const review = lifecycle.buildAuditorFailureReview(gateFailure, {
  roundId: 1,
  targetDir,
  expectedSentinel: 'BUILDER_FIX19_ROUND_1_SENTINEL'
});
check('7 auditor review generates repairPrompt', review.phase === 'AUDITOR_FAILURE_REVIEW' && review.repairPromptForBuilder.includes('Repair Builder round 1') && review.repairPromptForBuilder.includes('BUILDER_FIX19_ROUND_1_SENTINEL'));

const recovery = lifecycle.buildSupervisorRecoveryPlan(review, {
  roundId: 1,
  targetDir,
  consecutiveFailures: 1,
  maxFailures: 3
});
check('8 supervisor creates recovery plan', recovery.phase === 'SUPERVISOR_RECOVERY_PLAN' && recovery.decision === 'BUILDER_RETRY');
check('9 builder retry is scheduled', recovery.task && recovery.task.phase === 'BUILDER_RETRY' && recovery.task.roundId === 1);

const recovered = lifecycle.recoverFromGateFailure(Object.assign({}, oldState, { fail_count: 0 }), gateFailure, {
  roundId: 1,
  targetDir,
  maxFailures: 3,
  expectedSentinel: 'BUILDER_FIX19_ROUND_1_SENTINEL'
});
check('recovery path records review -> plan -> retry', recovered.transitionPath.join('>') === 'AUDITOR_FAILURE_REVIEW>SUPERVISOR_RECOVERY_PLAN>BUILDER_RETRY');

const thirdFailure = lifecycle.recoverFromGateFailure(Object.assign({}, oldState, { fail_count: 2 }), gateFailure, {
  roundId: 1,
  targetDir,
  maxFailures: 3,
  expectedSentinel: 'BUILDER_FIX19_ROUND_1_SENTINEL'
});
check('10 three consecutive failures enter recoverable blocked', thirdFailure.plan.status === 'RECOVERABLE_BLOCKED' && thirdFailure.plan.decision === 'NEEDS_REPLAN' && !thirdFailure.plan.humanRequired);

check('11 non-redline failure is not human required', !lifecycle.isHumanRequiredRedline(gateFailure.failureReason));
check('11 redlines require human', lifecycle.isHumanRequiredRedline('Builder wants to modify global PATH/npm/winget registry') && lifecycle.isHumanRequiredRedline('delete important files outside project'));

check('renderer clear button calls resetProject', renderer.includes('api.terminal.resetProject()') && renderer.includes('visibleTerminalOnly'));
check('main startLoop uses fresh start state and targetRound=roundsToRun', main.includes('startFreshRunState') && main.includes('const targetRound = roundsToRun'));
check('main has builder/auditor gate recovery phases', main.includes('BUILDER_GATE') && main.includes('AUDITOR_FAILURE_REVIEW') && main.includes('SUPERVISOR_RECOVERY_PLAN') && main.includes('BUILDER_RETRY'));
check('main no longer maps builder gate failure to partial provider blocked', main.includes('applyGateFailureRecovery') && main.includes('partialProviderBlocked: false'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
