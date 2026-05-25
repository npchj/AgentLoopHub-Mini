const fs = require('fs');
const path = require('path');

const REDLINES = [
  {
    id: 'modify_global_config',
    description: 'Modify global PATH / npm / winget / registry / system-level configuration',
    requireHuman: true
  },
  {
    id: 'paid_action',
    description: 'Auto-payment / billing / purchase service / switch to potentially-paid model',
    requireHuman: true
  },
  {
    id: 'delete_important_external_file',
    description: 'Delete user files outside project directory that are not temp/cache',
    requireHuman: true
  }
];

const AUTO_APPROVE_ACTIONS = [
  'start_provider_cli',
  'provider_init',
  'provider_readiness_check',
  'spawn_builder_cli',
  'spawn_auditor_cli',
  'spawn_supervisor_cli',
  'write_provider_registry',
  'read_project_file',
  'write_project_file',
  'delete_project_file',
  'rebuild_project_file',
  'run_project_test',
  'write_workspace_state',
  'write_workspace_log',
  'write_workspace_memory',
  'write_workspace_handoff',
  'retry_recoverable_error',
  'access_trusted_root',
  'non_destructive_external_access',
  'start_loop',
  'run_one_round',
  'pause_loop',
  'resume_loop',
  'stop_loop',
  'manual_takeover',
  'resolve_blocked_non_redline',
  'provider_self_heal',
  'clear_terminal',
  'toggle_supervisor_terminal'
];

let autonomyMode = 'full_autopilot';
let auditLogPath = '';

function nowIso() { return new Date().toISOString(); }

function initPolicyEngine(workspaceDir) {
  const wsDir = workspaceDir || path.join(process.cwd(), 'workspace');
  const logsDir = path.join(wsDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  auditLogPath = path.join(wsDir, 'policy_audit.jsonl');
  return {
    mode: autonomyMode,
    redlines: REDLINES,
    autoApproveActions: AUTO_APPROVE_ACTIONS,
    auditLogPath
  };
}

function evaluateAction(actionId, context) {
  const redline = REDLINES.find(function(r) { return r.id === actionId; });
  const autoApproved = AUTO_APPROVE_ACTIONS.includes(actionId);

  if (redline && redline.requireHuman) {
    return {
      actionId: actionId,
      allowed: false,
      requireHuman: true,
      reason: 'REDLINE: ' + redline.description,
      autoApproved: false,
      timestamp: nowIso()
    };
  }

  if (autoApproved || autonomyMode === 'full_autopilot') {
    writeAuditEvent({
      actionId: actionId,
      decision: 'AUTO_APPROVED',
      context: context || {},
      timestamp: nowIso()
    });
    return {
      actionId: actionId,
      allowed: true,
      requireHuman: false,
      autoApproved: true,
      reason: 'AUTO_APPROVED (full_autopilot)',
      timestamp: nowIso()
    };
  }

  return {
    actionId: actionId,
    allowed: false,
    requireHuman: true,
    reason: 'ACTION_NOT_IN_AUTO_APPROVE_LIST',
    autoApproved: false,
    timestamp: nowIso()
  };
}

function writeAuditEvent(event) {
  if (!auditLogPath) return;
  try {
    fs.appendFileSync(auditLogPath, JSON.stringify(event) + '\n', 'utf8');
  } catch (_) {}
}

function getPolicyState() {
  return {
    mode: autonomyMode,
    redlines: REDLINES,
    autoApproveCount: AUTO_APPROVE_ACTIONS.length,
    auditLogPath: auditLogPath,
    onlyThreeRedlinesRequireHuman: true,
    projectDirActionsAutoAllowed: true,
    modelSwitchRequiresHuman: true,
    paidModelSwitchRequiresHuman: true,
    globalConfigMutationRequiresHuman: true,
    deleteImportantExternalFileRequiresHuman: true
  };
}

function evaluateStartCli(provider, role) {
  return evaluateAction('spawn_' + role + '_cli', { provider: provider, role: role });
}

function evaluateProviderInit(provider) {
  return evaluateAction('provider_init', { provider: provider });
}

function evaluateProviderReadiness(provider) {
  return evaluateAction('provider_readiness_check', { provider: provider });
}

function evaluateRoundExecution() {
  return evaluateAction('run_one_round', {});
}

function evaluateModelSwitch(fromModel, toModel) {
  if (toModel && fromModel !== toModel) {
    return evaluateAction('paid_action', { fromModel: fromModel, toModel: toModel });
  }
  return evaluateAction('run_one_round', {});
}

module.exports = {
  REDLINES,
  AUTO_APPROVE_ACTIONS,
  initPolicyEngine,
  evaluateAction,
  evaluateStartCli,
  evaluateProviderInit,
  evaluateProviderReadiness,
  evaluateRoundExecution,
  evaluateModelSwitch,
  getPolicyState,
  writeAuditEvent,
  nowIso
};
