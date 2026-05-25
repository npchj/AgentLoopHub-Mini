const crypto = require('crypto');

const EXPECTED_APPROVAL_HASH = 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95';

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex'); }
function shortHash(text) { return sha256(text).slice(0, 16); }

let oneShotApproval = null;

function createOneShotApproval({ providedHash, providerId, role, scope, ttlSeconds }) {
  const hashMatched = providedHash === EXPECTED_APPROVAL_HASH;
  const validScope = scope === 'one-round';
  const validProvider = providerId === 'opencode';
  const validRole = role === 'builder';
  const validTtl = ttlSeconds === 600;

  const approval = {
    approvalId: `w033-${nowIso().replace(/[:.]/g, '-')}-${shortHash(providedHash)}`,
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + (ttlSeconds || 600) * 1000).toISOString(),
    ttlSeconds: ttlSeconds || 600,
    scope,
    providerId,
    role,
    hashMatched,
    validScope,
    validProvider,
    validRole,
    validTtl,
    approvalPlainTextStored: false,
    approvalHashRecorded: shortHash(providedHash),
    approvalExpired: false,
    approvalRevoked: false,
    approvalConsumed: false,
    approvalReused: false,
    approvalValidForThisStageOnly: true,
    customBlocked: true,
    infiniteLoopDisabled: true,
    auditorRealCliBlocked: true,
    otherProvidersBlocked: true,
    reason: ''
  };

  if (!hashMatched) {
    approval.reason = 'BLOCKED_APPROVAL_HASH_MISMATCH';
  } else if (!validScope) {
    approval.reason = 'BLOCKED_APPROVAL_INVALID_SCOPE';
  } else if (!validProvider) {
    approval.reason = 'BLOCKED_APPROVAL_INVALID_PROVIDER';
  } else if (!validRole) {
    approval.reason = 'BLOCKED_APPROVAL_INVALID_ROLE';
  } else if (!validTtl) {
    approval.reason = 'BLOCKED_APPROVAL_INVALID_TTL';
  } else {
    approval.reason = 'APPROVAL_VALID';
  }

  oneShotApproval = approval;
  return approval;
}

function validateApproval() {
  if (!oneShotApproval) {
    return {
      valid: false,
      reason: 'BLOCKED_APPROVAL_NOT_CREATED',
      details: { approvalExists: false }
    };
  }

  const a = oneShotApproval;

  if (a.approvalRevoked) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_REVOKED', details: { revoked: true } };
  }

  if (a.approvalConsumed) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_ALREADY_CONSUMED', details: { consumed: true } };
  }

  if (a.approvalReused) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_REUSED', details: { reused: true } };
  }

  if (new Date() > new Date(a.expiresAt)) {
    a.approvalExpired = true;
    return { valid: false, reason: 'BLOCKED_APPROVAL_EXPIRED', details: { expired: true } };
  }

  if (!a.hashMatched) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_HASH_MISMATCH', details: { hashMatched: false } };
  }

  if (!a.validScope) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_INVALID_SCOPE', details: { scope: a.scope } };
  }

  if (!a.validProvider) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_INVALID_PROVIDER', details: { providerId: a.providerId } };
  }

  if (!a.validRole) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_INVALID_ROLE', details: { role: a.role } };
  }

  if (!a.validTtl) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_INVALID_TTL', details: { ttlSeconds: a.ttlSeconds } };
  }

  if (!a.customBlocked) {
    return { valid: false, reason: 'BLOCKED_CUSTOM_NOT_BLOCKED', details: {} };
  }

  if (!a.infiniteLoopDisabled) {
    return { valid: false, reason: 'BLOCKED_INFINITE_LOOP_NOT_DISABLED', details: {} };
  }

  if (!a.auditorRealCliBlocked) {
    return { valid: false, reason: 'BLOCKED_AUDITOR_NOT_BLOCKED', details: {} };
  }

  if (!a.otherProvidersBlocked) {
    return { valid: false, reason: 'BLOCKED_OTHER_PROVIDERS_NOT_BLOCKED', details: {} };
  }

  return {
    valid: true,
    reason: 'APPROVAL_VALID_FOR_ONE_SHOT',
    details: {
      providerId: a.providerId,
      role: a.role,
      scope: a.scope,
      ttlSeconds: a.ttlSeconds,
      hashMatched: true,
      approvalHash: a.approvalHashRecorded,
      approvalPlainTextStored: false
    }
  };
}

function consumeApproval() {
  if (!oneShotApproval) return null;
  oneShotApproval.approvalConsumed = true;
  return oneShotApproval;
}

function revokeApproval() {
  if (!oneShotApproval) return null;
  oneShotApproval.approvalRevoked = true;
  return oneShotApproval;
}

function getApproval() {
  return oneShotApproval;
}

function resetApproval() {
  oneShotApproval = null;
}

function buildApprovalAuditEntry() {
  if (!oneShotApproval) return null;
  const a = oneShotApproval;
  return {
    approvalId: a.approvalId,
    createdAt: a.createdAt,
    expiresAt: a.expiresAt,
    ttlSeconds: a.ttlSeconds,
    scope: a.scope,
    providerId: a.providerId,
    role: a.role,
    hashMatched: a.hashMatched,
    approvalHashRecorded: a.approvalHashRecorded,
    approvalPlainTextStored: false,
    approvalExpired: a.approvalExpired,
    approvalRevoked: a.approvalRevoked,
    approvalConsumed: a.approvalConsumed,
    approvalReused: a.approvalReused,
    approvalValidForThisStageOnly: a.approvalValidForThisStageOnly,
    customBlocked: a.customBlocked,
    infiniteLoopDisabled: a.infiniteLoopDisabled,
    auditorRealCliBlocked: a.auditorRealCliBlocked,
    otherProvidersBlocked: a.otherProvidersBlocked,
    reason: a.reason
  };
}

module.exports = {
  EXPECTED_APPROVAL_HASH,
  createOneShotApproval,
  validateApproval,
  consumeApproval,
  revokeApproval,
  getApproval,
  resetApproval,
  buildApprovalAuditEntry,
  sha256,
  shortHash
};
