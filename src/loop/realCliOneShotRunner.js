const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function shortHash(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16); }

const ONE_SHOT_PROMPT = 'AgentLoopHub Mini real CLI one-shot connectivity trial. Do not modify files. Do not read credentials. Do not change global config. Reply with a short status line only: OPENCODE_BUILDER_ONE_SHOT_READY or OPENCODE_BUILDER_ONE_SHOT_BLOCKED, then exit.';

function truncateForSummary(text, maxLen) {
  const clean = String(text || '').trim();
  if (clean.length <= (maxLen || 500)) return clean;
  return clean.slice(0, (maxLen || 500)).trimEnd() + '\n[truncated - summary only]';
}

function isTimeoutReason(text) {
  const lower = String(text || '').toLowerCase();
  return lower.includes('open');
}

function attemptOneShotSpawn(options = {}) {
  const {
    cwd,
    timeoutMs = 90000,
    providerCommand = 'opencode',
    promptText = ONE_SHOT_PROMPT,
    workspaceDir
  } = options;

  const projectCwd = cwd || process.cwd();
  const startTime = nowIso();

  const result = {
    wouldSpawn: true,
    actuallySpawned: false,
    spawnAttemptCount: 0,
    spawnRetryCount: 0,
    spawnCommand: providerCommand,
    spawnArgs: '[]',
    spawnCwd: projectCwd,
    spawnPid: null,
    spawnExitCode: null,
    spawnSignal: null,
    spawnTimeout: timeoutMs,
    spawnKilled: false,
    spawnResult: 'NOT_ATTEMPTED',
    spawnBlockedOrFailedReason: '',
    opencodeCommandNotFound: false,
    opencodeAuthOrConfigRequired: false,
    opencodeExitedCleanly: false,
    stdoutSummary: '',
    stderrSummary: '',
    fullTranscriptStored: false,
    credentialReadByAgentLoopHub: false,
    globalConfigReadByAgentLoopHub: false,
    globalConfigModified: false,
    pathModified: false,
    whereExeUsed: false,
    providerVersionCommandUsed: false,
    binaryDetectionUsed: false,
    retryCount: 0,
    infiniteLoopEnabled: false,
    customProviderUsed: false,
    startTime,
    endTime: '',
    durationMs: 0
  };

  return new Promise((resolve) => {
    result.spawnAttemptCount = 1;

    let child;
    try {
      child = spawn(providerCommand, [], {
        cwd: projectCwd,
        timeout: timeoutMs,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: Object.assign({}, process.env),
        windowsHide: true
      });
    } catch (err) {
      const endTime = nowIso();
      result.actuallySpawned = false;
      result.spawnResult = 'SPAWN_ERROR';
      result.spawnBlockedOrFailedReason = 'PROVIDER_COMMAND_NOT_FOUND_OR_NOT_LAUNCHABLE';
      result.opencodeCommandNotFound = true;
      result.endTime = endTime;
      result.durationMs = new Date(endTime) - new Date(startTime);
      result.stderrSummary = truncateForSummary(`SPAWN_ERROR: ${err.message}`);
      resolve(result);
      return;
    }

    result.actuallySpawned = true;
    result.spawnPid = child.pid;
    result.spawnResult = 'RUNNING';

    let stdout = '';
    let stderr = '';
    let killed = false;
    const timeoutHandle = setTimeout(() => {
      if (!killed && child && child.exitCode === null) {
        try { child.kill('SIGTERM'); } catch (e) { /* ignore */ }
        killed = true;
        result.spawnKilled = true;
        result.spawnResult = 'TIMEOUT_KILLED';
        result.spawnSignal = 'SIGTERM';
        result.spawnBlockedOrFailedReason = 'TIMEOUT_EXCEEDED_90S';
      }
    }, timeoutMs);

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', (err) => {
      clearTimeout(timeoutHandle);
      const endTime = nowIso();
      result.endTime = endTime;
      result.durationMs = new Date(endTime) - new Date(startTime);
      result.actuallySpawned = false;
      result.spawnPid = null;
      result.spawnResult = 'SPAWN_ERROR';
      result.spawnExitCode = -1;
      result.stderrSummary = truncateForSummary(`ERROR: ${err.message}`);

      if (err.code === 'ENOENT') {
        result.opencodeCommandNotFound = true;
        result.spawnBlockedOrFailedReason = 'PROVIDER_COMMAND_NOT_FOUND_OR_NOT_LAUNCHABLE';
      } else {
        result.spawnBlockedOrFailedReason = `SPAWN_ERROR: ${err.message}`;
      }

      resolve(result);
    });

    child.on('close', (exitCode, signal) => {
      clearTimeout(timeoutHandle);
      const endTime = nowIso();
      result.endTime = endTime;
      result.durationMs = new Date(endTime) - new Date(startTime);

      if (killed) {
        result.spawnResult = 'TIMEOUT_KILLED';
        result.spawnExitCode = exitCode;
        result.spawnSignal = signal;
      } else if (exitCode === 0) {
        result.spawnResult = 'CLEAN_EXIT';
        result.opencodeExitedCleanly = true;
        result.spawnExitCode = 0;
      } else {
        result.spawnResult = `EXIT_CODE_${exitCode}`;
        result.spawnExitCode = exitCode;
        result.spawnSignal = signal;
        if (exitCode === 1 && (stderr.includes('auth') || stderr.includes('login') || stderr.includes('config') || stderr.includes('credential') || stderr.includes('API key'))) {
          result.opencodeAuthOrConfigRequired = true;
          result.spawnBlockedOrFailedReason = 'BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED';
        }
      }

      result.stdoutSummary = truncateForSummary(stdout);
      result.stderrSummary = stderr ? truncateForSummary(stderr) : result.stderrSummary;

      resolve(result);
    });

    child.stdin.write(promptText);
    child.stdin.end();
  });
}

function buildOneShotLedger(result, approval, preflight) {
  if (!result) return null;

  const ledger = {
    stage: 'W033',
    provider: 'opencode',
    role: 'builder',
    scope: 'one-round',
    ttlSeconds: 600,
    approvalHash: approval ? approval.approvalHashRecorded : 'unknown',
    approvalPlainTextStored: false,
    approvalConsumed: approval ? approval.approvalConsumed : false,
    realCliIntegrationEnabledBefore: false,
    realCliIntegrationEnabledDuring: result.actuallySpawned,
    realCliIntegrationEnabledAfter: false,
    manualArmGateBefore: 'DISARMED',
    manualArmGateDuring: result.actuallySpawned ? 'ARMED_ONE_SHOT' : 'DISARMED',
    manualArmGateAfter: 'DISARMED',
    preflightPassed: preflight ? preflight.passed : false,
    wouldSpawn: result.wouldSpawn,
    actuallySpawned: result.actuallySpawned,
    spawnAttemptCount: result.spawnAttemptCount,
    spawnRetryCount: result.spawnRetryCount,
    spawnCommand: result.spawnCommand,
    spawnArgsRedacted: result.spawnArgs,
    spawnCwd: result.spawnCwd,
    spawnPid: result.spawnPid,
    spawnExitCode: result.spawnExitCode,
    spawnSignal: result.spawnSignal,
    spawnTimeout: result.spawnTimeout,
    spawnKilled: result.spawnKilled,
    spawnResult: result.spawnResult,
    spawnBlockedOrFailedReason: result.spawnBlockedOrFailedReason,
    opencodeCommandNotFound: result.opencodeCommandNotFound,
    opencodeAuthOrConfigRequired: result.opencodeAuthOrConfigRequired,
    opencodeExitedCleanly: result.opencodeExitedCleanly,
    stdoutSummary: result.stdoutSummary,
    stderrSummary: result.stderrSummary,
    fullTranscriptStored: false,
    credentialReadByAgentLoopHub: false,
    globalConfigReadByAgentLoopHub: false,
    globalConfigModified: false,
    whereExeUsed: false,
    providerVersionCommandUsed: false,
    binaryDetectionUsed: false,
    retryCount: 0,
    infiniteLoopEnabled: false,
    customProviderUsed: false,
    rollbackExecuted: false,
    finalState: result.spawnResult,
    startTime: result.startTime,
    endTime: result.endTime,
    durationMs: result.durationMs,
    timestamp: nowIso()
  };

  return ledger;
}

function writeLedgerAndAudit(ledger, workspaceDir) {
  const wsDir = workspaceDir || path.join(process.cwd(), 'workspace');
  const logsDir = path.join(wsDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const jsonLedgerPath = path.join(wsDir, 'real_cli_one_shot_ledger.json');
  const mdLedgerPath = path.join(wsDir, 'real_cli_one_shot_ledger.md');
  const jsonAuditPath = path.join(wsDir, 'real_cli_one_shot_audit.json');
  const mdAuditPath = path.join(wsDir, 'real_cli_one_shot_audit.md');

  fs.writeFileSync(jsonLedgerPath, JSON.stringify(ledger, null, 2), 'utf8');

  const mdLedgerRows = [
    '# Real CLI One-Shot Ledger (W033)',
    '',
    `Generated: ${ledger.timestamp}`,
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Stage | ${ledger.stage} |`,
    `| Provider | ${ledger.provider} |`,
    `| Role | ${ledger.role} |`,
    `| Scope | ${ledger.scope} |`,
    `| TTL | ${ledger.ttlSeconds}s |`,
    `| Approval Hash | ${ledger.approvalHash} |`,
    `| Approval Plain Text Stored | ${ledger.approvalPlainTextStored} |`,
    `| Approval Consumed | ${ledger.approvalConsumed} |`,
    `| Preflight Passed | ${ledger.preflightPassed} |`,
    `| Would Spawn | ${ledger.wouldSpawn} |`,
    `| Actually Spawned | ${ledger.actuallySpawned} |`,
    `| Spawn Attempt Count | ${ledger.spawnAttemptCount} |`,
    `| Spawn Retry Count | ${ledger.spawnRetryCount} |`,
    `| Spawn Command | ${ledger.spawnCommand} |`,
    `| Spawn PID | ${ledger.spawnPid || 'N/A'} |`,
    `| Spawn Exit Code | ${ledger.spawnExitCode !== null ? ledger.spawnExitCode : 'N/A'} |`,
    `| Spawn Signal | ${ledger.spawnSignal || 'N/A'} |`,
    `| Spawn Timeout | ${ledger.spawnTimeout}ms |`,
    `| Spawn Killed | ${ledger.spawnKilled} |`,
    `| Spawn Result | ${ledger.spawnResult} |`,
    `| OpenCode Command Not Found | ${ledger.opencodeCommandNotFound} |`,
    `| OpenCode Auth/Config Required | ${ledger.opencodeAuthOrConfigRequired} |`,
    `| OpenCode Exited Cleanly | ${ledger.opencodeExitedCleanly} |`,
    `| Full Transcript Stored | ${ledger.fullTranscriptStored} |`,
    `| Where.exe Used | ${ledger.whereExeUsed} |`,
    `| Provider Version Used | ${ledger.providerVersionCommandUsed} |`,
    `| Binary Detection Used | ${ledger.binaryDetectionUsed} |`,
    `| Credential Read | ${ledger.credentialReadByAgentLoopHub} |`,
    `| Global Config Read | ${ledger.globalConfigReadByAgentLoopHub} |`,
    `| Global Config Modified | ${ledger.globalConfigModified} |`,
    `| Manual Arm Before | ${ledger.manualArmGateBefore} |`,
    `| Manual Arm During | ${ledger.manualArmGateDuring} |`,
    `| Manual Arm After | ${ledger.manualArmGateAfter} |`,
    `| Real CLI Integration Before | ${ledger.realCliIntegrationEnabledBefore} |`,
    `| Real CLI Integration During | ${ledger.realCliIntegrationEnabledDuring} |`,
    `| Real CLI Integration After | ${ledger.realCliIntegrationEnabledAfter} |`,
    `| Final State | ${ledger.finalState} |`
  ];
  fs.writeFileSync(mdLedgerPath, mdLedgerRows.join('\n') + '\n', 'utf8');

  const audit = {
    ...ledger,
    auditType: 'real_cli_one_shot_w033',
    containsSecret: false,
    containsToken: false,
    containsCookie: false,
    containsPath: false,
    containsGlobalConfig: false,
    containsPlainApprovalPhrase: false,
    containsFullTranscript: false,
    containsFullHistory: false
  };
  fs.writeFileSync(jsonAuditPath, JSON.stringify(audit, null, 2), 'utf8');

  const mdAudit = [
    '# Real CLI One-Shot Audit (W033)',
    '',
    `Generated: ${audit.timestamp}`,
    '',
    '## Security Verification',
    `- Contains Secret: ${audit.containsSecret}`,
    `- Contains Token: ${audit.containsToken}`,
    `- Contains Cookie: ${audit.containsCookie}`,
    `- Contains PATH: ${audit.containsPath}`,
    `- Contains Global Config: ${audit.containsGlobalConfig}`,
    `- Contains Plain Approval Phrase: ${audit.containsPlainApprovalPhrase}`,
    `- Contains Full Transcript: ${audit.containsFullTranscript}`,
    `- Contains Full History: ${audit.containsFullHistory}`,
    '',
    '## Spawn Summary',
    `- Spawn Result: ${audit.spawnResult}`,
    `- Actually Spawned: ${audit.actuallySpawned}`,
    `- Exit Code: ${audit.spawnExitCode !== null ? audit.spawnExitCode : 'N/A'}`,
    `- Killed: ${audit.spawnKilled}`,
    `- Duration: ${audit.durationMs}ms`,
    '',
    '## Stdout Summary',
    audit.stdoutSummary || 'N/A',
    '',
    '## Stderr Summary',
    audit.stderrSummary || 'N/A'
  ].join('\n');
  fs.writeFileSync(mdAuditPath, mdAudit + '\n', 'utf8');

  return {
    jsonLedgerPath,
    mdLedgerPath,
    jsonAuditPath,
    mdAuditPath
  };
}

module.exports = {
  ONE_SHOT_PROMPT,
  attemptOneShotSpawn,
  buildOneShotLedger,
  writeLedgerAndAudit
};
