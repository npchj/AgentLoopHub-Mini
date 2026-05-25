const providers = [
  {
    id: 'mock-builder',
    label: 'Mock Builder',
    providerType: 'mock',
    isMock: true,
    isRealLike: false,
    isCustom: false,
    gateRequired: false,
    allowedWhenRealCliDisabled: true,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: null,
    notes: 'Internal mock builder runner. No external process spawned.'
  },
  {
    id: 'mock-auditor',
    label: 'Mock Auditor',
    providerType: 'mock',
    isMock: true,
    isRealLike: false,
    isCustom: false,
    gateRequired: false,
    allowedWhenRealCliDisabled: true,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: null,
    notes: 'Internal mock auditor runner. No external process spawned.'
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    providerType: 'real-cli',
    isMock: false,
    isRealLike: true,
    isCustom: false,
    gateRequired: true,
    allowedWhenRealCliDisabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: 'opencode',
    notes: 'Real OpenCode CLI provider. Currently blocked: real_cli_integration_enabled=false. Requires gate pass + real CLI enabled to spawn.'
  },
  {
    id: 'codex',
    label: 'Codex',
    providerType: 'real-cli',
    isMock: false,
    isRealLike: true,
    isCustom: false,
    gateRequired: true,
    allowedWhenRealCliDisabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: 'codex',
    notes: 'Real Codex CLI provider. Currently blocked: real_cli_integration_enabled=false.'
  },
  {
    id: 'claude',
    label: 'Claude',
    providerType: 'real-cli',
    isMock: false,
    isRealLike: true,
    isCustom: false,
    gateRequired: true,
    allowedWhenRealCliDisabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: 'claude',
    notes: 'Real Claude CLI provider. Currently blocked: real_cli_integration_enabled=false.'
  },
  {
    id: 'gemini',
    label: 'Gemini',
    providerType: 'real-cli',
    isMock: false,
    isRealLike: true,
    isCustom: false,
    gateRequired: true,
    allowedWhenRealCliDisabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: 'gemini',
    notes: 'Real Gemini CLI provider. Currently blocked: real_cli_integration_enabled=false.'
  },
  {
    id: 'goose',
    label: 'Goose',
    providerType: 'real-cli',
    isMock: false,
    isRealLike: true,
    isCustom: false,
    gateRequired: true,
    allowedWhenRealCliDisabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: 'goose',
    notes: 'Real Goose CLI provider. Currently blocked: real_cli_integration_enabled=false.'
  },
  {
    id: 'aider',
    label: 'Aider',
    providerType: 'real-cli',
    isMock: false,
    isRealLike: true,
    isCustom: false,
    gateRequired: true,
    allowedWhenRealCliDisabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: 'aider',
    notes: 'Real Aider CLI provider. Currently blocked: real_cli_integration_enabled=false.'
  },
  {
    id: 'custom',
    label: 'Custom',
    providerType: 'custom',
    isMock: false,
    isRealLike: true,
    isCustom: true,
    gateRequired: true,
    allowedWhenRealCliDisabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    binaryCommand: null,
    notes: 'High-risk custom command provider. Always blocked in this stage regardless of gate or permission state.'
  }
];

function getProvider(id) {
  return providers.find((p) => p.id === id) || null;
}

function getAllProviders() {
  return [...providers];
}

function getMockProviders() {
  return providers.filter((p) => p.isMock);
}

function getRealLikeProviders() {
  return providers.filter((p) => p.isRealLike);
}

function getCustomProvider() {
  return providers.find((p) => p.isCustom) || null;
}

function isRealLikeProviderId(id) {
  const p = getProvider(id);
  return p ? p.isRealLike : false;
}

function validateRegistry() {
  const errors = [];
  const requiredFields = ['id', 'label', 'providerType', 'isMock', 'isRealLike', 'isCustom', 'gateRequired', 'allowedWhenRealCliDisabled', 'spawnAllowed', 'dryRunOnly'];

  for (const p of providers) {
    for (const field of requiredFields) {
      if (p[field] === undefined || p[field] === null) {
        errors.push(`Provider ${p.id}: missing field ${field}`);
      }
    }
    if (p.isMock && p.isRealLike) {
      errors.push(`Provider ${p.id}: cannot be both mock and real-like`);
    }
    if (p.isCustom && !p.isRealLike) {
      errors.push(`Provider ${p.id}: custom must also be real-like`);
    }
  }

  const mockCount = providers.filter((p) => p.isMock).length;
  if (mockCount < 1) errors.push('At least one mock provider required.');

  const realLikeCount = providers.filter((p) => p.isRealLike).length;
  if (realLikeCount < 1) errors.push('At least one real-like provider required.');

  return {
    valid: errors.length === 0,
    errors,
    totalProviders: providers.length,
    mockProviders: mockCount,
    realLikeProviders: realLikeCount,
    customProviderPresent: providers.some((p) => p.isCustom)
  };
}

function registrySummary() {
  return providers.map((p) => ({
    id: p.id,
    label: p.label,
    type: p.providerType,
    isMock: p.isMock,
    isRealLike: p.isRealLike,
    isCustom: p.isCustom,
    gateRequired: p.gateRequired,
    allowedWhenDisabled: p.allowedWhenRealCliDisabled,
    spawnAllowed: p.spawnAllowed
  }));
}

module.exports = {
  providers,
  getProvider,
  getAllProviders,
  getMockProviders,
  getRealLikeProviders,
  getCustomProvider,
  isRealLikeProviderId,
  validateRegistry,
  registrySummary
};
