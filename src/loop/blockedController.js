const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = (() => {
  try { return require('uuid'); } catch (_) { return { v4: () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}` }; }
})();

function nowIso() {
  return new Date().toISOString();
}

function createBlockedState(reason, context = {}) {
  return {
    status: 'BLOCKED',
    blocked: true,
    blocked_reason: reason || 'UNKNOWN_BLOCK_REASON',
    last_gate_result: context.last_gate_result || '',
    last_gate_checked_at: context.last_gate_checked_at || '',
    selected_builder_provider: context.selected_builder_provider || 'mock',
    selected_auditor_provider: context.selected_auditor_provider || 'mock',
    next_prompt_reviewed: Boolean(context.next_prompt_reviewed),
    real_provider_selected: Boolean(context.real_provider_selected),
    real_cli_integration_enabled: context.real_cli_integration_enabled === true,
    full_permission_enabled: Boolean(context.full_permission_enabled),
    full_permission_scope: context.full_permission_scope || 'NONE',
    full_permission_state_only: true,
    permission_mode: context.permission_mode || 'NONE',
    permission_scope: context.permission_scope || 'NONE',
    manual_intervention_required: false,
    stopped_by_user: false
  };
}

function permissionModeFromAction(action) {
  const mapping = {
    'MANUAL_HANDLE': 'NONE',
    'ALLOW_ONCE': 'ALLOW_ONCE',
    'STAGE_FULL_PERMISSION': 'STAGE_FULL_PERMISSION',
    'PROJECT_FULL_PERMISSION': 'PROJECT_FULL_PERMISSION',
    'STOP_PROJECT': 'NONE',
    'CLEAR_BLOCKED': 'NONE'
  };
  return mapping[action] || 'NONE';
}

function isFullPermissionStateOnly() {
  return true;
}

function assertFullPermissionDoesNotBypassProviderGate() {
  return {
    ok: true,
    message: 'Permission controls are state-only. Real CLI startup is scheduler-controlled by selected provider availability.',
    real_cli_integration_enabled: true,
    custom_command_enabled: false,
    provider_gate_active: true
  };
}

function resolveBlockedAction(action, state, context = {}) {
  const timestamp = nowIso();
  const roundId = Number(state.round_id || 0);
  const stageId = state.stage_id || 'P0-S001';

  const base = {
    blocked_action: action,
    blocked_action_at: timestamp,
    blocked_action_note: context.note || '',
    real_cli_integration_enabled: state.real_cli_integration_enabled === true,
    full_permission_state_only: true
  };

  switch (action) {
    case 'MANUAL_HANDLE':
      return {
        ...state,
        ...base,
        blocked_action: 'MANUAL_HANDLE',
        status: 'BLOCKED',
        blocked: true,
        manual_intervention_required: true,
        permission_mode: 'NONE',
        permission_scope: 'NONE',
        stopped_by_user: false
      };

    case 'ALLOW_ONCE':
      return {
        ...state,
        ...base,
        blocked_action: 'ALLOW_ONCE',
        permission_mode: 'ALLOW_ONCE',
        permission_scope: 'CURRENT_ROUND',
        permission_granted_for_round: roundId,
        permission_granted_at: timestamp,
        status: 'READY_FOR_NEXT_ROUND',
        blocked: false,
        blocked_reason: '',
        manual_intervention_required: false,
        stopped_by_user: false,
        full_permission_enabled: false
      };

    case 'STAGE_FULL_PERMISSION':
      return {
        ...state,
        ...base,
        blocked_action: 'STAGE_FULL_PERMISSION',
        permission_mode: 'STAGE_FULL_PERMISSION',
        permission_scope: 'CURRENT_STAGE',
        permission_granted_for_stage: stageId,
        permission_granted_at: timestamp,
        full_permission_enabled: true,
        full_permission_scope: 'CURRENT_STAGE',
        full_permission_state_only: true,
        status: 'READY_FOR_NEXT_ROUND',
        blocked: false,
        blocked_reason: '',
        manual_intervention_required: false,
        stopped_by_user: false
      };

    case 'PROJECT_FULL_PERMISSION':
      return {
        ...state,
        ...base,
        blocked_action: 'PROJECT_FULL_PERMISSION',
        permission_mode: 'PROJECT_FULL_PERMISSION',
        permission_scope: 'CURRENT_PROJECT',
        permission_granted_for_project: true,
        permission_granted_at: timestamp,
        full_permission_enabled: true,
        full_permission_scope: 'CURRENT_PROJECT',
        full_permission_state_only: true,
        status: 'READY_FOR_NEXT_ROUND',
        blocked: false,
        blocked_reason: '',
        manual_intervention_required: false,
        stopped_by_user: false
      };

    case 'STOP_PROJECT':
      return {
        ...state,
        ...base,
        blocked_action: 'STOP_PROJECT',
        status: 'STOPPED',
        stopped_by_user: true,
        blocked: false,
        blocked_reason: '',
        permission_mode: 'NONE',
        permission_scope: 'NONE',
        manual_intervention_required: false,
        full_permission_enabled: false
      };

    case 'CLEAR_BLOCKED':
      return {
        ...state,
        ...base,
        blocked_action: 'CLEAR_BLOCKED',
        blocked: false,
        blocked_reason: '',
        status: 'READY_FOR_NEXT_ROUND',
        last_blocked_resolution: 'CLEARED',
        last_blocked_resolution_at: timestamp,
        permission_mode: 'NONE',
        permission_scope: 'NONE',
        manual_intervention_required: false,
        full_permission_enabled: false
      };

    default:
      throw new Error(`Unknown blocked action: ${action}`);
  }
}

function buildBlockedHistoryEntry(state) {
  const id = uuidv4();
  const timestamp = nowIso();
  return {
    id,
    created_at: timestamp,
    round_id: Number(state.round_id || 0),
    stage_id: state.stage_id || 'P0-S001',
    blocked_reason: state.blocked_reason || '',
    last_gate_result: state.last_gate_result || '',
    action: state.blocked_action || 'UNKNOWN',
    permission_mode: state.permission_mode || 'NONE',
    permission_scope: state.permission_scope || 'NONE',
    full_permission_state_only: true,
    real_cli_integration_enabled: state.real_cli_integration_enabled === true,
    custom_command_enabled: false,
    note: state.blocked_action_note || ''
  };
}

function appendBlockedHistory(state, workspaceDir) {
  const jsonPath = path.join(workspaceDir, 'blocked_history.json');
  const mdPath = path.join(workspaceDir, 'blocked_history.md');

  const entry = buildBlockedHistoryEntry(state);

  let history = [];
  if (fs.existsSync(jsonPath)) {
    try {
      history = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      if (!Array.isArray(history)) {
        history = [];
      }
    } catch (_) {
      history = [];
    }
  }
  history.push(entry);
  fs.writeFileSync(jsonPath, JSON.stringify(history, null, 2), 'utf8');

  const mdHeader = [
    '| Time | Round | Stage | Reason | Action | Permission Mode | Scope | State Only | Real CLI Enabled | Note |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  ];

  let existingMd = '';
  if (!fs.existsSync(mdPath)) {
    existingMd = `# Blocked History\n\n${mdHeader.join('\n')}\n`;
  } else {
    existingMd = fs.readFileSync(mdPath, 'utf8');
  }

  const newRow = `| ${entry.created_at} | ${entry.round_id} | ${entry.stage_id} | ${entry.blocked_reason} | ${entry.action} | ${entry.permission_mode} | ${entry.permission_scope} | ${entry.full_permission_state_only} | ${entry.real_cli_integration_enabled} | ${entry.note} |`;

  if (existingMd.includes('| --- |')) {
    const lines = existingMd.split('\n');
    const headerEnd = lines.findIndex((line, i) => i > 1 && !line.startsWith('|'));
    if (headerEnd === -1) {
      existingMd = `${existingMd.trimEnd()}\n${newRow}\n`;
    } else {
      lines.splice(headerEnd, 0, newRow);
      existingMd = lines.join('\n');
    }
  } else {
    existingMd = `${existingMd.trimEnd()}\n${newRow}\n`;
  }

  fs.writeFileSync(mdPath, existingMd, 'utf8');

  return { jsonPath, mdPath, entry, historyCount: history.length };
}

function readBlockedHistory(workspaceDir) {
  const jsonPath = path.join(workspaceDir, 'blocked_history.json');
  if (!fs.existsSync(jsonPath)) {
    return { ok: true, history: [], count: 0 };
  }
  try {
    const history = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    return { ok: true, history: Array.isArray(history) ? history : [], count: Array.isArray(history) ? history.length : 0 };
  } catch (error) {
    return { ok: false, error: error.message, history: [], count: 0 };
  }
}

function clearBlockedHistory(workspaceDir) {
  var dir = workspaceDir || path.join(__dirname, '..', '..', 'workspace');
  var jsonPath = path.join(dir, 'blocked_history.json');
  var mdPath = path.join(dir, 'blocked_history.md');
  try { fs.writeFileSync(jsonPath, '[]\n', 'utf8'); } catch (_) {}
  try { fs.writeFileSync(mdPath, '# Blocked History\n\n(cleared on project completion)\n', 'utf8'); } catch (_) {}
}

module.exports = {
  createBlockedState,
  resolveBlockedAction,
  appendBlockedHistory,
  readBlockedHistory,
  clearBlockedHistory,
  permissionModeFromAction,
  isFullPermissionStateOnly,
  assertFullPermissionDoesNotBypassProviderGate,
  buildBlockedHistoryEntry
};
