const fs = require('fs');
const path = require('path');
const lifecycle = require('../src/loop/runLifecycle');
const promptBuilder = require('../src/loop/promptBuilder');
const providerAdapter = require('../src/loop/providerAdapter');
const evidence = require('../src/loop/fix19TargetEvidence');
const packetParser = require('../src/loop/packetParser');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const lifecycleSource = fs.readFileSync(path.join(root, 'src', 'loop', 'runLifecycle.js'), 'utf8');
const evidenceSource = fs.readFileSync(path.join(root, 'src', 'loop', 'fix19TargetEvidence.js'), 'utf8');
const targetDir = path.resolve(process.env.FIX22_TARGET_DIR || 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO');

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

function resetAcceptanceDir(dir) {
  const resolved = path.resolve(dir);
  if (resolved.toUpperCase() === 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO') {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
  fs.mkdirSync(resolved, { recursive: true });
}

function mockSession(role) {
  return { role, provider: 'mock', providerId: 'mock', mode: 'mock_session', cwd: targetDir };
}

async function invokeMock(role, roundId, decision, inputText) {
  const sentinel = role === 'supervisor'
    ? `SUPERVISOR_FIX22_ROUND_${roundId}_DECISION=${decision}`
    : `${role.toUpperCase()}_FIX22_ROUND_${roundId}_SENTINEL`;
  return providerAdapter.invokeRolePrompt(null, mockSession(role), inputText || 'fix22 smoke role invocation', {
    role,
    roundId,
    stageId: 'W056-FIX22-SMOKE',
    targetDir,
    cwd: targetDir,
    decision,
    sentinel
  });
}

function has(relativePath) {
  return fs.existsSync(path.join(targetDir, relativePath));
}

(async () => {
  console.log('\n=== W056 FIX22 REAL THREE ROLE LOOP SMOKE ===\n');
  resetAcceptanceDir(targetDir);

  const staleState = {
    round_id: 4,
    currentRound: 4,
    currentPhase: 'DECISION',
    progress_percent: 73,
    fail_count: 2,
    status: 'PARTIAL',
    loopState: { currentRound: 4, currentPhase: 'DECISION', progress: 73, failureCount: 2, targetDir },
    taskQueue: [{ phase: 'BUILDER_RETRY', roundId: 4 }],
    project_directory: targetDir,
    target_dir: targetDir,
    total_prompt: 'preserved total prompt',
    decompose_prompt: 'preserved decomposition prompt'
  };
  const cleared = lifecycle.resetInactiveRunState(staleState, { now: '2026-05-21T00:00:00.000Z' });
  check('1 Clear resets round/phase/progress', cleared.status === 'IDLE' && cleared.round_id === 0 && cleared.loopState.currentRound === 0 && cleared.loopState.currentPhase === '-' && cleared.loopState.progress === 0);

  const fresh = lifecycle.startFreshRunState(staleState, { runId: 'fix22-smoke-run', targetDir, now: '2026-05-21T00:00:01.000Z' });
  check('2 Start begins at round 1 after dispatch', fresh.round_id === 0 && fresh.loopState.currentPhase === 'SUPERVISOR_DISPATCH' && lifecycle.nextRoundForRun(fresh) === 1);

  const builderPrompt = promptBuilder.buildFix19BuilderPrompt({ round: 1, targetDir });
  check('3 Builder prompt starts with natural-language execution task', !builderPrompt.startsWith('AGENTLOOPHUB_ROLE_EXECUTION_CONTEXT') && builderPrompt.split(/\r?\n/)[0].includes('CREATE FILES NOW') && builderPrompt.includes('你是 AgentLoopHub Mini 的 Builder') && builderPrompt.includes('Machine context follows'));

  fs.mkdirSync(path.join(targetDir, 'agentloophub_evidence'), { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'agentloophub_evidence', 'round1_builder.txt'), 'evidence only\nBUILDER_FIX22_ROUND_1_SENTINEL\n', 'utf8');
  const evidenceOnlyGate = lifecycle.evaluateBuilderGate({
    builderResult: { ok: true, sentinelFound: true },
    builderOutput: 'Let me look for more context about what this repair task involves.\nBUILDER_FIX22_ROUND_1_SENTINEL',
    targetDir,
    roundId: 1,
    expectedSentinel: 'BUILDER_FIX22_ROUND_1_SENTINEL'
  });
  check('4 Builder only wrote evidence gate fails', !evidenceOnlyGate.passed && evidenceOnlyGate.failureReason.includes('BUILDER_ONLY_WROTE_EVIDENCE'));
  check('4b Builder context-seeking output fails gate', evidenceOnlyGate.failureReason.includes('BUILDER_ASKED_CLARIFICATION'));

  check('5 Builder gate fail invokes real auditor role path', main.includes('async function applyGateFailureRecovery') && main.includes("role: 'auditor'") && main.includes("phase: 'AUDITOR_FAILURE_REVIEW'") && main.includes('AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL'));

  const reviewPrompt = lifecycle.buildAuditorFailureReviewPrompt(evidenceOnlyGate, {
    roundId: 1,
    targetDir,
    expectedSentinel: 'BUILDER_FIX22_ROUND_1_SENTINEL',
    builderOutputSummary: 'Builder wrote only evidence.'
  });
  const auditorFailureReview = await providerAdapter.invokeRolePrompt(null, mockSession('auditor'), reviewPrompt, {
    role: 'auditor',
    roundId: 1,
    stageId: 'W056-FIX22-SMOKE',
    targetDir,
    cwd: targetDir,
    sentinel: 'AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL'
  });
  const parsedReview = lifecycle.parseAuditorFailureReviewOutput(auditorFailureReview.output, evidenceOnlyGate, { roundId: 1, targetDir });
  check('6 Auditor failure review produces visible auditor role output', auditorFailureReview.output.includes('AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL') && parsedReview.auditorOutputAccepted);
  check('7 Auditor repairPrompt passes forward', parsedReview.repairPromptForBuilder.includes('package.json') && parsedReview.nextAction === 'BUILDER_RETRY');

  const recovery = lifecycle.buildSupervisorRecoveryPlan(parsedReview, {
    roundId: 1,
    targetDir,
    consecutiveFailures: 1,
    maxFailures: 3
  });
  check('8 Supervisor recovery plan schedules Builder retry', recovery.decision === 'BUILDER_RETRY' && recovery.task && recovery.task.phase === 'BUILDER_RETRY');
  check('9 Retry prompt is concrete file-level task', recovery.task.prompt.includes('只做第一步') && recovery.task.prompt.includes('src/normalizeTitle.js') && recovery.task.prompt.includes('BUILDER_FIX22_RETRY_SENTINEL'));

  const blockedPlan = lifecycle.buildSupervisorRecoveryPlan(parsedReview, {
    roundId: 1,
    targetDir,
    consecutiveFailures: 3,
    maxFailures: 3
  });
  const replanRetry = lifecycle.buildBuilderRetryTask({
    failureReason: blockedPlan.task.failureReason,
    missingEvidence: blockedPlan.task.missingEvidence,
    repairPromptForBuilder: blockedPlan.task.repairPromptForBuilder
  }, {
    roundId: 1,
    targetDir,
    replanSmaller: true
  });
  check('10 RECOVERABLE_BLOCKED auto replans smaller task', blockedPlan.status === 'RECOVERABLE_BLOCKED' && blockedPlan.nextAction === 'SUPERVISOR_REPLAN_SMALLER_TASK' && replanRetry.phase === 'BUILDER_RETRY' && replanRetry.prompt.includes('RECOVERABLE_BLOCKED'));
  check('11 Only redlines require HUMAN_REQUIRED', !lifecycle.isHumanRequiredRedline(evidenceOnlyGate.failureReason) && lifecycle.isHumanRequiredRedline('modify global PATH/npm/winget registry') && lifecycle.isHumanRequiredRedline('delete important files outside project'));
  check('12 Mock/fallback cannot be final PASS', main.includes("deterministicFallbackUsed || !providerRealInvocation ? 'PARTIAL' : 'PASS'") && lifecycleSource.includes('BUILDER_USED_FALLBACK'));
  check('12b Electron target tests use node executable', evidenceSource.includes('process.versions && process.versions.electron') && evidenceSource.includes("|| 'node'"));
  check('12c Target test parser accepts common pass output', evidence.targetTestPassed(0, '13 passed, 0 failed\n', ''));

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  const r1b = await invokeMock('builder', 1, 'CONTINUE');
  const r1a = await invokeMock('auditor', 1, 'CONTINUE');
  const r1s = await invokeMock('supervisor', 1, 'CONTINUE');
  const r2b = await invokeMock('builder', 2, 'PASS');
  const r2a = await invokeMock('auditor', 2, 'PASS');
  const r2s = await invokeMock('supervisor', 2, 'PASS');
  const required = evidence.hasRequiredFiles(targetDir);
  const testResult = evidence.runTargetTests(targetDir);
  const staleRound1AuditorOutput = [
    '===== AUDITOR_RESULT_PACKET_START =====',
    'AUDIT_RESULT=FAIL',
    'ROUND_ID=001',
    '===== AUDITOR_RESULT_PACKET_END =====',
    'AUDITOR_FIX22_ROUND_1_SENTINEL'
  ].join('\n');
  const round2AuditorParseText = [
    staleRound1AuditorOutput,
    evidence.readRoleEvidence(targetDir, 'auditor', 2)
  ].join('\n');
  const parsedRound2Auditor = packetParser.parseAuditorPacket(round2AuditorParseText);
  const auditorGateFromEvidence = lifecycle.evaluateAuditorGate({
    auditorResult: { ok: false, sentinelFound: false, reason: 'sentinel not found' },
    auditorOutput: staleRound1AuditorOutput,
    expectedSentinel: 'AUDITOR_FIX22_ROUND_2_SENTINEL',
    auditResult: parsedRound2Auditor.auditResult,
    targetDir,
    roundId: 2
  });
  const staleSupervisorOutput = [
    '===== SUPERVISOR_DECISION_PACKET_START =====',
    'SUPERVISOR_DECISION=CONTINUE',
    'ROUND_ID=001',
    '===== SUPERVISOR_DECISION_PACKET_END ====='
  ].join('\n');
  const parsedRound2Supervisor = packetParser.parseSupervisorDecision([
    staleSupervisorOutput,
    evidence.readRoleEvidence(targetDir, 'supervisor', 2)
  ].join('\n'));
  check('13 TargetDir final project files exist', ['package.json', 'src\\normalizeTitle.js', 'tests\\run_all_tests.js', 'README.md', 'ROUND_LOG.md'].every(has) && required.ok);
  check('13b FIX22 role sentinels are visible', r1b.output.includes('BUILDER_FIX22_ROUND_1_SENTINEL') && r1a.output.includes('AUDITOR_FIX22_ROUND_1_SENTINEL') && r1s.output.includes('SUPERVISOR_FIX22_ROUND_1_DECISION=CONTINUE') && r2b.output.includes('BUILDER_FIX22_ROUND_2_SENTINEL') && r2a.output.includes('AUDITOR_FIX22_ROUND_2_SENTINEL') && r2s.output.includes('SUPERVISOR_FIX22_ROUND_2_DECISION=PASS'));
  check('14 Auditor parser uses last explicit AUDIT_RESULT', parsedRound2Auditor.auditResult === 'PASS');
  check('15 Auditor gate accepts current round evidence sentinel', auditorGateFromEvidence.passed && auditorGateFromEvidence.checks.roundEvidenceRead);
  check('16 Current-round evidence reader ignores old round sentinel', !lifecycle.sentinelInTargetDir(targetDir, 'AUDITOR_FIX22_ROUND_1_SENTINEL', 2, 'auditor'));
  check('17 Supervisor parser uses current round decision evidence', parsedRound2Supervisor.decision === 'PASS');
  check('18 node tests\\run_all_tests.js PASS', testResult.passed && testResult.cwd === targetDir);

  console.log('\nTarget test output:\n' + testResult.stdout + testResult.stderr);
  console.log(`TOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
  if (failed > 0) process.exit(1);
})().catch((error) => {
  console.error(error && error.stack || error);
  process.exit(1);
});
