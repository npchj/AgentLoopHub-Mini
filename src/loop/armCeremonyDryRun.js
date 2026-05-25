const approvalProtocol = require('./manualApprovalProtocol');
const armGate = require('./manualArmGate');

const CEREMONY_STATES = [
  'NOT_REQUESTED',
  'REVIEW_REQUIRED',
  'APPROVAL_PHRASE_REQUIRED',
  'PHRASE_MATCHED_DRY_RUN',
  'WOULD_ARM_DRY_RUN',
  'BLOCKED_NO_REAL_ENABLE_THIS_STAGE',
  'EXPIRED',
  'REVOKED',
  'CONSUMED'
];

let ceremonyState = 'NOT_REQUESTED';
let activeApprovalId = null;
let wouldArmDryRun = false;

function getCeremonyState() {
  const arm = armGate.getArmState();
  const approvalSummary = approvalProtocol.getApprovalSummary();
  return {
    ceremonyState,
    activeApprovalId,
    wouldArmDryRun,
    actuallyArmed: false,
    actuallyEnabledRealCli: false,
    actuallySpawned: false,
    dryRunOnly: true,
    manualArmGateState: arm.realCliManualArmState,
    realCliIntegrationEnabled: arm.realCliIntegrationEnabled,
    requiredPhraseRedacted: approvalSummary.phraseRedacted,
    approvalRequired: true,
    noRealEnableThisStage: true,
    note: 'Real CLI enablement requires explicit future stage. This ceremony is dry-run only.'
  };
}

function requestApproval({ providerId, role, scope, userPhrase }) {
  ceremonyState = 'APPROVAL_PHRASE_REQUIRED';

  if (!userPhrase || !userPhrase.trim()) {
    return {
      ceremonyState,
      approvalCreated: false,
      reason: 'PHRASE_REQUIRED',
      wouldArm: false,
      actuallyArmed: false,
      actuallySpawned: false
    };
  }

  const approval = approvalProtocol.createApproval({
    providerId,
    role,
    scope: scope || 'role_once',
    ttlSeconds: 3600,
    userPhrase
  });

  activeApprovalId = approval.approvalId;

  if (!approval.phraseMatched) {
    ceremonyState = 'BLOCKED_NO_REAL_ENABLE_THIS_STAGE';
    return {
      ceremonyState,
      approvalCreated: true,
      approvalId: approval.approvalId,
      reason: 'PHRASE_MISMATCH',
      wouldArm: false,
      actuallyArmed: false,
      actuallySpawned: false
    };
  }

  ceremonyState = 'PHRASE_MATCHED_DRY_RUN';
  wouldArmDryRun = true;

  return {
    ceremonyState,
    approvalCreated: true,
    approvalId: approval.approvalId,
    reason: 'PHRASE_MATCHED_BUT_REAL_CLI_NOT_ENABLED_THIS_STAGE',
    wouldArm: true,
    actuallyArmed: false,
    actuallySpawned: false
  };
}

function validateCeremonyForProvider({ providerId, role, scope }) {
  if (!activeApprovalId) {
    return {
      allowed: false,
      reason: 'NO_ACTIVE_APPROVAL',
      ceremonyState,
      wouldArm: false,
      actuallyArmed: false,
      actuallySpawned: false
    };
  }

  const validation = approvalProtocol.validateApproval(activeApprovalId, { providerId, role, requiredScope: scope });

  if (!validation.valid) {
    ceremonyState = validation.reason.includes('EXPIRED') ? 'EXPIRED' : 'BLOCKED_NO_REAL_ENABLE_THIS_STAGE';
    wouldArmDryRun = false;
    return {
      allowed: false,
      ...validation,
      ceremonyState
    };
  }

  ceremonyState = 'WOULD_ARM_DRY_RUN';
  return {
    allowed: true,
    reason: 'WOULD_ARM_DRY_RUN_ONLY',
    ceremonyState,
    wouldArm: true,
    actuallyArmed: false,
    actuallySpawned: false
  };
}

function consumeCurrentApproval() {
  if (!activeApprovalId) return null;
  const result = approvalProtocol.consumeApproval(activeApprovalId);
  ceremonyState = 'CONSUMED';
  wouldArmDryRun = false;
  return result;
}

function revokeCurrentApproval() {
  if (!activeApprovalId) return null;
  const result = approvalProtocol.revokeApproval(activeApprovalId);
  ceremonyState = 'REVOKED';
  wouldArmDryRun = false;
  return result;
}

function resetCeremony() {
  ceremonyState = 'NOT_REQUESTED';
  activeApprovalId = null;
  wouldArmDryRun = false;
}

module.exports = {
  CEREMONY_STATES,
  getCeremonyState,
  requestApproval,
  validateCeremonyForProvider,
  consumeCurrentApproval,
  revokeCurrentApproval,
  resetCeremony
};
