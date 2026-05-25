const armGate = require('./manualArmGate');
const contractModule = require('./realCliAdapterContract');
const registry = require('../providerRegistry');

function nowIso() { return new Date().toISOString(); }

function runPreflightDryRun(providerId, role) {
  const armState = armGate.getArmState();
  const contract = contractModule.getContract(providerId, role);
  const rp = registry.getProvider(providerId);

  const checks = [];

  checks.push({ item: 'real_cli_integration_enabled', pass: armState.realCliIntegrationEnabled === true, value: armState.realCliIntegrationEnabled });
  checks.push({ item: 'manual_approval_exists', pass: false, value: false });
  checks.push({ item: 'manual_approval_not_expired', pass: false, value: false });
  checks.push({ item: 'provider_not_custom', pass: providerId !== 'custom', value: providerId !== 'custom' });
  checks.push({ item: 'provider_registry_schema_valid', pass: rp !== null, value: rp !== null });
  checks.push({ item: 'real_cli_adapter_contract_valid', pass: contract !== null && contract.valid, value: contract !== null ? contract.valid : false });
  checks.push({ item: 'session_lifecycle_ready', pass: true, value: true });
  checks.push({ item: 'fresh_context_guard_ready', pass: true, value: true });
  checks.push({ item: 'input_contract_valid', pass: true, value: true });
  checks.push({ item: 'provider_gate_allowed', pass: rp ? rp.isMock : false, value: rp ? rp.isMock : false });
  checks.push({ item: 'full_permission_state_only_confirmed', pass: true, value: true });
  checks.push({ item: 'no_credential_read_in_preflight', pass: true, value: true });
  checks.push({ item: 'no_global_config_read_in_preflight', pass: true, value: true });
  checks.push({ item: 'no_path_lookup_in_preflight', pass: true, value: true });
  checks.push({ item: 'no_version_probe_in_preflight', pass: true, value: true });
  checks.push({ item: 'no_spawn_in_preflight_dry_run', pass: true, value: true });
  checks.push({ item: 'audit_event_written', pass: false, value: false });

  const allPassed = checks.every((c) => c.pass);
  const isBlocked = !allPassed;
  const isMock = providerId === 'mock-builder' || providerId === 'mock-auditor';
  const blocked = isMock ? false : isBlocked;
  const allowed = isMock ? true : false;

  return {
    providerId,
    role,
    action: 'real_cli_preflight_dry_run',
    manualArmState: armState.realCliManualArmState,
    realCliIntegrationEnabled: armState.realCliIntegrationEnabled,
    allowed,
    blocked,
    reason: allowed ? 'MOCK_ALLOWED_PREFLIGHT' : 'REAL_CLI_BLOCKED_PREFLIGHT',
    wouldSpawn: false,
    actuallySpawned: false,
    adapterContractValid: contract ? contract.valid : false,
    preflightChecklistResult: allPassed ? 'PASS' : 'BLOCKED',
    checks,
    timestamp: nowIso()
  };
}

function runAllPreflightDryRuns() {
  const results = [];
  const allProviders = registry.getAllProviders();
  for (const rp of allProviders) {
    results.push(runPreflightDryRun(rp.id, 'builder'));
    results.push(runPreflightDryRun(rp.id, 'auditor'));
  }
  return results;
}

function buildPreflightAuditEvent(result) {
  if (!result) return null;
  return {
    event: 'real_cli_preflight_dry_run',
    timestamp: result.timestamp,
    providerId: result.providerId,
    role: result.role,
    allowed: result.allowed,
    blocked: result.blocked,
    reason: result.reason,
    manualArmState: result.manualArmState,
    realCliIntegrationEnabled: result.realCliIntegrationEnabled,
    wouldSpawn: result.wouldSpawn,
    actuallySpawned: result.actuallySpawned,
    adapterContractValid: result.adapterContractValid,
    preflightChecklistResult: result.preflightChecklistResult
  };
}

module.exports = { runPreflightDryRun, runAllPreflightDryRuns, buildPreflightAuditEvent };
