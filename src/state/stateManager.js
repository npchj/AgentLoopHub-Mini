const fs = require('fs');
const path = require('path');

function resolveWorkspaceDir() {
  if (process.resourcesPath && __dirname.includes('app.asar')) {
    return path.join(path.dirname(process.execPath), 'workspace');
  }
  return path.join(__dirname, '..', '..', 'workspace');
}

const workspaceDir = resolveWorkspaceDir();
const statePath = path.join(workspaceDir, 'state.json');

const defaultState = {
  project_name: 'Untitled AgentLoop Project',
  project_directory: '',
  target_dir: '',
  project_plan: '',
  project_goal: '',
  total_prompt: '',
  decompose_prompt: '',
  round_id: 0,
  stage_id: 'P0-S001',
  status: 'IDLE',
  loopStatus: 'idle',
  loopState: {
    status: 'IDLE',
    semanticStatus: 'IDLE',
    currentRound: 0,
    executionRound: 0,
    currentPhase: '-',
    planStep: '',
    reviewTarget: '',
    recentAudit: '-',
    failureCount: 0,
    consecutiveFailures: 0,
    progress: 0,
    completedRounds: 0,
    plannedRounds: null,
    extended: false,
    extendedReason: '',
    verificationStatus: '',
    promptSource: '',
    supervisorDecision: '-',
    checkpointPath: '',
    projectDir: '',
    targetDir: ''
  },
  currentRound: 0,
  currentPhase: '-',
  recentAudit: '-',
  supervisorDecision: '-',
  last_checkpoint_path: '',
  manual_takeover: false,
  manual_assist_approved: false,
  deterministic_fallback_used: false,
  provider_real_invocation: false,
  partial_provider_blocked: false,
  provider_gate_recovery_path: '',
  activeRunId: '',
  taskQueue: [],
  sentinelCache: {},
  providerResultCache: {},
  provider_result_cache: {},
  displayedLoopState: {
    status: 'IDLE',
    semanticStatus: 'IDLE',
    currentRound: 0,
    executionRound: 0,
    currentPhase: '-',
    planStep: '',
    reviewTarget: '',
    recentAudit: '-',
    failureCount: 0,
    progress: 0,
    completedRounds: 0,
    plannedRounds: null,
    extended: false,
    extendedReason: '',
    verificationStatus: '',
    promptSource: '',
    supervisorDecision: '-',
    checkpointPath: '',
    projectDir: '',
    targetDir: ''
  },
  active_checkpoint_path: '',
  active_checkpoint_run_id: '',
  checkpoint_active: false,
  checkpointActive: false,
  last_failure_review: null,
  last_recovery_plan: null,
  recovery_transition_path: [],
  recovery_history: [],
  last_audit_result: 'INIT',
  fail_count: 0,
  max_fail_count: 3,
  progress_percent: 0,
  planned_rounds: null,
  completed_rounds: 0,
  execution_round: 0,
  semantic_status: 'IDLE',
  extended: false,
  extended_reason: '',
  verification_status: '',
  plan_step: '',
  review_target: '',
  loopTargetRounds: null,
  fresh_builder_context_each_round: true,
  fresh_auditor_context_each_round: true,
  blocked: false,
  finished: false,
  last_packet_status: 'INIT',
  last_memory_update_at: '',
  last_handoff_update_at: '',
  last_next_prompt_update_at: '',
  last_archive_index_update_at: '',
  last_builder_output_path: '',
  last_auditor_output_path: '',
  last_loop_log_path: '',
  last_archive_index_json_path: '',
  last_archive_index_md_path: '',
  next_prompt_reviewed: false,
  next_prompt_reviewed_at: '',
  memory_last_manual_edit_at: '',
  handoff_last_manual_edit_at: '',
  next_prompt_last_manual_edit_at: '',
  last_archive_backfill_at: '',
  archive_index_round_count: 0,
  review_panel_status: 'NEXT_PROMPT_MISSING',
  selected_builder_provider: 'mock',
  selected_auditor_provider: 'mock',
  selected_supervisor_provider: 'mock',
  real_provider_selected: false,
  real_cli_integration_enabled: false,
  real_cli_manual_arm_state: 'DISARMED',
  real_cli_spawn_allowed: false,
  real_cli_dry_run_only: true,
  real_cli_arm_id: '',
  real_cli_arm_run_id: '',
  real_cli_arm_provider_signature: '',
  real_cli_arm_target_dir: '',
  real_cli_arm_expires_at: '',
  real_cli_armed_at: '',
  real_cli_revoked_at: '',
  real_cli_arm_reason: '',
  real_cli_arm_process_session_id: '',
  real_cli_started: false,
  node_pty_started: false,
  real_cli_last_started_at: '',
  real_cli_last_provider: '',
  real_cli_last_role: '',
  real_cli_last_spawn_error: '',
  last_gate_result: 'MOCK_ALLOWED',
  gate_status: 'MOCK_ALLOWED',
  last_gate_checked_at: '',
  attempted_real_provider: false,
  blocked_reason: '',
  blocked_action: '',
  blocked_action_at: '',
  blocked_action_note: '',
  permission_mode: 'NONE',
  permission_scope: 'NONE',
  permission_granted_at: '',
  permission_expires_at: '',
  permission_granted_for_round: 0,
  permission_granted_for_stage: '',
  permission_granted_for_project: false,
  full_permission_enabled: false,
  full_permission_scope: 'NONE',
  full_permission_state_only: true,
  manual_intervention_required: false,
  stopped_by_user: false,
  blocked_history_count: 0,
  last_blocked_resolution: '',
  last_blocked_resolution_at: '',
  mock_runner_mode: 'internal',
  packaged_mock_uses_path_node: false,
  internal_mock_runner_enabled: true,
  last_mock_runner_result: '',
  last_mock_runner_checked_at: '',
  fresh_mock_context_each_round: true,
  mock_session_id: '',
  builder_session_id: '',
  auditor_session_id: '',
  supervisor_session_id: '',
  builder_context_id: '',
  auditor_context_id: '',
  supervisor_context_id: '',
  builder_session_destroyed_at: '',
  auditor_session_destroyed_at: '',
  supervisor_session_destroyed_at: '',
  previous_builder_sessions_destroyed: false,
  previous_auditor_sessions_destroyed: false,
  previous_supervisor_sessions_destroyed: false,
  input_contract_valid: true,
  session_lifecycle_audit_written: false,
  accumulated_runtime_ms: 0,
  last_run_unfinished: false
};

function ensureWorkspace() {
  fs.mkdirSync(path.join(workspaceDir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(workspaceDir, 'archive'), { recursive: true });
}

function isProviderGateBlockedState(state = {}) {
  const loopState = state.loopState || {};
  const status = String(loopState.semanticStatus || state.semantic_status || loopState.status || state.status || '').toUpperCase();
  const phase = String(loopState.currentPhase || state.currentPhase || state.stage_id || '').toUpperCase();
  const reason = String(state.blocked_reason || state.last_gate_result || loopState.recentAudit || '').toUpperCase();
  const activeRun = Boolean(state.activeRunId || state.activeRunDir || state.activeRunName || loopState.runId || loopState.activeRunId);
  const providerGateReason = reason.includes('PROVIDER_GATE') ||
    reason.includes('PARTIAL_PROVIDER_BLOCKED') ||
    reason.includes('REAL_CLI') ||
    reason.includes('REAL_PROVIDER') ||
    state.provider_gate_allowed === false;
  return !activeRun &&
    (status === 'BLOCKED' || state.blocked === true) &&
    (phase === 'PROVIDER_GATE' || phase === 'GATE') &&
    providerGateReason;
}

function clearProviderGateBlockedProgress(state = {}) {
  if (!isProviderGateBlockedState(state)) return state;
  const targetDir = state.target_dir || state.project_directory || state.loopState && state.loopState.targetDir || '';
  const reason = state.blocked_reason || state.last_gate_result || 'PROVIDER_GATE_BLOCKED';
  const loopState = {
    ...state.loopState,
    status: 'BLOCKED',
    semanticStatus: 'BLOCKED',
    currentRound: 0,
    executionRound: 0,
    currentPhase: 'PROVIDER_GATE',
    planStep: '',
    reviewTarget: '',
    recentAudit: reason,
    failureCount: 0,
    consecutiveFailures: 0,
    progress: 0,
    completedRounds: 0,
    plannedRounds: null,
    extended: false,
    extendedReason: '',
    verificationStatus: '',
    promptSource: '',
    supervisorDecision: 'BLOCKED',
    checkpointPath: '',
    projectDir: targetDir,
    targetDir
  };
  return {
    ...state,
    loopStatus: 'blocked',
    loopState,
    displayedLoopState: loopState,
    activeRunId: '',
    currentRound: 0,
    currentPhase: 'PROVIDER_GATE',
    recentAudit: reason,
    supervisorDecision: 'BLOCKED',
    round_id: 0,
    stage_id: 'PROVIDER_GATE',
    last_audit_result: reason,
    fail_count: 0,
    progress_percent: 0,
    planned_rounds: null,
    completed_rounds: 0,
    execution_round: 0,
    semantic_status: 'BLOCKED',
    extended: false,
    extended_reason: '',
    verification_status: '',
    plan_step: '',
    review_target: '',
    loopTargetRounds: null,
    active_checkpoint_path: '',
    active_checkpoint_run_id: '',
    checkpoint_active: false,
    checkpointActive: false
  };
}

function mergeStateDefaults(state = {}) {
  const merged = {
    ...defaultState,
    ...state,
    loopState: {
      ...defaultState.loopState,
      ...(state.loopState || {})
    },
    displayedLoopState: {
      ...defaultState.displayedLoopState,
      ...(state.loopState || {}),
      ...(state.displayedLoopState || {})
    }
  };
  return clearProviderGateBlockedProgress(merged);
}

function readState() {
  ensureWorkspace();

  if (!fs.existsSync(statePath)) {
    writeState(defaultState);
    return mergeStateDefaults(defaultState);
  }

  const raw = fs.readFileSync(statePath, 'utf8');
  return mergeStateDefaults(JSON.parse(raw));
}

function writeState(nextState) {
  ensureWorkspace();
  const cleanState = mergeStateDefaults(nextState);
  fs.writeFileSync(statePath, `${JSON.stringify(cleanState, null, 2)}\n`, 'utf8');
  return cleanState;
}

var _stateLock = false;
function updateState(patch) {
  if (_stateLock) {
    console.warn('[stateManager] updateState called re-entrantly; patch dropped:', Object.keys(patch || {}).join(','));
    return readState();
  }
  _stateLock = true;
  try {
    return writeState({ ...readState(), ...patch });
  } finally {
    _stateLock = false;
  }
}

function resetState() {
  return writeState(defaultState);
}

module.exports = {
  defaultState,
  workspaceDir,
  statePath,
  ensureWorkspace,
  readState,
  writeState,
  updateState,
  resetState
};
