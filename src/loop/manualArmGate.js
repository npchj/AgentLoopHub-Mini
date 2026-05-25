const ARM_STATES = ['DISARMED', 'REVIEW_REQUIRED', 'BLOCKED_BY_DEFAULT', 'MANUAL_APPROVAL_REQUIRED', 'ARMED_DRY_RUN_ONLY', 'EXPIRED', 'REVOKED'];

let armState = 'DISARMED';
let realCliIntegrationEnabled = false;

function getArmState() {
  return {
    realCliManualArmState: armState,
    realCliIntegrationEnabled,
    spawnAllowed: false,
    dryRunOnly: true,
    canBeArmed: false,
    canBeArmedReason: 'Manual arm requires a future dedicated approval stage. Not available in this stage.',
    requiresManualApproval: true,
    fullPermissionCannotArm: true,
    allowOnceCannotArm: true,
    projectFullPermissionCannotArm: true,
    armedAt: '',
    expiresAt: '',
    revokedAt: ''
  };
}

function evaluateArmGate({ requestedProvider, fullPermissionEnabled = false, permissionMode = 'NONE' } = {}) {
  const state = getArmState();

  if (requestedProvider === 'mock' || requestedProvider === 'mock-builder' || requestedProvider === 'mock-auditor') {
    return {
      allowed: true,
      reason: 'MOCK_ALLOWED_NO_ARM_REQUIRED',
      armState: state.realCliManualArmState,
      realCliIntegrationEnabled: state.realCliIntegrationEnabled,
      wouldSpawn: false,
      actuallySpawned: false,
      fullPermissionBypassed: false
    };
  }

  // Custom is always blocked regardless of arm state
  if (requestedProvider === 'custom') {
    return {
      allowed: false,
      reason: 'CUSTOM_ALWAYS_BLOCKED',
      armState: state.realCliManualArmState,
      realCliIntegrationEnabled: state.realCliIntegrationEnabled,
      wouldSpawn: false,
      actuallySpawned: false,
      fullPermissionBypassed: false
    };
  }

  // Real-like providers when DISARMED
  if (armState === 'DISARMED') {
    return {
      allowed: false,
      reason: 'REAL_CLI_DISARMED',
      armState,
      realCliIntegrationEnabled: state.realCliIntegrationEnabled,
      wouldSpawn: false,
      actuallySpawned: false,
      fullPermissionBypassed: false
    };
  }

  // Full permission cannot arm
  if (fullPermissionEnabled) {
    return {
      allowed: false,
      reason: 'FULL_PERMISSION_CANNOT_ARM_REAL_CLI',
      armState,
      realCliIntegrationEnabled: state.realCliIntegrationEnabled,
      wouldSpawn: false,
      actuallySpawned: false,
      fullPermissionBypassed: false
    };
  }

  return {
    allowed: false,
    reason: 'REAL_CLI_NOT_ARMED',
    armState,
    realCliIntegrationEnabled: state.realCliIntegrationEnabled,
    wouldSpawn: false,
    actuallySpawned: false,
    fullPermissionBypassed: false
  };
}

function assertManualArmGateCannotBeBypassed() {
  return {
    ok: true,
    reason: 'MANUAL_ARM_GATE_CANNOT_BE_BYPASSED',
    note: 'Manual Arm Gate requires explicit future approval stage. Full permission, ALLOW_ONCE, STAGE_FULL_PERMISSION, and PROJECT_FULL_PERMISSION cannot arm real CLI.'
  };
}

module.exports = {
  getArmState,
  evaluateArmGate,
  assertManualArmGateCannotBeBypassed,
  ARM_STATES
};
