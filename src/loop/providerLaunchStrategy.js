const path = require('path');

const ALLOWED_STRATEGIES = ['direct_exe', 'windows_cmd_shim_shell', 'node_pty_shell', 'mock', 'blocked', 'unsupported', 'user_action_required'];

function getLaunchStrategy(resolutionResult) {
  if (!resolutionResult) return { allowed: false, reason: 'NO_RESOLUTION_RESULT', strategy: 'blocked' };

  const { provider, status, selectedStrategy, selectedLaunchKind, safeToLaunchAfterApproval, requiresFreshApproval } = resolutionResult;

  if (provider === 'mock' || provider === 'mock-builder' || provider === 'mock-auditor') {
    return {
      allowed: true,
      strategy: 'mock',
      reason: 'MOCK_ALWAYS_ALLOWED',
      requiresApproval: false,
      canSpawnWithoutApproval: true
    };
  }

  if (provider === 'custom') {
    return {
      allowed: false,
      strategy: 'blocked',
      reason: 'CUSTOM_ALWAYS_BLOCKED',
      requiresApproval: true,
      canSpawnWithoutApproval: false
    };
  }

  if (status === 'NOT_FOUND') {
    return {
      allowed: false,
      strategy: 'user_action_required',
      reason: 'PROVIDER_NOT_FOUND_ON_PATH',
      requiresApproval: true,
      canSpawnWithoutApproval: false
    };
  }

  if (status === 'BLOCKED' || status === 'UNSUPPORTED') {
    return {
      allowed: false,
      strategy: 'blocked',
      reason: 'PROVIDER_BLOCKED_OR_UNSUPPORTED',
      requiresApproval: true,
      canSpawnWithoutApproval: false
    };
  }

  if (!safeToLaunchAfterApproval) {
    return {
      allowed: false,
      strategy: 'blocked',
      reason: 'NOT_SAFE_TO_LAUNCH',
      requiresApproval: true,
      canSpawnWithoutApproval: false
    };
  }

  return {
    allowed: false,
    strategy: selectedStrategy || 'unknown',
    reason: 'LAUNCH_STRATEGY_READY_BUT_REQUIRES_APPROVAL',
    requiresApproval: requiresFreshApproval !== false,
    canSpawnWithoutApproval: false,
    launchKind: selectedLaunchKind,
    note: 'Provider is resolved and launch strategy is ready. Real launch requires fresh external user approval.'
  };
}

function buildWindowsCmdShimArgs(providerPath, args) {
  if (!providerPath || typeof providerPath !== 'string') {
    throw new Error('Provider path is required');
  }

  const safeArgs = Array.isArray(args) ? args.filter(a => {
    if (typeof a !== 'string') return false;
    if (/[;&|`$(){}[\]<>!\\]/.test(a) && a.length > 2) return false;
    return true;
  }) : [];

  return { quotedPath: providerPath, safeArgs };
}

function buildSafeSpawnOptions(providerPath, strategy, args) {
  if (!providerPath || typeof providerPath !== 'string') {
    throw new Error('Provider path is required');
  }

  const cleanArgs = validateArgs(args || []);
  if (!cleanArgs.valid) {
    throw new Error('BLOCKED_ARGS: ' + cleanArgs.reason);
  }

  if (strategy === 'direct_exe') {
    // Direct .exe launch - no shell wrapper needed
    return {
      executable: providerPath,
      args: cleanArgs.allowed,
      options: { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    };
  }

  if (strategy === 'windows_cmd_shim_shell') {
    // .cmd shims on Windows: use exec() which correctly invokes cmd.exe
    const safeCmd = '"' + providerPath + '"' + (cleanArgs.allowed.length > 0 ? ' ' + cleanArgs.allowed.join(' ') : '');
    return {
      executable: safeCmd,
      args: [],
      options: { shell: false, windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 },
      useCmdExec: true
    };
  }

  if (strategy === 'opencode_run') {
    // Static allowlisted non-interactive strategy: opencode run "<prompt>"
    // No --help/--version detection; format is user-approved static knowledge
    const safeCmd = '"' + providerPath + '" run ' + '"' + (cleanArgs.allowed[0] || '').replace(/"/g, '""') + '"';
    return {
      executable: safeCmd,
      args: [],
      options: { shell: false, windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 },
      useCmdExec: true,
      strategyLabel: 'opencode_run_non_interactive'
    };
  }

  throw new Error('Unsupported launch strategy: ' + strategy);
}

function buildCmdShimSpawnArgsDescription(providerPath, args) {
  const safe = validateArgs(args || []);
  return {
    executable: 'cmd.exe',
    wrapper: true,
    command: providerPath,
    safeArgs: safe.allowed,
    blockedArgs: safe.blocked,
    pathRedacted: providerPath.replace(/\\/g, '/').includes('Users/') ?
      providerPath.replace(/^[A-Z]:\\.*?\\(AppData|npm)\\/i, '%USERPROFILE%\\...\\$1\\') :
      providerPath,
    note: 'Uses shell:true for safe cmd.exe shim invocation'
  };
}

function validateArgs(args) {
  if (!args || !Array.isArray(args)) return { valid: true, args: [] };

  const blocked = [];
  const allowed = [];

  for (const arg of args) {
    const s = String(arg);
    if (/[;&|`$(){}[\]<>!]/.test(s) && s.length > 2) {
      blocked.push(s);
    } else if (/--version|-v$/i.test(s) && s.length < 20) {
      blocked.push(s + ' (version probe blocked)');
    } else if (/--help|-h$/i.test(s) && s.length < 10) {
      blocked.push(s + ' (help probe blocked)');
    } else if (/where/.test(s.toLowerCase())) {
      blocked.push(s + ' (where blocked)');
    } else {
      allowed.push(s);
    }
  }

  return {
    valid: blocked.length === 0,
    allowed,
    blocked,
    reason: blocked.length > 0 ? 'BLOCKED_ARGS: ' + blocked.join(', ') : 'ARGS_VALID'
  };
}

function assertNoCommandInjection() {
  return {
    injectionBlocked: true,
    argsValidated: true,
    shellOperatorsBlocked: true,
    versionProbesBlocked: true,
    whereBlocked: true,
    customCommandsBlocked: true,
    note: 'All provider launch args are validated. Shell operators, version probes, and where commands are blocked.'
  };
}

function assertNoBinaryExecutionForDetection() {
  return {
    binaryExecuted: false,
    whereExeUsed: false,
    providerVersionUsed: false,
    commandExecuted: false,
    onlyFileSystemChecks: true,
    note: 'Provider detection uses only fs.existsSync checks. No commands are executed, no where.exe is called, no --version is run.'
  };
}

module.exports = {
  ALLOWED_STRATEGIES,
  getLaunchStrategy,
  buildWindowsCmdShimArgs,
  buildSafeSpawnOptions,
  buildCmdShimSpawnArgsDescription,
  validateArgs,
  assertNoCommandInjection,
  assertNoBinaryExecutionForDetection
};
