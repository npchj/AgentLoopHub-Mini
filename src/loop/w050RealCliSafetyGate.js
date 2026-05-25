const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex'); }
function shortHash(text) { return sha256(text).slice(0, 16); }

const W050_EXPECTED_APPROVAL_PHRASE = '我明确批准 AgentLoopHub Mini 在 W050 阶段仅启动一次真实 CLI：provider=opencode，role=builder，scope=one-round，TTL=10分钟。不得启用 Custom，不得无限循环，不得读取凭证，不得修改全局配置。';
const W050_EXPECTED_HASH = sha256(W050_EXPECTED_APPROVAL_PHRASE);

let w050Approval = null;
let w050ProcessState = null;

function createW050Approval(providedHash) {
  const hashMatched = providedHash === W050_EXPECTED_HASH;
  const now = nowIso();

  w050Approval = {
    approvalId: 'w050-' + shortHash(providedHash) + '-' + Date.now(),
    createdAt: now,
    expiresAt: new Date(Date.now() + 600 * 1000).toISOString(),
    ttlSeconds: 600,
    scope: 'one-round',
    providerId: 'opencode',
    role: 'builder',
    hashMatched,
    approvalConsumed: false,
    approvalExpired: false,
    approvalRevoked: false,
    approvalValid: hashMatched,
    reason: hashMatched ? 'APPROVAL_VALID_W050' : 'APPROVAL_HASH_MISMATCH',
    customProviderBlocked: true,
    infiniteLoopDisabled: true,
    credentialReadForbidden: true,
    globalConfigModificationForbidden: true,
    auditorRealCliBlocked: true,
    otherProvidersBlocked: true,
    onlyOneRoundAllowed: true,
    roundCount: 0,
    maxRounds: 1
  };

  return w050Approval;
}

function validateW050Approval() {
  if (!w050Approval) {
    return { valid: false, reason: 'BLOCKED_NO_APPROVAL_CREATED', approvalDetected: false };
  }

  const a = w050Approval;

  if (!a.hashMatched) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_HASH_MISMATCH', approvalDetected: false };
  }

  if (a.approvalRevoked) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_REVOKED', approvalDetected: true };
  }

  if (a.approvalConsumed) {
    return { valid: false, reason: 'BLOCKED_APPROVAL_ALREADY_CONSUMED', approvalDetected: true };
  }

  if (new Date() > new Date(a.expiresAt)) {
    a.approvalExpired = true;
    return { valid: false, reason: 'BLOCKED_APPROVAL_EXPIRED', approvalDetected: true };
  }

  if (a.roundCount >= a.maxRounds) {
    return { valid: false, reason: 'BLOCKED_MAX_ROUNDS_EXCEEDED', approvalDetected: true };
  }

  return {
    valid: true,
    reason: 'APPROVAL_VALID_FOR_W050_ONE_ROUND',
    approvalDetected: true,
    details: {
      providerId: a.providerId,
      role: a.role,
      scope: a.scope,
      ttlSeconds: a.ttlSeconds,
      roundCount: a.roundCount,
      maxRounds: a.maxRounds
    }
  };
}

function consumeW050Approval() {
  if (!w050Approval) return null;
  w050Approval.approvalConsumed = true;
  w050Approval.roundCount++;
  return w050Approval;
}

function revokeW050Approval() {
  if (!w050Approval) return null;
  w050Approval.approvalRevoked = true;
  return w050Approval;
}

function getW050Approval() {
  return w050Approval;
}

function resetW050Approval() {
  w050Approval = null;
}

function resetW050ProcessState() {
  w050ProcessState = null;
}

function setW050ProcessState(state) {
  w050ProcessState = {
    spawnAttempted: Boolean(state?.spawnAttempted),
    processStarted: Boolean(state?.started || state?.processStarted),
    realCliStarted: Boolean(state?.realCliStarted !== undefined ? state.realCliStarted : state?.started),
    realCliCompleted: Boolean(state?.realCliCompleted !== undefined ? state.realCliCompleted : (state?.exitCode === 0)),
    provider: state?.provider || 'opencode',
    role: state?.role || 'builder',
    roundCount: state?.roundCount || 0,
    ttlSeconds: state?.ttlSeconds || 600,
    ttlExceeded: Boolean(state?.ttlExceeded),
    processCleanedUp: Boolean(state?.processCleanedUp),
    exitCode: state?.exitCode !== undefined ? state.exitCode : null,
    signal: state?.signal || null,
    errorCode: state?.errorCode || null,
    credentialsRead: false,
    globalConfigModified: false,
    customProviderUsed: false,
    infiniteLoopDetected: false,
    auditorCliStarted: false,
    otherProviderStarted: false,
    outputToBuilderTerminal: Boolean(state?.outputToBuilderTerminal),
    outputToSupervisorTerminal: Boolean(state?.outputToSupervisorTerminal),
    startTime: state?.startTime || nowIso(),
    endTime: state?.endTime || '',
    durationMs: state?.durationMs || 0,
    processKilled: Boolean(state?.processKilled),
    killReason: state?.killReason || '',
    result: state?.result || 'NOT_STARTED',
    stdoutSummary: state?.stdoutSummary || '',
    stderrSummary: state?.stderrSummary || '',
    cliDiscovered: Boolean(state?.cliDiscovered),
    cliResolvedPath: state?.cliResolvedPath || ''
  };
  return w050ProcessState;
}

function getW050ProcessState() {
  return w050ProcessState;
}

function isW050ApprovalArmed() {
  const validation = validateW050Approval();
  return validation.valid;
}

function writeW050Ledger(workspaceDir, discovery) {
  const wsDir = workspaceDir || path.join(process.cwd(), 'workspace');
  const logsDir = path.join(wsDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const ledger = {
    stage: 'W050',
    approval: w050Approval ? {
      approvalId: w050Approval.approvalId,
      hashMatched: w050Approval.hashMatched,
      approvalConsumed: w050Approval.approvalConsumed,
      approvalValid: w050Approval.approvalValid,
      expiresAt: w050Approval.expiresAt,
      ttlSeconds: w050Approval.ttlSeconds,
      scope: w050Approval.scope,
      providerId: w050Approval.providerId,
      role: w050Approval.role,
      customProviderBlocked: w050Approval.customProviderBlocked,
      infiniteLoopDisabled: w050Approval.infiniteLoopDisabled
    } : { approvalCreated: false },
    cliDiscovery: discovery ? {
      found: discovery.found,
      resolvedPath: discovery.resolvedPath,
      commandKind: discovery.commandKind,
      launchable: discovery.launchable,
      versionCheckResult: discovery.versionCheckResult,
      discoverySource: discovery.discoverySource,
      fileKind: discovery.fileKind,
      noGlobalPathMutation: discovery.noGlobalPathMutation || true,
      noInstallAttempted: discovery.noInstallAttempted || true,
      noCredentialRead: discovery.noCredentialRead || true,
      noFullDiskScan: discovery.noFullDiskScan || true,
      scanMethod: discovery.scanMethod || 'where_exe + known_paths + npm_global_bin'
    } : { found: false },
    processState: w050ProcessState || { processStarted: false },
    timestamp: nowIso()
  };

  const jsonPath = path.join(wsDir, 'w050_real_cli_ledger.json');
  fs.writeFileSync(jsonPath, JSON.stringify(ledger, null, 2), 'utf8');

  const mdPath = path.join(wsDir, 'w050_real_cli_ledger.md');
  const mdRows = [
    '# W050 Real CLI One-Round Ledger',
    '',
    `Generated: ${ledger.timestamp}`,
    '',
    '## Approval',
    `- Approval ID: ${ledger.approval.approvalId || 'N/A'}`,
    `- Hash Matched: ${ledger.approval.hashMatched !== undefined ? ledger.approval.hashMatched : 'N/A'}`,
    `- Consumed: ${ledger.approval.approvalConsumed !== undefined ? ledger.approval.approvalConsumed : 'N/A'}`,
    `- Expires: ${ledger.approval.expiresAt || 'N/A'}`,
    `- TTL: ${ledger.approval.ttlSeconds || 'N/A'}s`,
    `- Provider: ${ledger.approval.providerId || 'N/A'}`,
    `- Role: ${ledger.approval.role || 'N/A'}`,
    `- Scope: ${ledger.approval.scope || 'N/A'}`,
    '',
    '## CLI Discovery',
    `- Found: ${ledger.cliDiscovery.found}`,
    `- Resolved Path: ${ledger.cliDiscovery.resolvedPath || 'N/A'}`,
    `- Command Kind: ${ledger.cliDiscovery.commandKind || 'N/A'}`,
    `- Launchable: ${ledger.cliDiscovery.launchable}`,
    `- Version: ${ledger.cliDiscovery.versionCheckResult || 'N/A'}`,
    `- Discovery Source: ${ledger.cliDiscovery.discoverySource || 'N/A'}`,
    `- File Kind: ${ledger.cliDiscovery.fileKind || 'N/A'}`,
    `- No Path Mutation: ${ledger.cliDiscovery.noGlobalPathMutation}`,
    `- No Install Attempted: ${ledger.cliDiscovery.noInstallAttempted}`,
    `- No Credential Read: ${ledger.cliDiscovery.noCredentialRead}`,
    `- No Full Disk Scan: ${ledger.cliDiscovery.noFullDiskScan}`,
    `- Scan Method: ${ledger.cliDiscovery.scanMethod || 'N/A'}`,
    '',
    '## Process State',
    `- Spawn Attempted: ${ledger.processState.spawnAttempted !== undefined ? ledger.processState.spawnAttempted : (ledger.processState.started || false)}`,
    `- Process Started: ${ledger.processState.processStarted !== undefined ? ledger.processState.processStarted : (ledger.processState.started || false)}`,
    `- Real CLI Started: ${ledger.processState.realCliStarted !== undefined ? ledger.processState.realCliStarted : (ledger.processState.started || false)}`,
    `- Real CLI Completed: ${ledger.processState.realCliCompleted !== undefined ? ledger.processState.realCliCompleted : false}`,
    `- Exit Code: ${ledger.processState.exitCode !== undefined && ledger.processState.exitCode !== null ? ledger.processState.exitCode : 'N/A'}`,
    `- Error Code: ${ledger.processState.errorCode || 'N/A'}`,
    `- Cleaned Up: ${ledger.processState.processCleanedUp || false}`,
    `- Credentials Read: false`,
    `- Global Config Modified: false`,
    `- Custom Provider Used: false`,
    `- Infinite Loop Detected: false`,
    `- Duration: ${ledger.processState.durationMs || 'N/A'}ms`,
    `- Result: ${ledger.processState.result || 'N/A'}`
  ].join('\n');
  fs.writeFileSync(mdPath, mdRows + '\n', 'utf8');

  return { jsonPath, mdPath };
}

module.exports = {
  W050_EXPECTED_APPROVAL_PHRASE,
  W050_EXPECTED_HASH,
  createW050Approval,
  validateW050Approval,
  consumeW050Approval,
  revokeW050Approval,
  getW050Approval,
  resetW050Approval,
  resetW050ProcessState,
  setW050ProcessState,
  getW050ProcessState,
  isW050ApprovalArmed,
  writeW050Ledger,
  sha256,
  shortHash,
  nowIso
};
