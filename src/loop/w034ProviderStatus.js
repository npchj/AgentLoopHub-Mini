const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

function getProviderStatusState() {
  return {
    provider: 'opencode',
    status: 'USER_ACTION_REQUIRED',
    reason: 'PROVIDER_COMMAND_NOT_FOUND',
    nextUserAction: 'Install or expose opencode on PATH manually, then request a fresh approval',
    autoInstallAllowed: false,
    autoPathModifyAllowed: false,
    autoConfigReadAllowed: false,
    autoCredentialReadAllowed: false,
    realSpawnAllowedWithoutNewApproval: false,
    w033Result: 'BLOCKED_PROVIDER_NOT_FOUND',
    w033SpawnAttemptCount: 1,
    w033SpawnRetryCount: 0,
    w033ApprovalConsumed: true,
    freshApprovalRequiredForNextAttempt: true,
    realCliCurrentlyEnabled: false,
    manualArmGateCurrently: 'DISARMED',
    updatedAt: nowIso()
  };
}

function writeProviderStatus(workspaceDir) {
  const wp = workspaceDir || path.join(process.cwd(), 'workspace');
  const logsDir = path.join(wp, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const status = getProviderStatusState();

  const jsonPath = path.join(wp, 'provider_status_opencode.json');
  const mdPath = path.join(wp, 'provider_status_opencode.md');

  fs.writeFileSync(jsonPath, JSON.stringify(status, null, 2), 'utf8');
  fs.writeFileSync(mdPath, [
    '# OpenCode Provider Status',
    '',
    `Updated: ${status.updatedAt}`,
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Provider | ${status.provider} |`,
    `| Status | ${status.status} |`,
    `| Reason | ${status.reason} |`,
    `| Next User Action | ${status.nextUserAction} |`,
    `| Auto-install Allowed | ${status.autoInstallAllowed} |`,
    `| Auto PATH Modify Allowed | ${status.autoPathModifyAllowed} |`,
    `| Auto Config Read Allowed | ${status.autoConfigReadAllowed} |`,
    `| Auto Credential Read Allowed | ${status.autoCredentialReadAllowed} |`,
    `| Real Spawn Without New Approval | ${status.realSpawnAllowedWithoutNewApproval} |`,
    `| W033 Result | ${status.w033Result} |`,
    `| W033 Spawn Attempt Count | ${status.w033SpawnAttemptCount} |`,
    `| W033 Spawn Retry Count | ${status.w033SpawnRetryCount} |`,
    `| W033 Approval Consumed | ${status.w033ApprovalConsumed} |`,
    `| Fresh Approval Required | ${status.freshApprovalRequiredForNextAttempt} |`,
    `| Real CLI Currently Enabled | ${status.realCliCurrentlyEnabled} |`,
    `| Manual Arm Gate Currently | ${status.manualArmGateCurrently} |`,
    '',
    '## Important Notes',
    '',
    '- AgentLoopHub Mini does NOT automatically install opencode.',
    '- AgentLoopHub Mini does NOT modify PATH or global configuration.',
    '- AgentLoopHub Mini does NOT read credentials or API keys.',
    '- Any future real CLI attempt requires a completely new external user approval.',
    '- The W033 approval was consumed and cannot be reused.'
  ].join('\n'), 'utf8');

  return { jsonPath, mdPath, status };
}

module.exports = { getProviderStatusState, writeProviderStatus };
