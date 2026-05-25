const crypto = require('crypto');
const { v4: uuidv4 } = (() => {
  try { return require('uuid'); } catch (_) { return { v4: () => `${Date.now()}-${Math.random().toString(36).slice(2,10)}` }; }
})();

function nowIso() { return new Date().toISOString(); }

const approvals = new Map();

const REQUIRED_PHRASE = 'I-EXPLICITLY-APPROVE-REAL-CLI-SPAWN-FOR-AGENTLOOP-MINI';

function hashPhrase(phrase) {
  return crypto.createHash('sha256').update(String(phrase || '')).digest('hex').slice(0, 16);
}

function createApproval({ providerId, role, scope = 'role_once', ttlSeconds = 3600, userPhrase = '' }) {
  const id = `approval-${uuidv4().slice(0, 8)}`;
  const phraseHash = hashPhrase(REQUIRED_PHRASE);
  const providedHash = hashPhrase(userPhrase);
  const phraseMatched = phraseHash === providedHash;

  const approval = {
    approvalId: id,
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    ttlSeconds,
    scope,
    providerId,
    role,
    allowedAction: 'real_cli_spawn_dry_run_only',
    exactApprovalPhraseRequired: REQUIRED_PHRASE,
    userApprovalPhraseProvided: Boolean(userPhrase),
    phraseMatched,
    approvalValid: phraseMatched,
    approvalExpired: false,
    approvalConsumed: false,
    approvalRevoked: false,
    dryRunOnly: true,
    wouldArm: phraseMatched,
    actuallyArmed: false,
    wouldEnableRealCli: false,
    actuallyEnabledRealCli: false,
    wouldSpawn: false,
    actuallySpawned: false,
    reason: phraseMatched ? 'PHRASE_MATCHED_DRY_RUN_ONLY' : 'PHRASE_MISMATCH',
    auditEventWritten: false
  };

  approvals.set(id, approval);
  return approval;
}

function validateApproval(approvalId, context = {}) {
  const approval = approvals.get(approvalId);
  if (!approval) {
    return { valid: false, reason: 'APPROVAL_NOT_FOUND', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  if (approval.approvalRevoked) {
    return { valid: false, reason: 'APPROVAL_REVOKED', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  if (approval.approvalConsumed) {
    return { valid: false, reason: 'APPROVAL_ALREADY_CONSUMED', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  if (new Date() > new Date(approval.expiresAt)) {
    approval.approvalExpired = true;
    return { valid: false, reason: 'APPROVAL_EXPIRED', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  if (context.providerId && approval.providerId !== context.providerId) {
    return { valid: false, reason: 'PROVIDER_MISMATCH', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  if (context.role && approval.role !== context.role) {
    return { valid: false, reason: 'ROLE_MISMATCH', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  if (context.requiredScope && approval.scope !== context.requiredScope) {
    return { valid: false, reason: 'SCOPE_MISMATCH', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  if (!approval.phraseMatched) {
    return { valid: false, reason: 'PHRASE_MISMATCH', wouldArm: false, actuallyArmed: false, wouldSpawn: false, actuallySpawned: false };
  }

  return {
    valid: true,
    reason: 'APPROVAL_VALID_DRY_RUN_ONLY',
    wouldArm: true,
    actuallyArmed: false,
    wouldSpawn: false,
    actuallySpawned: false,
    dryRunOnly: true
  };
}

function consumeApproval(approvalId) {
  const approval = approvals.get(approvalId);
  if (!approval) return null;
  approval.approvalConsumed = true;
  return approval;
}

function revokeApproval(approvalId) {
  const approval = approvals.get(approvalId);
  if (!approval) return null;
  approval.approvalRevoked = true;
  return approval;
}

function buildApprovalAuditEvent(approval) {
  if (!approval) return null;
  return {
    event: 'manual_approval_protocol_dry_run',
    approvalId: approval.approvalId,
    createdAt: approval.createdAt,
    expiresAt: approval.expiresAt,
    ttlSeconds: approval.ttlSeconds,
    scope: approval.scope,
    providerId: approval.providerId,
    role: approval.role,
    phraseMatched: approval.phraseMatched,
    approvalValid: approval.approvalValid,
    approvalExpired: approval.approvalExpired,
    approvalRevoked: approval.approvalRevoked,
    approvalConsumed: approval.approvalConsumed,
    dryRunOnly: approval.dryRunOnly,
    wouldArm: approval.wouldArm,
    actuallyArmed: approval.actuallyArmed,
    wouldEnableRealCli: approval.wouldEnableRealCli,
    actuallyEnabledRealCli: approval.actuallyEnabledRealCli,
    wouldSpawn: approval.wouldSpawn,
    actuallySpawned: approval.actuallySpawned,
    reason: approval.reason,
    phraseRedacted: hashPhrase(approval.exactApprovalPhraseRequired),
    timestamp: nowIso()
  };
}

function getApprovalSummary() {
  return {
    requiredPhrase: REQUIRED_PHRASE,
    phraseRedacted: hashPhrase(REQUIRED_PHRASE),
    totalApprovals: approvals.size,
    activeApprovals: Array.from(approvals.values()).filter((a) => !a.approvalExpired && !a.approvalRevoked && !a.approvalConsumed).length,
    dryRunOnly: true,
    actuallyArmed: false,
    actuallyEnabledRealCli: false
  };
}

module.exports = {
  REQUIRED_PHRASE,
  createApproval,
  validateApproval,
  consumeApproval,
  revokeApproval,
  buildApprovalAuditEvent,
  getApprovalSummary,
  hashPhrase
};
