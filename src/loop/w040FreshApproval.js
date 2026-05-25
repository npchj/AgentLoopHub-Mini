const crypto = require('crypto');

const W040_EXPECTED_HASH = 'da7023655230d2e9b539a12fef72e6c0859177184e8f4ba09c97352fb73cc6cd';
const W040_SHORT_HASH = 'da7023655230d2e9';

function nowIso() { return new Date().toISOString(); }
function shortHash(text) { return crypto.createHash('sha256').update(String(text||'')).digest('hex').slice(0,16); }

let w040Approval = null;

function createW040Approval(providedHash) {
  const matched = providedHash === W040_EXPECTED_HASH;
  w040Approval = {
    approvalId: 'w040-' + nowIso().replace(/[:.]/g, '-'),
    stage: 'W040', createdAt: nowIso(),
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    ttlSeconds: 600, providerId: 'opencode', role: 'builder', scope: 'one-round',
    hashMatched: matched, approvalHashRecorded: matched ? W040_SHORT_HASH : shortHash(providedHash),
    approvalPlainTextStored: false, approvalExpired: false, approvalRevoked: false, approvalConsumed: false,
    freshForW040Only: true, notW033OrW036: true,
    customBlocked: true, infiniteLoopDisabled: true, auditorBlocked: true,
    reason: matched ? 'W040_APPROVAL_VALID' : 'W040_HASH_MISMATCH'
  };
  return w040Approval;
}

function validateW040Approval() {
  if (!w040Approval) return { valid: false, reason: 'NOT_CREATED' };
  const a = w040Approval;
  if (a.approvalRevoked) return { valid: false, reason: 'REVOKED' };
  if (a.approvalConsumed) return { valid: false, reason: 'ALREADY_CONSUMED' };
  if (new Date() > new Date(a.expiresAt)) { a.approvalExpired = true; return { valid: false, reason: 'EXPIRED' }; }
  if (!a.hashMatched) return { valid: false, reason: 'HASH_MISMATCH' };
  return { valid: true, reason: 'W040_VALID', hash: a.approvalHashRecorded };
}

function consumeW040() { if (w040Approval) w040Approval.approvalConsumed = true; return w040Approval; }
function getW040() { return w040Approval; }
function resetW040() { w040Approval = null; }

module.exports = { W040_EXPECTED_HASH, W040_SHORT_HASH, createW040Approval, validateW040Approval, consumeW040, getW040, resetW040 };
