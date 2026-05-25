const internalMockRunner = require('./internalMockRunner');
const fix19TargetEvidence = require('./fix19TargetEvidence');

function providerIdFromSession(session) {
  return session && (session.providerId || session.provider) || 'mock';
}

function invokeRealPrompt(providerDoctor, session, inputText, options) {
  return providerDoctor.invokePrompt({
    providerId: providerIdFromSession(session),
    commandPath: session.commandPath || session.command,
    supportsPromptMode: true
  }, inputText, options || {});
}

function invokeMockPrompt(_providerDoctor, session, inputText, options = {}) {
  const role = options.role || session && session.role || 'builder';
  const roundId = options.roundId || 1;
  const stageId = options.stageId || 'P0-S001';
  const sentinel = options.sentinel || '';
  const decision = options.decision || 'PASS';
  const targetDir = fix19TargetEvidence.normalizeTargetDir(options.targetDir || options.cwd || '');
  let output;

  if (targetDir && options.enableFix19Evidence !== false) {
    if (role === 'builder') {
      const work = fix19TargetEvidence.writeBuilderRound(targetDir, roundId);
      output = [
        '===== BUILDER_RESULT_PACKET_START =====',
        `ROUND_ID=${String(roundId).padStart(3, '0')}`,
        `STAGE_ID=${stageId || 'P0-S001'}`,
        'WINDOW_ID=FIX19-INTERNAL-MOCK-BUILDER',
        'STAGE_GOAL=Create visible targetDir file evidence for normalizeTitle.',
        `TARGET_DIR=${targetDir}`,
        `FILES_CHANGED=${work.filesChanged.join('; ')}`,
        'COMMANDS_RUN=mock role wrote files with cwd=targetDir',
        'TESTS_RUN=prepared node tests\\run_all_tests.js',
        'TEST_RESULTS=ROUND_1_EXPECTS_AUDITOR_BOUNDARY_CHECK',
        'COMPLETION_STATUS=FIX19_TARGET_DIR_BUILDER_DONE',
        'NEXT_STAGE_RECOMMENDATION=Auditor must inspect targetDir files and run tests.',
        '===== BUILDER_RESULT_PACKET_END =====',
        '',
        '===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_START =====',
        `targetDir=${targetDir}`,
        `round=${roundId}`,
        'Builder created or updated package.json, src/normalizeTitle.js, tests/run_all_tests.js, README.md, and ROUND_LOG.md inside targetDir.',
        '===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_END =====',
        '',
        '===== HANDOFF_PACKET_START =====',
        `targetDir=${targetDir}`,
        'Next role must inspect the exact targetDir and must not fall back to C:\\MINICS.',
        '===== HANDOFF_PACKET_END =====',
        ''
      ].join('\r\n');
    } else if (role === 'auditor') {
      if (String(inputText || '').includes('AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL') || String(inputText || '').includes('AUDITOR_FAILURE_REVIEW')) {
        output = [
          'AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL',
          'failureReason=mock auditor reviewed Builder gate failure',
          'missingEvidence=package.json, src\\normalizeTitle.js, tests\\run_all_tests.js, README.md, ROUND_LOG.md',
          `repairPromptForBuilder=只做第一步：在 targetDir 创建或补齐 package.json、src/normalizeTitle.js、tests/run_all_tests.js、README.md、ROUND_LOG.md 和 agentloophub_evidence/round${roundId}_builder.txt。不要审查，不要解释，不要找上下文，直接写文件。完成后输出 BUILDER_FIX22_RETRY_SENTINEL 和 BUILDER_FIX22_ROUND_${roundId}_SENTINEL。`,
          'nextAction=BUILDER_RETRY',
          ''
        ].join('\r\n');
      } else {
        const testResult = fix19TargetEvidence.writeAuditorRound(targetDir, roundId);
        const auditResult = Number(roundId || 1) >= 2 && testResult.passed ? 'PASS' : 'PARTIAL';
        output = [
          '===== AUDITOR_RESULT_PACKET_START =====',
          `AUDIT_RESULT=${auditResult}`,
          `ROUND_ID=${String(roundId).padStart(3, '0')}`,
          `STAGE_ID=${stageId || 'P0-S001'}`,
          'WINDOW_ID=FIX19-INTERNAL-MOCK-AUDITOR',
          `TARGET_DIR=${targetDir}`,
          `EXECUTION_SUMMARY=Auditor reviewed targetDir files and ran ${testResult.command}.`,
          `VERIFIED_ITEMS=cwd=${testResult.cwd}; exitCode=${testResult.exitCode}`,
          auditResult === 'PASS'
            ? 'MISSING_ITEMS=none'
            : 'MISSING_ITEMS=Round 1 boundary issue found: full-width spaces and em dash runs are not yet normalized correctly.',
          `RISKS=${auditResult === 'PASS' ? 'No targetDir file evidence risk after tests passed.' : 'Needs round 2 fix before PASS.'}`,
          `DECISION_REASON=${auditResult === 'PASS' ? 'Tests passed inside targetDir.' : 'Concrete boundary gap remains in targetDir implementation.'}`,
          'NEXT_ACTION=Supervisor should continue after round 1 and pass only after round 2 tests pass.',
          'NEXT_BUILDER_PROMPT=Continue in the same targetDir and fix normalizeTitle boundary normalization.',
          `NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE=targetDir=${targetDir}; testsExitCode=${testResult.exitCode}`,
          `HANDOFF_PACKET=targetDir=${targetDir}; testCommand=${testResult.command}`,
          '===== AUDITOR_RESULT_PACKET_END =====',
          '',
          '## Test Output',
          '```text',
          (testResult.stdout + testResult.stderr).trim(),
          '```',
          ''
        ].join('\r\n');
      }
    } else if (role === 'supervisor') {
      const testResult = fix19TargetEvidence.runTargetTests(targetDir);
      const expected = Number(roundId || 1) < 2 ? 'CONTINUE' : (testResult.passed ? decision : 'PARTIAL_TARGET_DIR_NO_EVIDENCE');
      fix19TargetEvidence.writeSupervisorRound(targetDir, roundId, expected);
      output = [
        '===== SUPERVISOR_DECISION_PACKET_START =====',
        `SUPERVISOR_DECISION=${expected}`,
        `ROUND_ID=${String(roundId).padStart(3, '0')}`,
        `STAGE_ID=${stageId || 'P0-S001'}`,
        'WINDOW_ID=FIX19-INTERNAL-MOCK-SUPERVISOR',
        `TARGET_DIR=${targetDir}`,
        `DECISION_REASON=${expected === 'PASS' ? 'TargetDir file evidence and tests passed.' : expected === 'CONTINUE' ? 'Round 1 must continue.' : 'TargetDir evidence or tests are missing.'}`,
        `NEXT_ACTION=${expected === 'CONTINUE' ? 'Continue to round 2 in the same targetDir.' : 'Stop bounded loop.'}`,
        '===== SUPERVISOR_DECISION_PACKET_END =====',
        ''
      ].join('\r\n');
    }
    if (sentinel && !output.includes(sentinel)) {
      output += `${sentinel}\r\n`;
    }
    fix19TargetEvidence.writeRoleEvidence(targetDir, role, roundId, output, {
      cwd: targetDir
    });
  } else if (role === 'auditor') {
    output = internalMockRunner.createMockAuditorOutput(roundId, stageId);
  } else if (role === 'supervisor') {
    output = internalMockRunner.createMockSupervisorOutput(roundId, stageId, decision);
  } else {
    output = internalMockRunner.createMockBuilderOutput(roundId, stageId);
  }

  if (sentinel && !output.includes(sentinel)) {
    output += `${sentinel}\r\n`;
  }

  return Promise.resolve({
    ok: true,
    providerId: providerIdFromSession(session),
    commandPath: '',
    args: [],
    command: '[internal mock prompt]',
    stdout: output,
    stderr: '',
    output,
    exitCode: 0,
    timeout: false,
    killedAfterOutput: false,
    sentinelFound: sentinel ? output.includes(sentinel) : true,
    whyFailed: ''
  });
}

function invokeRolePrompt(providerDoctor, session, inputText, options = {}) {
  const providerId = providerIdFromSession(session).toLowerCase();
  if (providerId === 'mock' || session && session.mode === 'mock_session') {
    return invokeMockPrompt(providerDoctor, session, inputText, options);
  }
  return invokeRealPrompt(providerDoctor, session, inputText, options);
}

module.exports = {
  invokeRealPrompt,
  invokeMockPrompt,
  invokeRolePrompt,
  providerIdFromSession,
  supportedAdapters: ['opencode', 'claude', 'codex', 'gemini', 'agy', 'goose', 'aider', 'mock', 'custom']
};
