const registry = require('../providerRegistry');

const MOCK_PROVIDER = 'mock';
const REAL_LIKE_PROVIDERS = new Set(['opencode', 'codex', 'claude', 'gemini', 'agy', 'goose', 'aider', 'custom']);

function normalizeProvider(provider) {
  return String(provider || MOCK_PROVIDER).trim().toLowerCase();
}

function isMockProvider(provider) {
  return normalizeProvider(provider) === MOCK_PROVIDER;
}

function isRealLikeProvider(provider) {
  return REAL_LIKE_PROVIDERS.has(normalizeProvider(provider));
}

function displayProvider(provider) {
  const normalized = normalizeProvider(provider);
  const rp = registry.getProvider(normalized);
  if (rp) return rp.label;
  if (normalized === 'opencode') return 'OpenCode';
  if (normalized === 'codex') return 'Codex';
  if (normalized === 'claude') return 'Claude';
  if (normalized === 'custom') return 'Custom';
  return 'Mock';
}

function evaluateProviderGate({
  builderProvider = MOCK_PROVIDER,
  auditorProvider = MOCK_PROVIDER,
  supervisorProvider = MOCK_PROVIDER,
  nextPromptReviewed = false,
  realCliIntegrationEnabled = true,
  connectedRealProviderReady = false,
  manualAssistApproved = false
} = {}) {
  const builder = normalizeProvider(builderProvider);
  const auditor = normalizeProvider(auditorProvider);
  const supervisor = normalizeProvider(supervisorProvider);
  const realProviderSelected = isRealLikeProvider(builder) || isRealLikeProvider(auditor) || isRealLikeProvider(supervisor);
  const realCliStartupAllowed = realProviderSelected ? realCliIntegrationEnabled === true : false;
  const tuiAutoApprovalAllowed = false;

  // No real provider selected -> always allow (mock mode).
  if (!realProviderSelected) {
    return {
      allowed: true,
      providerGateAllowed: true,
      realCliStartupAllowed: false,
      tuiAutoApprovalAllowed,
      reason: 'MOCK_ALLOWED',
      realProviderSelected: false,
      requiresReview: false,
      requiresRealCliEnable: false
    };
  }

  // Provider Gate only decides whether a real CLI may be started/used.
  // TUI permission prompt auto-approval is evaluated later by ptyManager.
  if (!realCliStartupAllowed) {
    return {
      allowed: false,
      providerGateAllowed: false,
      realCliStartupAllowed: false,
      tuiAutoApprovalAllowed,
      reason: 'PARTIAL_PROVIDER_BLOCKED',
      realProviderSelected: true,
      requiresReview: false,
      requiresRealCliEnable: true,
      recoveryPath: 'Real provider selected but real CLI integration is disabled. Enable real CLI integration or switch all roles to Mock.'
    };
  }

  // Real provider already connected with a live session -> allow.
  if (connectedRealProviderReady) {
    return {
      allowed: true,
      providerGateAllowed: true,
      realCliStartupAllowed: true,
      tuiAutoApprovalAllowed,
      reason: 'REAL_PROVIDER_CONNECTED_SESSION_ALLOWED',
      realProviderSelected: true,
      requiresReview: false,
      requiresRealCliEnable: false,
      recoveryPath: ''
    };
  }

  // Manual assist approved -> allow only after real CLI startup is enabled.
  if (manualAssistApproved) {
    return {
      allowed: true,
      providerGateAllowed: true,
      realCliStartupAllowed: true,
      tuiAutoApprovalAllowed,
      reason: 'REAL_PROVIDER_MANUAL_ASSIST_ALLOWED',
      realProviderSelected: true,
      requiresReview: false,
      requiresRealCliEnable: false,
      manualAssistApproved: true,
      recoveryPath: ''
    };
  }

  // Real provider selected and CLI integration enabled → allow (auto-launch PTY)
  // No longer requires pre-connected session or nextPromptReviewed
  if (realCliIntegrationEnabled) {
    return {
      allowed: true,
      providerGateAllowed: true,
      realCliStartupAllowed: true,
      tuiAutoApprovalAllowed,
      reason: 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH',
      realProviderSelected: true,
      requiresReview: false,
      requiresRealCliEnable: false,
      recoveryPath: ''
    };
  }

  // Fallback: blocked (this should rarely happen with realCliIntegrationEnabled defaulting to true)
  return {
    allowed: false,
    providerGateAllowed: false,
    realCliStartupAllowed: false,
    tuiAutoApprovalAllowed,
    reason: 'PARTIAL_PROVIDER_BLOCKED',
    realProviderSelected: true,
    requiresReview: false,
    requiresRealCliEnable: true,
    recoveryPath: 'Real provider selected but CLI integration disabled. Enable real CLI or switch to Mock.'
  };
}

function gateStatusFromReason(reason) {
  if (reason === 'REAL_PROVIDER_NOT_ENABLED') {
    return 'REAL_PROVIDER_NOT_ENABLED_IN_THIS_STAGE';
  }
  if (reason === 'PARTIAL_PROVIDER_BLOCKED') {
    return 'PARTIAL_PROVIDER_BLOCKED';
  }
  if (reason === 'REAL_PROVIDER_CONNECTED_SESSION_ALLOWED') {
    return 'REAL_PROVIDER_CONNECTED_SESSION_ALLOWED';
  }
  if (reason === 'REAL_PROVIDER_MANUAL_ASSIST_ALLOWED') {
    return 'REAL_PROVIDER_MANUAL_ASSIST_ALLOWED';
  }
  return reason || 'UNKNOWN_GATE_STATUS';
}

// ===== Dry-Run Functions =====

function dryRunSingleProvider(providerId, role, context = {}) {
  const realCliIntegrationEnabled = Boolean(context.realCliIntegrationEnabled);
  const fullPermissionStateOnly = Boolean(context.fullPermissionStateOnly ?? true);
  const nextPromptReviewed = Boolean(context.nextPromptReviewed);

  const rp = registry.getProvider(providerId);
  if (!rp) {
    return {
      providerId,
      requestedRole: role,
      allowed: false,
      blocked: true,
      reason: 'UNKNOWN_PROVIDER',
      realCliIntegrationEnabled,
      fullPermissionStateOnly,
      wouldSpawn: false,
      actuallySpawned: false,
      auditEventWritten: false,
      providerExists: false
    };
  }

  if (rp.isMock) {
    return {
      providerId: rp.id,
      providerLabel: rp.label,
      requestedRole: role,
      allowed: true,
      blocked: false,
      reason: 'MOCK_ALLOWED_DRY_RUN',
      realCliIntegrationEnabled,
      fullPermissionStateOnly,
      wouldSpawn: false,
      actuallySpawned: false,
      auditEventWritten: false,
      providerExists: true,
      providerType: rp.providerType
    };
  }

  if (rp.isCustom) {
    return {
      providerId: rp.id,
      providerLabel: rp.label,
      requestedRole: role,
      allowed: false,
      blocked: true,
      reason: 'CUSTOM_ALWAYS_BLOCKED_THIS_STAGE',
      realCliIntegrationEnabled,
      fullPermissionStateOnly,
      wouldSpawn: false,
      actuallySpawned: false,
      auditEventWritten: false,
      providerExists: true,
      providerType: rp.providerType
    };
  }

  if (rp.isRealLike && !rp.isCustom) {
    if (!nextPromptReviewed) {
      return {
        providerId: rp.id,
        providerLabel: rp.label,
        requestedRole: role,
        allowed: false,
        blocked: true,
        reason: 'REAL_PROVIDER_REVIEW_REQUIRED_DRY_RUN',
        realCliIntegrationEnabled,
        fullPermissionStateOnly,
        wouldSpawn: false,
        actuallySpawned: false,
        auditEventWritten: false,
        providerExists: true,
        providerType: rp.providerType
      };
    }

    if (!realCliIntegrationEnabled) {
      return {
        providerId: rp.id,
        providerLabel: rp.label,
        requestedRole: role,
        allowed: false,
        blocked: true,
        reason: 'REAL_CLI_NOT_ENABLED_DRY_RUN',
        realCliIntegrationEnabled,
        fullPermissionStateOnly,
        wouldSpawn: false,
        actuallySpawned: false,
        auditEventWritten: false,
        providerExists: true,
        providerType: rp.providerType
      };
    }

    return {
      providerId: rp.id,
      providerLabel: rp.label,
      requestedRole: role,
      allowed: true,
      blocked: false,
      reason: 'REAL_PROVIDER_WOULD_BE_ALLOWED_DRY_RUN',
      realCliIntegrationEnabled,
      fullPermissionStateOnly,
      wouldSpawn: true,
      actuallySpawned: false,
      auditEventWritten: false,
      providerExists: true,
      providerType: rp.providerType
    };
  }

  return {
    providerId: rp.id,
    providerLabel: rp.label,
    requestedRole: role,
    allowed: false,
    blocked: true,
    reason: 'UNHANDLED_PROVIDER_STATE_DRY_RUN',
    realCliIntegrationEnabled,
    fullPermissionStateOnly,
    wouldSpawn: false,
    actuallySpawned: false,
    auditEventWritten: false,
    providerExists: true,
    providerType: rp.providerType
  };
}

function dryRunAllProviders(context = {}) {
  const results = [];
  for (const rp of registry.getAllProviders()) {
    results.push(dryRunSingleProvider(rp.id, 'builder', context));
    results.push(dryRunSingleProvider(rp.id, 'auditor', context));
  }
  return results;
}

function dryRunSummary(context = {}) {
  const results = dryRunAllProviders(context);
  const allowed = results.filter((r) => r.allowed);
  const blocked = results.filter((r) => r.blocked);
  return {
    total: results.length,
    allowed: allowed.length,
    blocked: blocked.length,
    mockAllowed: allowed.filter((r) => r.providerType === 'mock').length,
    realLikeBlocked: blocked.filter((r) => r.providerType === 'real-cli').length,
    customBlocked: blocked.filter((r) => r.providerType === 'custom').length,
    wouldSpawnCount: results.filter((r) => r.wouldSpawn).length,
    actuallySpawnedCount: results.filter((r) => r.actuallySpawned).length,
    results
  };
}

function buildGateDryRunAuditEvent(result) {
  return {
    event: 'provider_gate_dry_run',
    timestamp: new Date().toISOString(),
    providerId: result.providerId,
    providerLabel: result.providerLabel || 'unknown',
    role: result.requestedRole,
    allowed: result.allowed,
    blocked: result.blocked,
    reason: result.reason,
    realCliIntegrationEnabled: result.realCliIntegrationEnabled,
    fullPermissionStateOnly: result.fullPermissionStateOnly,
    wouldSpawn: result.wouldSpawn,
    actuallySpawned: result.actuallySpawned,
    providerExists: result.providerExists
  };
}

module.exports = {
  isMockProvider,
  isRealLikeProvider,
  evaluateProviderGate,
  gateStatusFromReason,
  displayProvider,
  dryRunSingleProvider,
  dryRunAllProviders,
  dryRunSummary,
  buildGateDryRunAuditEvent
};
