const { v4: uuidv4 } = (() => {
  try { return require('uuid'); } catch (_) { return { v4: () => `${Date.now()}-${Math.random().toString(36).slice(2,10)}` }; }
})();
const armGate = require('./manualArmGate');
const approvalProtocol = require('./manualApprovalProtocol');
const ceremony = require('./armCeremonyDryRun');

const GATE_STATES = [
  'NOT_READY', 'READY_DRY_RUN_ONLY', 'WAITING_FOR_EXTERNAL_CHATGPT_APPROVAL',
  'WOULD_ARM_READY_FOR_NEXT_STAGE', 'BLOCKED_NO_APPROVAL', 'BLOCKED_SCOPE_MISMATCH',
  'BLOCKED_PROVIDER_MISMATCH', 'BLOCKED_ROLE_MISMATCH', 'BLOCKED_EXPIRED',
  'BLOCKED_REVOKED', 'BLOCKED_CONSUMED', 'BLOCKED_CUSTOM',
  'BLOCKED_REAL_CLI_DISABLED', 'BLOCKED_THIS_STAGE_NO_REAL_ENABLE'
];

function nowIso() { return new Date().toISOString(); }

function evaluatePreArmGate({ providerId, role, scope, approvalId }) {
  const id = `prearm-${uuidv4().slice(0, 8)}`;
  const arm = armGate.getArmState();
  const ceremonyState = ceremony.getCeremonyState();
  let gateState = 'NOT_READY';

  if (providerId === 'custom') {
    return buildResult({ id, providerId, role, gateState: 'BLOCKED_CUSTOM', reason: 'CUSTOM_ALWAYS_BLOCKED', blocked: true });
  }

  if (providerId === 'mock-builder' || providerId === 'mock-auditor') {
    return buildResult({ id, providerId, role, gateState: 'READY_DRY_RUN_ONLY', reason: 'MOCK_READY_DRY_RUN', blocked: false, allowed: true });
  }

  if (!arm.realCliIntegrationEnabled) {
    gateState = 'BLOCKED_REAL_CLI_DISABLED';
  } else if (!approvalId) {
    gateState = 'BLOCKED_NO_APPROVAL';
  } else {
    const validation = approvalProtocol.validateApproval(approvalId, { providerId, role, requiredScope: scope });
    if (!validation.valid) {
      if (validation.reason === 'APPROVAL_EXPIRED') gateState = 'BLOCKED_EXPIRED';
      else if (validation.reason === 'APPROVAL_REVOKED') gateState = 'BLOCKED_REVOKED';
      else if (validation.reason === 'APPROVAL_ALREADY_CONSUMED') gateState = 'BLOCKED_CONSUMED';
      else if (validation.reason === 'PROVIDER_MISMATCH') gateState = 'BLOCKED_PROVIDER_MISMATCH';
      else if (validation.reason === 'ROLE_MISMATCH') gateState = 'BLOCKED_ROLE_MISMATCH';
      else if (validation.reason === 'SCOPE_MISMATCH') gateState = 'BLOCKED_SCOPE_MISMATCH';
      else gateState = 'BLOCKED_NO_APPROVAL';
    } else {
      gateState = 'WOULD_ARM_READY_FOR_NEXT_STAGE';
    }
  }

  if (gateState !== 'WOULD_ARM_READY_FOR_NEXT_STAGE' && gateState !== 'READY_DRY_RUN_ONLY') {
    gateState = 'BLOCKED_THIS_STAGE_NO_REAL_ENABLE';
  }

  return buildResult({
    id, providerId, role, gateState,
    reason: gateState,
    blocked: gateState.startsWith('BLOCKED') || gateState === 'NOT_READY',
    allowed: gateState === 'WOULD_ARM_READY_FOR_NEXT_STAGE' || gateState === 'READY_DRY_RUN_ONLY'
  });
}

function buildResult({ id, providerId, role, gateState, reason, blocked, allowed }) {
  return {
    preArmGateId: id,
    createdAt: nowIso(),
    gateState,
    providerId,
    role,
    scope: 'role_once',
    approvalProtocolResult: gateState === 'WOULD_ARM_READY_FOR_NEXT_STAGE' ? 'VALID_DRY_RUN' : 'BLOCKED_OR_NOT_APPLICABLE',
    manualArmGateResult: 'DISARMED',
    realCliPreflightResult: 'DRY_RUN_ONLY',
    providerGateResult: allowed ? 'PASS_DRY_RUN' : 'BLOCKED',
    sessionLifecycleResult: 'READY',
    freshContextGuardResult: 'READY',
    inputContractResult: 'READY',
    blockedStateResult: 'CLEAR',
    fullPermissionBypassAttempted: false,
    bypassBlocked: true,
    dryRunOnly: true,
    wouldArmNextStage: gateState === 'WOULD_ARM_READY_FOR_NEXT_STAGE',
    actuallyArmed: false,
    wouldEnableRealCliNextStage: false,
    actuallyEnabledRealCli: false,
    wouldSpawnNextStage: false,
    actuallySpawned: false,
    requiresExternalChatGPTApproval: true,
    nextStageMayRequestRealSpawn: gateState === 'WOULD_ARM_READY_FOR_NEXT_STAGE',
    reason,
    blocked: Boolean(blocked),
    allowed: Boolean(allowed),
    auditEventWritten: false
  };
}

function buildPreArmAuditEvent(result) {
  if (!result) return null;
  return {
    event: 'pre_arm_final_gate_dry_run',
    preArmGateId: result.preArmGateId,
    timestamp: result.createdAt,
    providerId: result.providerId,
    role: result.role,
    gateState: result.gateState,
    actuallyArmed: result.actuallyArmed,
    actuallyEnabledRealCli: result.actuallyEnabledRealCli,
    actuallySpawned: result.actuallySpawned,
    wouldArmNextStage: result.wouldArmNextStage,
    requiresExternalChatGPTApproval: result.requiresExternalChatGPTApproval,
    reason: result.reason
  };
}

module.exports = { GATE_STATES, evaluatePreArmGate, buildPreArmAuditEvent };
