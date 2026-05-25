function nowIso() { return new Date().toISOString(); }

let gateState = null;

function getInstallReadinessGate() {
  if (!gateState) {
    gateState = {
      provider: 'opencode',
      status: 'USER_ACTION_REQUIRED',
      reason: 'PROVIDER_COMMAND_NOT_FOUND',
      userSideInstallRequired: true,
      userSidePathExposureRequired: true,
      agentloopAutoInstallAllowed: false,
      agentloopAutoPathModifyAllowed: false,
      agentloopConfigReadAllowed: false,
      agentloopCredentialReadAllowed: false,
      agentloopDetectionCommandAllowed: false,
      futureRealTrialRequiresFreshApproval: true,
      futureRealTrialRequiresUserSideReadyConfirmation: true,
      nextRealSpawnAllowed: false,
      w033ApprovalConsumed: true,
      w036ApprovalConsumed: true,
      staleApprovalsCannotBeReused: true,
      frozenAt: nowIso(),
      frozenBy: 'W037-install-readiness-gate'
    };
  }
  return { ...gateState };
}

function evaluateGate({ hasFreshApproval, hasUserSideReadyConfirmation, requestedProvider, requestedRole }) {
  const gate = getInstallReadinessGate();

  if (requestedProvider === 'custom') {
    return { allowed: false, reason: 'CUSTOM_ALWAYS_BLOCKED', requiresAction: null };
  }

  if (requestedRole === 'auditor') {
    return { allowed: false, reason: 'AUDITOR_REAL_CLI_BLOCKED', requiresAction: null };
  }

  if (requestedProvider !== 'opencode') {
    return { allowed: false, reason: 'ONLY_OPENCODE_ALLOWED_FOR_REAL_CLI', requiresAction: null };
  }

  if (!hasFreshApproval) {
    return {
      allowed: false,
      reason: 'FRESH_EXTERNAL_APPROVAL_REQUIRED',
      requiresAction: 'USER_MUST_PROVIDE_FRESH_EXPLICIT_APPROVAL_FOR_THIS_STAGE'
    };
  }

  if (!hasUserSideReadyConfirmation) {
    return {
      allowed: false,
      reason: 'USER_SIDE_INSTALL_READINESS_NOT_CONFIRMED',
      requiresAction: 'USER_MUST_CONFIRM_OPENCODE_IS_MANUALLY_INSTALLED_AND_ON_PATH'
    };
  }

  return {
    allowed: false,
    reason: 'GATE_STILL_ACTIVE_ADDITIONAL_CHECKS_REQUIRED',
    requiresAction: 'BOTH_FRESH_APPROVAL_AND_USER_READINESS_CONFIRMATION_VERIFIED_BUT_ADDITIONAL_GATES_MAY_BLOCK'
  };
}

function assertNoAutoInstall() {
  return {
    autoInstallAllowed: false,
    autoPathModifyAllowed: false,
    autoConfigReadAllowed: false,
    autoCredentialReadAllowed: false,
    autoDetectionCommandAllowed: false,
    note: 'AgentLoopHub Mini NEVER auto-installs, never modifies PATH, never reads config/credentials, and never runs detection commands.'
  };
}

function assertStaleApprovalsBlocked() {
  return {
    w033ApprovalConsumed: true,
    w036ApprovalConsumed: true,
    staleApprovalsCannotBeReused: true,
    note: 'Both W033 and W036 approvals are consumed and cannot be reused. Any future real CLI requires a completely fresh explicit user approval.'
  };
}

module.exports = {
  getInstallReadinessGate,
  evaluateGate,
  assertNoAutoInstall,
  assertStaleApprovalsBlocked
};
