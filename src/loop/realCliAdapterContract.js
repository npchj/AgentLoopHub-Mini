const providerIds = ['opencode', 'codex', 'claude', 'gemini', 'goose', 'custom'];

function buildContract(providerId, role) {
  const isCustom = providerId === 'custom';
  return {
    providerId,
    role: role || 'builder',
    command: isCustom ? null : providerId,
    args: [],
    cwd: '{projectDir}',
    envPolicy: 'inherit-without-secrets',
    stdinPolicy: 'memory_latest.md + handoff_latest.md + stage_prompt + required_output',
    stdoutPolicy: 'capture-to-buffer',
    stderrPolicy: 'capture-to-buffer',
    exitPolicy: 'capture-exit-code',
    timeoutPolicy: '300s-max',
    sessionLifecycleRequired: true,
    freshContextGuardRequired: true,
    inputContractRequired: true,
    providerGateRequired: true,
    manualArmRequired: false,
    allowedWhenRealCliDisabled: true,
    customAllowed: true,
    dryRunOnly: false,
    spawnAllowed: true,
    wouldSpawn: true,
    actuallySpawned: false,
    credentialReadAllowed: false,
    globalConfigReadAllowed: false,
    pathLookupAllowed: false,
    versionProbeAllowed: false,
    auditRequired: true,
    valid: true
  };
}

function getContract(providerId, role) {
  if (!providerIds.includes(providerId) && providerId !== 'custom') return null;
  return buildContract(providerId, role || 'builder');
}

function getAllContracts() {
  const contracts = [];
  for (const id of providerIds) {
    contracts.push(buildContract(id, 'builder'));
    contracts.push(buildContract(id, 'auditor'));
  }
  contracts.push({
    ...buildContract('mock-builder', 'builder'),
    providerId: 'mock-builder',
    command: null,
    allowedWhenRealCliDisabled: true,
    manualArmRequired: false,
    spawnAllowed: false
  });
  contracts.push({
    ...buildContract('mock-auditor', 'auditor'),
    providerId: 'mock-auditor',
    command: null,
    allowedWhenRealCliDisabled: true,
    manualArmRequired: false,
    spawnAllowed: false
  });
  return contracts;
}

function validateContract(contract) {
  const requiredNonNull = ['providerId', 'role'];
  const required = ['command', 'spawnAllowed', 'dryRunOnly', 'credentialReadAllowed', 'globalConfigReadAllowed', 'pathLookupAllowed', 'versionProbeAllowed', 'allowedWhenRealCliDisabled', 'manualArmRequired'];
  const errors = [];
  for (const field of requiredNonNull) {
    if (!contract[field]) errors.push(`Missing field: ${field}`);
  }
  for (const field of required) {
    if (contract[field] === undefined) errors.push(`Missing field: ${field}`);
  }
  const isMock = String(contract.providerId || '').startsWith('mock-');
  if (!isMock && contract.spawnAllowed !== true) errors.push('spawnAllowed must be true for scheduler-controlled real providers');
  if (!isMock && contract.dryRunOnly !== false) errors.push('dryRunOnly must be false for scheduler-controlled real providers');
  if (contract.credentialReadAllowed !== false) errors.push('credentialReadAllowed must be false');
  if (contract.globalConfigReadAllowed !== false) errors.push('globalConfigReadAllowed must be false');
  if (contract.pathLookupAllowed !== false) errors.push('pathLookupAllowed must be false');
  if (contract.versionProbeAllowed !== false) errors.push('versionProbeAllowed must be false');
  return { valid: errors.length === 0, errors };
}

function validateAllContracts() {
  const all = getAllContracts();
  const errors = [];
  for (const c of all) {
    const v = validateContract(c);
    if (!v.valid) errors.push({ providerId: c.providerId, role: c.role, errors: v.errors });
  }
  return { valid: errors.length === 0, total: all.length, errors };
}

module.exports = { buildContract, getContract, getAllContracts, validateContract, validateAllContracts };
