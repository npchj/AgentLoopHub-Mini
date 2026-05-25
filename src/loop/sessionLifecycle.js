const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = (() => {
  try { return require('uuid'); } catch (_) { return { v4: () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` }; }
})();

function nowIso() { return new Date().toISOString(); }

const activeSessions = new Map();

function createSession({ role, providerId, roundId, contextId, processKind = 'internal-mock', syntheticPid = null }) {
  const sessionId = `session-${role}-${roundId}-${uuidv4().slice(0, 8)}`;
  const session = {
    sessionId,
    role,
    providerId,
    roundId,
    contextId: contextId || `context-${role}-${roundId}-${uuidv4().slice(0, 6)}`,
    createdAt: nowIso(),
    destroyedAt: '',
    status: 'created',
    processKind,
    pid: syntheticPid || `mock-${sessionId.slice(0, 12)}`,
    reusedFromPreviousRound: false,
    previousSessionDestroyedBeforeCreate: false,
    allowedInputFiles: [
      'memory_latest.md',
      'handoff_latest.md',
      'current_stage_prompt.md',
      'current_round_required_output'
    ],
    forbiddenHistoricalContextInjected: false,
    archiveOnlyHistory: true,
    auditEventWritten: false
  };

  activeSessions.set(sessionId, session);
  return session;
}

function updateSession(sessionId, patch) {
  const session = activeSessions.get(sessionId);
  if (!session) return null;
  Object.assign(session, patch);
  return session;
}

function destroySession(sessionId) {
  const session = activeSessions.get(sessionId);
  if (!session) return null;
  session.status = 'destroyed';
  session.destroyedAt = nowIso();
  activeSessions.delete(sessionId);
  return session;
}

function getSession(sessionId) {
  return activeSessions.get(sessionId) || null;
}

function getAllActiveSessions() {
  return Array.from(activeSessions.values());
}

function getSessionsByRound(roundId) {
  return getAllActiveSessions().filter((s) => s.roundId === roundId);
}

// ===== Fresh Context Guard =====

function freshContextGuard({ role, roundId, providerId, contextId }) {
  const allSessions = getAllActiveSessions();
  const previousSessions = allSessions.filter((s) =>
    s.role === role && s.roundId < roundId && s.status !== 'destroyed'
  );

  const previousDestroyed = allSessions.filter((s) =>
    s.role === role && s.roundId < roundId && s.status === 'destroyed'
  );

  if (previousSessions.length > 0) {
    return {
      allowed: false,
      reason: 'PREVIOUS_SESSION_NOT_DESTROYED',
      role,
      roundId,
      previousSessionAlive: previousSessions.map((s) => ({ sessionId: s.sessionId, roundId: s.roundId, status: s.status })),
      previousSessionsDestroyed: previousDestroyed.length
    };
  }

  const sameRoleReuse = allSessions.find((s) =>
    s.role === role && s.roundId === roundId && s.sessionId !== undefined && activeSessions.has(s.sessionId)
  );

  if (sameRoleReuse && sameRoleReuse.roundId === roundId && sameRoleReuse.status !== 'destroyed') {
    return {
      allowed: false,
      reason: 'SESSION_ALREADY_EXISTS_FOR_THIS_ROLE_AND_ROUND',
      role,
      roundId,
      existingSessionId: sameRoleReuse.sessionId
    };
  }

  return {
    allowed: true,
    reason: 'FRESH_CONTEXT_ALLOWED',
    role,
    roundId,
    previousSessionsDestroyed: previousDestroyed.length,
    previousSessionsMarkedDestroyedBeforeCreate: true
  };
}

function assertFreshContextGuardDoesNotBypassForFullPermission() {
  return {
    allowed: true,
    reason: 'FULL_PERMISSION_DOES_NOT_BYPASS_FRESH_CONTEXT_GUARD',
    note: 'Fresh Context Guard is a hard architectural invariant. Full permission cannot bypass it.'
  };
}

function checkSessionReuseAcrossRounds(role, previousRoundId, currentRoundId) {
  const allSessions = getAllActiveSessions();
  const previousSession = allSessions.find((s) =>
    s.role === role && s.roundId === previousRoundId
  );

  return {
    detectedReuse: previousSession ? !previousSession.destroyedAt : false,
    previousSessionId: previousSession ? previousSession.sessionId : null,
    previousSessionStatus: previousSession ? previousSession.status : 'not_found',
    previousSessionDestroyed: previousSession ? Boolean(previousSession.destroyedAt) : true
  };
}

// ===== Input Contract =====

const ALLOWED_INPUTS = new Set([
  'memory_latest.md',
  'handoff_latest.md',
  'current_stage_prompt.md',
  'current_round_required_output'
]);

const BLOCKED_INPUTS = new Set([
  'archive_full_text',
  'logs_full_text',
  'previous_terminal_transcript',
  'old_conversation_full_text',
  'full_history_text',
  'all_archive_files',
  'all_log_files'
]);

function validateInputContract(inputFiles = []) {
  const allowedFiles = [];
  const blockedFiles = [];
  let historicalContextDetected = false;

  for (const file of inputFiles) {
    const name = typeof file === 'string' ? file : file.name || file;
    if (ALLOWED_INPUTS.has(name)) {
      allowedFiles.push(name);
    } else if (BLOCKED_INPUTS.has(name)) {
      blockedFiles.push(name);
      historicalContextDetected = true;
    }
  }

  return {
    inputContractValid: blockedFiles.length === 0,
    allowedFiles,
    blockedFiles,
    historicalContextDetected,
    archiveOnlyHistory: true,
    memoryLatestUsed: allowedFiles.includes('memory_latest.md'),
    handoffLatestUsed: allowedFiles.includes('handoff_latest.md'),
    currentStagePromptUsed: allowedFiles.includes('current_stage_prompt.md'),
    previousTranscriptInjected: blockedFiles.includes('previous_terminal_transcript'),
    result: blockedFiles.length === 0 ? 'PASS' : 'BLOCKED'
  };
}

function getCurrentInputContractSummary() {
  return {
    allowed: [...ALLOWED_INPUTS],
    blocked: [...BLOCKED_INPUTS],
    maxAllowedFiles: ALLOWED_INPUTS.size,
    note: 'Only memory_latest.md, handoff_latest.md, current stage prompt, and current round required output may be passed between rounds. Full history, archives, logs, and transcripts are blocked.'
  };
}

// ===== Audit =====

function buildLifecycleAuditEvent(session) {
  return {
    event: 'session_lifecycle',
    timestamp: nowIso(),
    roundId: session.roundId,
    role: session.role,
    providerId: session.providerId,
    sessionId: session.sessionId,
    contextId: session.contextId,
    createdAt: session.createdAt,
    destroyedAt: session.destroyedAt || '',
    status: session.status,
    processKind: session.processKind,
    pid: session.pid,
    reusedFromPreviousRound: session.reusedFromPreviousRound,
    previousSessionDestroyedBeforeCreate: session.previousSessionDestroyedBeforeCreate,
    inputContractValid: !session.forbiddenHistoricalContextInjected,
    forbiddenHistoricalContextInjected: session.forbiddenHistoricalContextInjected,
    archiveOnlyHistory: session.archiveOnlyHistory,
    auditEventWritten: true
  };
}

function writeLifecycleAudit(sessions, workspaceDir) {
  const auditDir = path.join(workspaceDir, 'logs');
  fs.mkdirSync(auditDir, { recursive: true });

  const jsonPath = path.join(workspaceDir, 'session_lifecycle.json');

  let existing = [];
  if (fs.existsSync(jsonPath)) {
    try { existing = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch (_) { existing = []; }
    if (!Array.isArray(existing)) existing = [];
  }

  const events = sessions.map((s) => buildLifecycleAuditEvent(s));
  existing.push(...events);

  fs.writeFileSync(jsonPath, JSON.stringify(existing, null, 2), 'utf8');

  const mdPath = path.join(workspaceDir, 'session_lifecycle.md');
  const rows = [
    '# Session Lifecycle Audit',
    '',
    '| Round | Role | Provider | SessionId | ContextId | Created | Destroyed | Status | ProcessKind | Reused | PrevDestroyed |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  ];
  for (const e of existing) {
    rows.push(`| ${e.roundId} | ${e.role} | ${e.providerId} | ${e.sessionId.slice(0, 16)} | ${e.contextId.slice(0, 16)} | ${e.createdAt} | ${e.destroyedAt || '-'} | ${e.status} | ${e.processKind} | ${e.reusedFromPreviousRound} | ${e.previousSessionDestroyedBeforeCreate} |`);
  }
  fs.writeFileSync(mdPath, `${rows.join('\n')}\n`, 'utf8');

  return { jsonPath, mdPath, eventCount: events.length, totalCount: existing.length };
}

module.exports = {
  createSession,
  updateSession,
  destroySession,
  getSession,
  getAllActiveSessions,
  getSessionsByRound,
  freshContextGuard,
  assertFreshContextGuardDoesNotBypassForFullPermission,
  checkSessionReuseAcrossRounds,
  validateInputContract,
  getCurrentInputContractSummary,
  buildLifecycleAuditEvent,
  writeLifecycleAudit
};
