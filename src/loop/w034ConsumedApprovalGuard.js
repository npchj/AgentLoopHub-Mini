const crypto = require('crypto');

function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16); }

const W033_CONSUMED_APPROVAL_HASH = '49686adc6cb29528';
const W033_EXPECTED_HASH = 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95';

let consumedApprovalGuardState = {
  w033ApprovalConsumed: true,
  w033ApprovalHash: W033_CONSUMED_APPROVAL_HASH,
  w033ApprovalCannotBeReused: true,
  w033ApprovalExpired: false,
  w033ApprovalRevoked: false
};

function getConsumedApprovalGuardState() {
  return { ...consumedApprovalGuardState };
}

function assertConsumedApprovalCannotReArm(providedHash) {
  if (providedHash === W033_EXPECTED_HASH) {
    return {
      allowed: false,
      reason: 'CONSUMED_APPROVAL_HASH_CANNOT_BE_REUSED',
      detail: 'The W033 approval hash matches the consumed approval. It cannot be reused.',
      approvalConsumed: true,
      approvalReused: false
    };
  }

  if (providedHash === W033_CONSUMED_APPROVAL_HASH) {
    return {
      allowed: false,
      reason: 'CONSUMED_APPROVAL_RECORDED_HASH_CANNOT_BE_REUSED',
      detail: 'The recorded approval hash matches the consumed approval.',
      approvalConsumed: true,
      approvalReused: false
    };
  }

  return {
    allowed: false,
    reason: 'CONSUMED_APPROVAL_GUARD_ACTIVE',
    detail: 'W033 approval is consumed. Any new real CLI attempt requires a fresh external approval.',
    approvalConsumed: true,
    approvalReused: false
  };
}

function assertProviderNotAllowed({ providerId, role, scope, providedHash }) {
  const guardState = getConsumedApprovalGuardState();

  if (providerId === 'opencode' && role === 'builder' && scope === 'one-round') {
    const reuseCheck = assertConsumedApprovalCannotReArm(providedHash);
    return {
      allowed: false,
      reason: 'W033_CONSUMED_CANNOT_REARM',
      guardCheck: reuseCheck,
      detail: 'W033 approval was consumed. A fresh external approval is required for any new real CLI attempt.',
      providerId,
      role,
      scope,
      approvalConsumed: guardState.w033ApprovalConsumed
    };
  }

  if (providerId === 'custom') {
    return {
      allowed: false,
      reason: 'CUSTOM_ALWAYS_BLOCKED',
      detail: 'Custom provider is always blocked.',
      providerId,
      approvalConsumed: guardState.w033ApprovalConsumed
    };
  }

  if (role === 'auditor') {
    return {
      allowed: false,
      reason: 'AUDITOR_REAL_CLI_BLOCKED',
      detail: 'Auditor real CLI is not allowed in any stage.',
      providerId,
      role,
      approvalConsumed: guardState.w033ApprovalConsumed
    };
  }

  return {
    allowed: false,
    reason: 'PROVIDER_NOT_ALLOWED_WITHOUT_FRESH_APPROVAL',
    detail: 'Only a fresh external approval for a specific provider/role/scope can enable a real CLI attempt.',
    providerId,
    role,
    approvalConsumed: guardState.w033ApprovalConsumed
  };
}

function assertInfiniteLoopBlocked() {
  return {
    allowed: false,
    reason: 'INFINITE_LOOP_ALWAYS_BLOCKED',
    detail: 'Infinite loop is never allowed.'
  };
}

function assertW033ApprovalIsConsumed() {
  return {
    w033ApprovalConsumed: true,
    w033ApprovalHash: W033_CONSUMED_APPROVAL_HASH,
    w033ApprovalCannotBeReused: true,
    reason: 'W033_APPROVAL_CONSUMED_AND_CANNOT_BE_REUSED',
    note: 'Any future real CLI attempt requires a completely new external user approval with a new hash.'
  };
}

module.exports = {
  W033_CONSUMED_APPROVAL_HASH,
  getConsumedApprovalGuardState,
  assertConsumedApprovalCannotReArm,
  assertProviderNotAllowed,
  assertInfiniteLoopBlocked,
  assertW033ApprovalIsConsumed
};
