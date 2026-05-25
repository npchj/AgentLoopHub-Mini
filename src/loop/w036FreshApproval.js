const crypto = require('crypto');

const W036_EXPECTED_APPROVAL_HASH = '5b77a63378084be6c1f73d883a0a49c8d9f90da74af4ec59ce35d1174b988877';
const W036_APPROVAL_SHORT_HASH = '5b77a63378084be6';

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex'); }
function shortHash(text) { return sha256(text).slice(0, 16); }

let w036Approval = null;

function createW036Approval(providedHash) {
  const hashMatched = providedHash === W036_EXPECTED_APPROVAL_HASH;

  w036Approval = {
    approvalId: 'w036-' + nowIso().replace(/[:.]/g, '-'),
    stage: 'W036',
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + 600 * 1000).toISOString(),
    ttlSeconds: 600,
    providerId: 'opencode',
    role: 'builder',
    scope: 'one-round',
    hashMatched,
    approvalHashRecorded: hashMatched ? W036_APPROVAL_SHORT_HASH : shortHash(providedHash),
    approvalPlainTextStored: false,
    approvalExpired: false,
    approvalRevoked: false,
    approvalConsumed: false,
    approvalReused: false,
    freshForW036Only: true,
    notW033Approval: true,
    w033ApprovalRemainsConsumed: true,
    customBlocked: true,
    infiniteLoopDisabled: true,
    auditorRealCliBlocked: true,
    otherProvidersBlocked: true,
    reason: hashMatched ? 'W036_APPROVAL_VALID' : 'W036_APPROVAL_HASH_MISMATCH'
  };

  return w036Approval;
}

function validateW036Approval() {
  if (!w036Approval) {
    return { valid: false, reason: 'BLOCKED_W036_APPROVAL_NOT_CREATED' };
  }

  const a = w036Approval;

  if (a.approvalRevoked) return { valid: false, reason: 'BLOCKED_W036_APPROVAL_REVOKED' };
  if (a.approvalConsumed) return { valid: false, reason: 'BLOCKED_W036_APPROVAL_ALREADY_CONSUMED' };
  if (a.approvalReused) return { valid: false, reason: 'BLOCKED_W036_APPROVAL_REUSED' };
  if (new Date() > new Date(a.expiresAt)) {
    a.approvalExpired = true;
    return { valid: false, reason: 'BLOCKED_W036_APPROVAL_EXPIRED' };
  }
  if (!a.hashMatched) return { valid: false, reason: 'BLOCKED_W036_APPROVAL_HASH_MISMATCH' };
  if (a.providerId !== 'opencode') return { valid: false, reason: 'BLOCKED_W036_INVALID_PROVIDER' };
  if (a.role !== 'builder') return { valid: false, reason: 'BLOCKED_W036_INVALID_ROLE' };
  if (a.scope !== 'one-round') return { valid: false, reason: 'BLOCKED_W036_INVALID_SCOPE' };
  if (a.ttlSeconds !== 600) return { valid: false, reason: 'BLOCKED_W036_INVALID_TTL' };
  if (!a.customBlocked) return { valid: false, reason: 'BLOCKED_W036_CUSTOM_NOT_BLOCKED' };
  if (!a.infiniteLoopDisabled) return { valid: false, reason: 'BLOCKED_W036_INFINITE_LOOP_NOT_DISABLED' };
  if (!a.auditorRealCliBlocked) return { valid: false, reason: 'BLOCKED_W036_AUDITOR_NOT_BLOCKED' };

  return {
    valid: true,
    reason: 'W036_APPROVAL_VALID_FOR_ONE_SHOT',
    providerId: a.providerId,
    role: a.role,
    scope: a.scope,
    ttlSeconds: a.ttlSeconds,
    hashMatched: true,
    approvalHash: a.approvalHashRecorded
  };
}

function consumeW036Approval() {
  if (!w036Approval) return null;
  w036Approval.approvalConsumed = true;
  return w036Approval;
}

function revokeW036Approval() {
  if (!w036Approval) return null;
  w036Approval.approvalRevoked = true;
  return w036Approval;
}

function getW036Approval() { return w036Approval; }
function resetW036Approval() { w036Approval = null; }

function buildW036ApprovalAudit() {
  if (!w036Approval) return null;
  const a = w036Approval;
  return {
    approvalId: a.approvalId,
    stage: a.stage,
    createdAt: a.createdAt,
    expiresAt: a.expiresAt,
    ttlSeconds: a.ttlSeconds,
    providerId: a.providerId,
    role: a.role,
    scope: a.scope,
    hashMatched: a.hashMatched,
    approvalHashRecorded: a.approvalHashRecorded,
    approvalPlainTextStored: false,
    approvalConsumed: a.approvalConsumed,
    approvalRevoked: a.approvalRevoked,
    approvalReused: a.approvalReused,
    freshForW036Only: true,
    notW033Approval: true,
    w033ApprovalRemainsConsumed: true
  };
}

module.exports = {
  W036_EXPECTED_APPROVAL_HASH,
  W036_APPROVAL_SHORT_HASH,
  createW036Approval,
  validateW036Approval,
  consumeW036Approval,
  revokeW036Approval,
  getW036Approval,
  resetW036Approval,
  buildW036ApprovalAudit
};
