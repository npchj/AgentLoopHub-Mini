const { v4: uuidv4 } = (() => {
  try { return require('uuid'); } catch (_) { return { v4: () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` }; }
})();

function padRound(roundId) {
  return String(roundId || 1).padStart(3, '0');
}

function nowIso() {
  return new Date().toISOString();
}

function createMockBuilderOutput(roundId, stageId) {
  const label = padRound(roundId);
  return [
    '===== BUILDER_RESULT_PACKET_START =====',
    `ROUND_ID=${label}`,
    `STAGE_ID=${stageId || 'P0-S001'}`,
    'WINDOW_ID=MOCK-INTERNAL-BUILDER',
    'STAGE_GOAL=Mock builder internal runner test',
    'FILES_CHANGED=mock only (internal runner)',
    'COMMANDS_RUN=internal_mock_runner.js',
    'TESTS_RUN=mock (internal)',
    'TEST_RESULTS=PASS',
    'COMPLETION_STATUS=INTERNAL_MOCK_DONE',
    'NEXT_STAGE_RECOMMENDATION=Continue implementation per project plan.',
    '===== BUILDER_RESULT_PACKET_END =====',
    '',
    '===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_START =====',
    'Internal mock builder completed without external node process.',
    `Mock runner mode: internal. Session: ${uuidv4()}.`,
    '===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_END =====',
    '',
    '===== HANDOFF_PACKET_START =====',
    'Internal mock handoff for next audit stage.',
    '===== HANDOFF_PACKET_END =====',
    ''
  ].join('\r\n');
}

function createMockAuditorOutput(roundId, stageId) {
  const label = padRound(roundId);
  return [
    '===== AUDITOR_RESULT_PACKET_START =====',
    'AUDIT_RESULT=PASS',
    `ROUND_ID=${label}`,
    `STAGE_ID=${stageId || 'P0-S001'}`,
    'WINDOW_ID=MOCK-INTERNAL-AUDITOR',
    'EXECUTION_SUMMARY=Internal mock auditor verified builder output.',
    'VERIFIED_ITEMS=Internal mock builder packet parsed and verified.',
    'MISSING_ITEMS=Real CLI integration not enabled in this stage.',
    'RISKS=Remaining audit vulns in Forge/rebuild tooling (25 total).',
    'DECISION_REASON=Internal mock runner produced valid builder packet.',
    'NEXT_ACTION=Continue to next bounded implementation stage.',
    'NEXT_BUILDER_PROMPT=Implement next stage per project plan.',
    'NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE=Internal mock round completed.',
    'HANDOFF_PACKET=Continue from AgentLoopHub Mini internal mock runner.',
    '===== AUDITOR_RESULT_PACKET_END =====',
    ''
  ].join('\r\n');
}

function createMockSupervisorOutput(roundId, stageId, decision) {
  const label = padRound(roundId);
  const normalizedDecision = String(decision || 'PASS').toUpperCase();
  return [
    '===== SUPERVISOR_DECISION_PACKET_START =====',
    `SUPERVISOR_DECISION=${normalizedDecision}`,
    `ROUND_ID=${label}`,
    `STAGE_ID=${stageId || 'P0-S001'}`,
    'WINDOW_ID=MOCK-INTERNAL-SUPERVISOR',
    'DECISION_REASON=Builder and Auditor outputs were received through the loop orchestrator.',
    normalizedDecision === 'CONTINUE'
      ? 'NEXT_ACTION=Continue to the next bounded round.'
      : 'NEXT_ACTION=Stop this bounded loop after the current round.',
    '===== SUPERVISOR_DECISION_PACKET_END =====',
    ''
  ].join('\r\n');
}

function chunkText(text, maxChunkSize = 256) {
  const chunks = [];
  let remaining = text;
  while (remaining.length > 0) {
    const end = Math.min(maxChunkSize, remaining.length);
    let cut = end;
    if (end < remaining.length) {
      const lastNewline = remaining.lastIndexOf('\n', end);
      if (lastNewline > end - maxChunkSize / 2) {
        cut = lastNewline + 1;
      }
    }
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut);
  }
  return chunks;
}

function runInternalMockRole(sender, role, outputText, outputBuffers, chunkDelayMs = 5) {
  return new Promise((resolve) => {
    const roleLabel = role === 'builder' ? 'Builder' : 'Auditor';
    const chunks = chunkText(outputText);
    let index = 0;

    function sendNext() {
      if (index >= chunks.length) {
        const exitLine = `\r\n[internal ${roleLabel.toLowerCase()} mock completed]\r\n`;
        sender.send('terminal:data', role, exitLine);
        if (outputBuffers && outputBuffers[role] !== undefined) {
          outputBuffers[role] += exitLine;
        }
        resolve({ exitCode: 0, signal: null });
        return;
      }
      const chunk = chunks[index];
      sender.send('terminal:data', role, chunk);
      if (outputBuffers && outputBuffers[role] !== undefined) {
        outputBuffers[role] += chunk;
      }
      index++;
      if (index < chunks.length) {
        setTimeout(sendNext, chunkDelayMs);
      } else {
        sendNext();
      }
    }

    sendNext();
  });
}

async function runInternalMockRound(sender, roundId, stageId, stateManager, outputBuffers) {
  const timestamp = nowIso();
  const builderOutput = createMockBuilderOutput(roundId, stageId);
  const auditorOutput = createMockAuditorOutput(roundId, stageId);

  const builderPromise = runInternalMockRole(sender, 'builder', builderOutput, outputBuffers);
  await builderPromise;

  const auditorPromise = runInternalMockRole(sender, 'auditor', auditorOutput, outputBuffers);
  await auditorPromise;

  const mockStatePatch = {
    mock_runner_mode: 'internal',
    packaged_mock_uses_path_node: false,
    internal_mock_runner_enabled: true,
    last_mock_runner_result: 'PASS',
    last_mock_runner_checked_at: timestamp,
    fresh_mock_context_each_round: true,
    mock_session_id: uuidv4()
  };

  stateManager.updateState(mockStatePatch);

  return {
    builderOutput,
    auditorOutput,
    mockRunnerMode: 'internal',
    packagedMockUsesPathNode: false
  };
}

module.exports = {
  createMockBuilderOutput,
  createMockAuditorOutput,
  createMockSupervisorOutput,
  runInternalMockRole,
  runInternalMockRound,
  chunkText
};
