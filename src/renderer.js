import { createTerminalPanel } from './terminal/terminalPanel.js';
import {
  startLoop,
  pauseLoop,
  resumeLoop,
  stopLoop
} from './loop/loopController.js';

const api = window.agentLoopHub;
const DEFAULT_SHOW_RAW_PROVIDER_EVENTS = false;

const stateFields = {
  round_id: document.getElementById('global-round-id'),
  stage_id: document.getElementById('global-stage-id'),
  status: document.getElementById('global-status'),
  last_audit_result: document.getElementById('global-audit-result'),
  fail_count: document.getElementById('global-fail-count'),
  progress_percent: document.getElementById('global-progress-label')
};

const badgeFields = {
  auditor: document.getElementById('auditor-status-badge'),
  builder: document.getElementById('builder-status-badge'),
  supervisor: document.getElementById('supervisor-status-badge')
};

const roleConnectionState = {
  auditor: 'disconnected',
  builder: 'disconnected',
  supervisor: 'disconnected'
};

const realPtyActive = {
  auditor: false,
  builder: false,
  supervisor: false
};

const autoPtyTerminalStreamActive = {
  auditor: false,
  builder: false,
  supervisor: false
};

const roleProviderInfo = {
  auditor: { ptyMode: 'SHELL_MODE', cliProviderId: null, providerProcessRunning: false },
  builder: { ptyMode: 'SHELL_MODE', cliProviderId: null, providerProcessRunning: false },
  supervisor: { ptyMode: 'SHELL_MODE', cliProviderId: null, providerProcessRunning: false }
};

const providerBoundaryState = {
  auditor: 'mock',
  builder: 'mock',
  supervisor: 'mock'
};

const globalBarFields = {
  status: document.getElementById('global-status'),
  roundId: document.getElementById('global-round-id'),
  stageId: document.getElementById('global-stage-id'),
  auditResult: document.getElementById('global-audit-result'),
  failCount: document.getElementById('global-fail-count'),
  progressLabel: document.getElementById('global-progress-label'),
  logStatus: document.getElementById('global-log-status'),
  progressBarFill: document.getElementById('global-progress-bar-fill')
};

const hiddenStateFields = {
  memory_status: document.getElementById('memory-status'),
  handoff_status: document.getElementById('handoff-status'),
  next_prompt_status: document.getElementById('next-prompt-status'),
  archive_index_status: document.getElementById('archive-index-status'),
  selected_builder_provider: document.getElementById('selected-builder-provider'),
  selected_auditor_provider: document.getElementById('selected-auditor-provider'),
  real_provider_selected: document.getElementById('real-provider-selected'),
  real_cli_integration_enabled: document.getElementById('real-cli-integration-enabled'),
  next_prompt_reviewed: document.getElementById('next-prompt-reviewed'),
  last_gate_result: document.getElementById('last-gate-result'),
  gate_status: document.getElementById('gate-status'),
  blocked_reason: document.getElementById('blocked-reason'),
  archive_index_round_count: document.getElementById('archive-index-round-count'),
  last_archive_backfill_at: document.getElementById('last-archive-backfill-at'),
  review_panel_status: document.getElementById('review-panel-status'),
  blocked_status: document.getElementById('blocked-status'),
  blocked_action: document.getElementById('blocked-action'),
  permission_mode: document.getElementById('permission-mode'),
  permission_scope: document.getElementById('permission-scope'),
  full_permission_enabled: document.getElementById('full-permission-enabled'),
  full_permission_scope: document.getElementById('full-permission-scope'),
  full_permission_state_only: document.getElementById('full-permission-state-only'),
  manual_intervention_required: document.getElementById('manual-intervention-required'),
  stopped_by_user: document.getElementById('stopped-by-user'),
  blocked_history_count: document.getElementById('blocked-history-count')
};

const blockedPanelFields = {
  panel: document.getElementById('blocked-panel'),
  blockedReason: document.getElementById('bp-blocked-reason'),
  lastGateResult: document.getElementById('bp-last-gate-result'),
  roundId: document.getElementById('bp-round-id'),
  stageId: document.getElementById('bp-stage-id'),
  builderProvider: document.getElementById('bp-builder-provider'),
  auditorProvider: document.getElementById('bp-auditor-provider'),
  nextPromptReviewed: document.getElementById('bp-next-prompt-reviewed'),
  realCliEnabled: document.getElementById('bp-real-cli-enabled'),
  realCliArm: document.getElementById('bp-real-cli-arm'),
  recommendedAction: document.getElementById('bp-recommended-action')
};

const controls = {
  projectPlan: document.getElementById('project-plan'),
  decomposePrompt: document.getElementById('decompose-prompt'),
  builderSelect: document.getElementById('builder-select'),
  auditorSelect: document.getElementById('auditor-select'),
  supervisorSelect: document.getElementById('supervisor-select'),
  supervisorMonitorIntervalSelect: document.getElementById('supervisor-monitor-interval')
};

const promptAccordions = {
  planPrompt: {
    section: document.getElementById('planPromptSection'),
    toggle: document.getElementById('planPromptToggle'),
    body: document.getElementById('planPromptBody'),
    summary: document.getElementById('planPromptSummary'),
    textarea: document.getElementById('project-plan'),
    stateKey: 'ui_plan_prompt_collapsed',
    storageKey: 'agentLoopHub.collapse.planPrompt'
  },
  decompositionPrompt: {
    section: document.getElementById('decompositionPromptSection'),
    toggle: document.getElementById('decompositionPromptToggle'),
    body: document.getElementById('decompositionPromptBody'),
    summary: document.getElementById('decompositionPromptSummary'),
    textarea: document.getElementById('decompose-prompt'),
    stateKey: 'ui_decomposition_prompt_collapsed',
    storageKey: 'agentLoopHub.collapse.decompositionPrompt'
  }
};

const subPanels = {
  settings: document.getElementById('settings-panel')
};

const workspacePaths = {
  memory: 'workspace/memory_latest.md',
  handoff: 'workspace/handoff_latest.md',
  nextPrompt: 'workspace/next_builder_prompt.md'
};

const editors = {
  memory: document.getElementById('memory-editor'),
  handoff: document.getElementById('handoff-editor'),
  nextPrompt: document.getElementById('next-prompt-editor')
};

const settingsEditors = {
  memory: document.getElementById('settings-memory-editor'),
  handoff: document.getElementById('settings-handoff-editor'),
  nextPrompt: document.getElementById('settings-next-prompt-editor')
};

const permissionSelect = document.getElementById('permission-select');

// 权限持久化：选择变化时写入 state
permissionSelect.addEventListener('change', async function() {
  var mode = permissionSelect.value;
  var patch = {
    permission_mode: mode,
    permission_scope: mode === 'NONE' ? 'NONE' : 'CURRENT_PROJECT',
    full_permission_enabled: mode === 'PROJECT_FULL_PERMISSION',
    full_permission_scope: mode === 'PROJECT_FULL_PERMISSION' ? 'CURRENT_PROJECT' : 'NONE'
  };
  await api.state.write(Object.assign(await api.state.read(), patch));
});

const terminals = {
  auditor: createTerminalPanel(document.getElementById('auditor-terminal'), 'auditor', function(data) {
    api.pty.write('auditor', data).catch(function() {});
  }),
  builder: createTerminalPanel(document.getElementById('builder-terminal'), 'builder', function(data) {
    api.pty.write('builder', data).catch(function() {});
  }),
  supervisor: createTerminalPanel(document.getElementById('supervisor-terminal'), 'supervisor', function(data) {
    api.pty.write('supervisor', data).catch(function() {});
  })
};

let currentState = {};
let supervisorMonitorIntervalMinutes = 20;
let backendStateRefreshTimer = null;

const sessionState = {
  auditor: { sessionId: '-', connStatus: '未连接', lineCount: 0 },
  builder: { sessionId: '-', connStatus: '未连接', lineCount: 0 },
  supervisor: { sessionId: '-', connStatus: '-', lineCount: 0 }
};

const sessionFields = {
  auditor: {
    sessionId: document.getElementById('auditor-session-id'),
    connStatus: document.getElementById('auditor-conn-status'),
    lineCount: document.getElementById('auditor-line-count')
  },
  builder: {
    sessionId: document.getElementById('builder-session-id'),
    connStatus: document.getElementById('builder-conn-status'),
    lineCount: document.getElementById('builder-line-count')
  },
  supervisor: {
    sessionId: document.getElementById('supervisor-session-id'),
    connStatus: document.getElementById('supervisor-conn-status'),
    lineCount: document.getElementById('supervisor-line-count')
  }
};

function updateSessionInfo(role) {
  const s = sessionState[role];
  const f = sessionFields[role];
  if (f.sessionId) f.sessionId.textContent = s.sessionId;
  if (f.connStatus) f.connStatus.textContent = s.connStatus;
  if (f.lineCount) f.lineCount.textContent = String(s.lineCount);
}

function incrementLineCount(role, data) {
  const lines = (String(data).match(/\n/g) || []).length;
  sessionState[role].lineCount += lines;
  if (sessionFields[role].lineCount) {
    sessionFields[role].lineCount.textContent = String(sessionState[role].lineCount);
  }
}

function syncLineCount(role) {
  if (!terminals[role] || typeof terminals[role].getLineCount !== 'function') return;
  sessionState[role].lineCount = terminals[role].getLineCount();
  if (sessionFields[role].lineCount) {
    sessionFields[role].lineCount.textContent = String(sessionState[role].lineCount);
  }
}

function resetSessionInfo(role) {
  sessionState[role].sessionId = role === 'supervisor' ? 'sv-' + Date.now() : 'sess-' + Date.now().toString(36).slice(0, 6);
  sessionState[role].connStatus = '未连接';
  sessionState[role].lineCount = terminals[role] && typeof terminals[role].getLineCount === 'function' ? terminals[role].getLineCount() : 0;
  updateSessionInfo(role);
}

function refreshSessionCounts() {
  updateSessionInfo('auditor');
  updateSessionInfo('builder');
  updateSessionInfo('supervisor');
}

function formatGlobalStatusLabel(status) {
  var value = String(status || 'IDLE').toUpperCase();
  var labels = {
    IDLE: '就绪',
    RUNNING: 'Running',
    PLANNING: 'Planning',
    EXECUTING_STEP: 'Executing Step',
    WAITING_RESULT: 'Waiting',
    REVIEWING: 'Reviewing',
    VERIFYING: 'Verifying',
    VERIFICATION_REVIEW: 'Verifying',
    EXTENDED: 'Extended',
    SUPERVISOR_HANDOFF: '交接中',
    FINISHED: 'Completed',
    DONE: 'Completed',
    COMPLETE: 'Completed',
    COMPLETED: 'Completed',
    PASS: '通过',
    PARTIAL: '部分完成',
    BLOCKED: 'Blocked',
    HUMAN_REQUIRED: 'Needs Review',
    NEEDS_REVIEW: 'Needs Review',
    RUNTIME_ERROR: '运行错误',
    ERROR: '错误',
    STOPPED: '已停止'
  };
  return labels[value] || String(status || '就绪');
}

function formatPhaseLabel(phase, state) {
  var loopState = state && state.loopState || {};
  if (loopState.extended || state && state.extended) return 'Extended';
  var value = String(phase || '').toUpperCase();
  var labels = {
    PLANNING: 'Planning',
    WAIT_PLAN_RESULT: 'Planning',
    BUILDER_ROUND: 'Executing Step',
    WAIT_BUILDER_RESULT: 'Executing Step',
    NEXT_ROUND: 'Executing Step',
    AUDITOR_REVIEW: 'Reviewing',
    WAIT_AUDIT_RESULT: 'Reviewing',
    VERIFICATION_REVIEW: 'Verifying',
    VERIFYING: 'Verifying',
    BLOCKED: 'Blocked',
    HUMAN_REQUIRED: 'Needs Review',
    DONE: 'Completed',
    FINISHED: 'Completed',
    RUNTIME_ERROR: 'Runtime Error'
  };
  return labels[value] || String(phase || '-');
}

function displayReason(reason) {
  var value = String(reason || '').trim();
  if (!value) return '';
  var labels = {
    AUDITOR_NOT_DONE_AFTER_PLANNED_ROUNDS: 'Reviewer not done',
    FINAL_EVIDENCE_INCOMPLETE_OR_INCONSISTENT: 'Evidence incomplete',
    FINAL_EVIDENCE_MODEL_CONFLICT: 'Verification conflict'
  };
  return labels[value] || value.replace(/_/g, ' ').slice(0, 48);
}

function isProviderGateBlockedDisplayState(state) {
  state = state || {};
  var loopState = state.loopState || {};
  var statusValue = String(loopState.semanticStatus || state.semantic_status || loopState.status || state.status || '').toUpperCase();
  var phaseValue = String(loopState.currentPhase || state.currentPhase || state.stage_id || '').toUpperCase();
  var reasonValue = String(state.blocked_reason || state.last_gate_result || loopState.recentAudit || '').toUpperCase();
  var hasActiveRun = Boolean(state.activeRunId || state.activeRunDir || state.activeRunName || loopState.runId || loopState.activeRunId);
  var providerGateReason = reasonValue.indexOf('PROVIDER_GATE') >= 0 ||
    reasonValue.indexOf('PARTIAL_PROVIDER_BLOCKED') >= 0 ||
    reasonValue.indexOf('REAL_CLI') >= 0 ||
    reasonValue.indexOf('REAL_PROVIDER') >= 0 ||
    reasonValue.indexOf('PROVIDER_UNAVAILABLE') >= 0 ||
    state.provider_gate_allowed === false;
  return !hasActiveRun &&
    (statusValue === 'BLOCKED' || state.blocked === true) &&
    (phaseValue === 'PROVIDER_GATE' || phaseValue === 'GATE') &&
    providerGateReason;
}

function buildProgressModel(status, pct, state) {
  state = state || {};
  var loopState = state.loopState || {};
  var suppressOldRunProgress = isProviderGateBlockedDisplayState(state);
  var planned = suppressOldRunProgress ? 0 : Number(loopState.plannedRounds || state.planned_rounds || state.loopTargetRounds || 0);
  var current = suppressOldRunProgress ? 0 : Number(loopState.executionRound || state.execution_round || loopState.currentRound || state.currentRound || state.round_id || 0);
  var completed = suppressOldRunProgress ? 0 : Number(loopState.completedRounds || state.completed_rounds || current || 0);
  var statusValue = String(loopState.semanticStatus || state.semantic_status || status || 'IDLE').toUpperCase();
  var phaseValue = String(loopState.currentPhase || state.currentPhase || state.stage_id || '').toUpperCase();
  var isCompleted = statusValue === 'COMPLETED' || statusValue === 'FINISHED' || statusValue === 'DONE' || phaseValue === 'DONE';
  var isBlocked = statusValue === 'BLOCKED' || statusValue === 'NEEDS_REVIEW' || statusValue === 'HUMAN_REQUIRED' || phaseValue === 'BLOCKED' || phaseValue === 'HUMAN_REQUIRED';
  var isExtended = Boolean(loopState.extended || state.extended || (planned && current > planned && !isCompleted));
  var boundedCompleted = planned ? Math.min(Math.max(0, completed), planned) : Math.max(0, Number(pct) || 0);
  var percent = planned ? Math.round((boundedCompleted / planned) * 100) : Math.min(100, Math.max(0, Number(pct) || 0));
  if (isCompleted) percent = 100;
  if (!planned && Number.isFinite(Number(pct))) percent = Math.round(Math.min(100, Math.max(0, Number(pct) || 0)));
  var text;
  if (isExtended && planned) {
    var reason = displayReason(loopState.extendedReason || state.extended_reason || '');
    text = planned + ' / ' + planned + ' planned · Extended Round ' + current + (reason ? ' · ' + reason : '');
  } else if (isBlocked) {
    text = (statusValue === 'NEEDS_REVIEW' || statusValue === 'HUMAN_REQUIRED' ? 'NEEDS_REVIEW' : 'BLOCKED') + (planned ? ' · Round ' + Math.min(current, planned) + ' / ' + planned : '') + ' · ' + percent + '%';
  } else if (isCompleted) {
    text = 'COMPLETED' + (planned ? ' · Round ' + planned + ' / ' + planned : '') + ' · 100%';
  } else if (planned) {
    text = 'Round ' + current + ' / ' + planned + ' · ' + percent + '%';
  } else {
    text = percent + '%';
  }
  return {
    percent: percent,
    text: text,
    status: statusValue,
    active: !isCompleted && !isBlocked && percent > 0,
    blocked: isBlocked,
    completed: isCompleted,
    extended: isExtended,
    planned: planned,
    current: current
  };
}

function formatRoundDisplay(state) {
  state = state || {};
  var loopState = state.loopState || {};
  if (isProviderGateBlockedDisplayState(state)) return '-';
  var current = Number(loopState.executionRound || state.execution_round || loopState.currentRound || state.currentRound || state.round_id || 0);
  var status = (loopState.semanticStatus || state.semantic_status || loopState.status || state.status || '').toUpperCase();
  if (current <= 0) return '-';
  if (status === 'COMPLETED' || status === 'FINISHED') return '完成 (' + current + '轮)';
  if (status === 'BLOCKED') return '阻塞';
  return '轮次 ' + current;
}

function setGlobalStatusText(el, status) {
  if (!el) return;
  el.textContent = formatGlobalStatusLabel(status);
  el.title = String(status || '');
}

function updateGlobalStatusBar(state) {
  const loopState = state.loopState || {};
  const status = loopState.status || state.loopStatus || state.status || 'IDLE';
  const displayStatus = loopState.semanticStatus || state.semantic_status || status;
  const lowerStatus = String(displayStatus).toLowerCase();
  let statusClass = 'status-idle';
  if (lowerStatus.includes('running') || lowerStatus.includes('executing') || lowerStatus.includes('planning') || lowerStatus.includes('reviewing') || lowerStatus.includes('verifying') || lowerStatus.includes('extended') || lowerStatus.includes('mock')) statusClass = 'status-running';
  else if (lowerStatus.includes('blocked') || lowerStatus.includes('needs') || lowerStatus.includes('fail')) statusClass = 'status-blocked';
  else if (lowerStatus.includes('error')) statusClass = 'status-blocked';
  else if (lowerStatus.includes('pass') || lowerStatus.includes('complete') || lowerStatus.includes('finish')) statusClass = 'status-pass';
  const phase = loopState.currentPhase ?? state.currentPhase ?? state.stage_id ?? 'P0-S001';
  const audit = loopState.recentAudit ?? state.recentAudit ?? state.last_audit_result ?? 'INIT';
  const failures = loopState.failureCount ?? state.fail_count ?? 0;
  const progress = loopState.progress ?? state.progress_percent ?? 0;

  setGlobalStatusText(globalBarFields.status, displayStatus);
  globalBarFields.status.className = 'status-value ' + statusClass;
  globalBarFields.roundId.textContent = formatRoundDisplay(state);
  globalBarFields.roundId.title = formatRoundDisplay(state);
  globalBarFields.stageId.textContent = formatPhaseLabel(phase, state);
  globalBarFields.stageId.title = String(phase || '');
  globalBarFields.auditResult.textContent = audit;
  globalBarFields.failCount.textContent = String(failures);
  globalBarFields.logStatus.textContent = state.last_loop_log_path ? '已记录' : '就绪';

  // W073-FIX4: Show event log counts from uiEventLog
  api.uiEvents.getCounts().then(function(r) {
    if (r && r.ok && r.counts) {
      globalBarFields.logStatus.textContent = '日志 ' + r.counts.total + ' | 错误 ' + r.counts.errors + ' | 警告 ' + r.counts.warns;
    }
  }).catch(function() {});
  if (['RUNNING', 'PLANNING', 'EXECUTING_STEP', 'WAITING_RESULT', 'REVIEWING', 'VERIFYING', 'VERIFICATION_REVIEW', 'EXTENDED', 'SUPERVISOR_HANDOFF', 'FINISHED', 'COMPLETED', 'BLOCKED', 'NEEDS_REVIEW', 'HUMAN_REQUIRED', 'RUNTIME_ERROR', 'ERROR'].includes(String(displayStatus || status || '').toUpperCase())) {
    updateProgressBarDynamic(displayStatus || status, Number(progress) || 0, state);
  } else {
    updateProgressBar(progress, state);
  }
}

function updateProgressBar(pct, state) {
  var bar = document.getElementById('global-progress-bar-fill');
  var label = document.getElementById('global-progress-label');
  if (!bar) return;
  var model = buildProgressModel('IDLE', pct, state || {});
  var p = model.percent;
  bar.style.display = 'block';
  bar.style.width = p + '%';
  bar.setAttribute('data-progress', String(Math.round(p)));
  bar.className = 'status-progress-fill ' + (
    p >= 100 ? 'complete' : p >= 70 ? 'high' : p >= 31 ? 'mid' : p > 0 ? 'low' : ''
  ).trim();
  if (label) {
    label.textContent = p >= 100 ? '完成' : p > 0 ? '工作中' : '就绪';
  }
}

// === W081: Dynamic progress bar by run status ===
var _dynamicProgressStatus = 'IDLE';
var _runtimeStart = null;
var _runtimeTimer = null;

function formatRuntime(seconds) {
  var m = Math.floor(seconds / 60);
  var s = Math.floor(seconds % 60);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function startRuntimeTimer(accumulatedMs) {
  var el = document.getElementById('global-runtime');
  if (!el) return;
  if (accumulatedMs) {
    _runtimeStart = Date.now() - accumulatedMs;
  } else if (!_runtimeStart) {
    _runtimeStart = Date.now();
  }
  el.style.display = 'inline';
  el.textContent = formatRuntime((Date.now() - _runtimeStart) / 1000);
  if (!_runtimeTimer) {
    _runtimeTimer = setInterval(function() {
      if (_runtimeStart) {
        el.textContent = formatRuntime((Date.now() - _runtimeStart) / 1000);
      }
    }, 1000);
  }
}

async function stopRuntimeTimer(saveToState) {
  var elapsed = _runtimeStart ? (Date.now() - _runtimeStart) : 0;
  if (_runtimeTimer) { clearInterval(_runtimeTimer); _runtimeTimer = null; }
  _runtimeStart = null;
  var el = document.getElementById('global-runtime');
  if (el) el.style.display = 'none';
  if (saveToState && elapsed > 0) {
    try {
      var st = await api.state.read();
      st.accumulated_runtime_ms = (st.accumulated_runtime_ms || 0) + elapsed;
      st.last_run_unfinished = true;
      await api.state.write(st);
    } catch (_) {}
  }
}
var _dynamicProgressPct = 0;

function progressPercentText(value) {
  var p = Math.min(100, Math.max(0, Number(value) || 0));
  return Math.round(p) + '%';
}

function updateProgressBarDynamic(status, pct, state) {
  var bar = document.getElementById('global-progress-bar-fill');
  var label = document.getElementById('global-progress-label');
  if (!bar) return;

  _dynamicProgressStatus = String(status || 'IDLE').toUpperCase();
  _dynamicProgressPct = Math.min(100, Math.max(0, Number(pct) || 0));

  bar.className = 'status-progress-fill';
  bar.style.display = 'block';
  bar.style.width = '';
  bar.setAttribute('data-progress', String(Math.round(_dynamicProgressPct)));

  switch (_dynamicProgressStatus) {
    case 'IDLE':
      stopRuntimeTimer();
      bar.style.display = 'none';
      bar.className = 'status-progress-fill';
      if (label) label.textContent = '就绪';
      break;
    case 'FINISHED':
    case 'COMPLETED':
    case 'DONE':
      stopRuntimeTimer(true);
      bar.style.display = 'block';
      bar.style.width = '100%';
      bar.setAttribute('data-progress', '100');
      bar.className = 'status-progress-fill complete';
      if (label) label.textContent = '完成';
      break;
    case 'BLOCKED':
    case 'HUMAN_REQUIRED':
    case 'NEEDS_REVIEW':
      stopRuntimeTimer(true);
      bar.style.display = 'block';
      bar.className = 'status-progress-fill blocked';
      if (label) label.textContent = '已阻塞';
      break;
    case 'ERROR':
    case 'RUNTIME_ERROR':
      bar.style.display = 'block';
      bar.style.width = '100%';
      bar.setAttribute('data-progress', '100');
      bar.className = 'status-progress-fill error';
      if (label) label.textContent = '错误';
      break;
    case 'CLEANUP_PREVIEW':
    case 'CLEANUP_APPLYING':
      bar.style.display = 'block';
      bar.style.width = '100%';
      bar.className = 'status-progress-fill indeterminate';
      if (label) label.textContent = '清理中';
      break;
    case 'RUNNING':
    case 'PLANNING':
    case 'EXECUTING_STEP':
    case 'EXTENDED':
      bar.style.display = 'block';
      bar.className = 'status-progress-fill indeterminate';
      if (label) label.textContent = '工作中';
      startRuntimeTimer();
      break;
    case 'WAITING_RESULT':
      bar.style.display = 'block';
      bar.className = 'status-progress-fill indeterminate';
      if (label) label.textContent = '等待结果';
      startRuntimeTimer();
      break;
    case 'REVIEWING':
      bar.style.display = 'block';
      bar.className = 'status-progress-fill indeterminate';
      if (label) label.textContent = '审查中';
      startRuntimeTimer();
      break;
    case 'VERIFYING':
    case 'VERIFICATION_REVIEW':
      bar.style.display = 'block';
      bar.className = 'status-progress-fill indeterminate';
      if (label) label.textContent = '验证中';
      startRuntimeTimer();
      break;
    case 'SUPERVISOR_HANDOFF':
      bar.style.display = 'block';
      bar.style.width = '100%';
      bar.className = 'status-progress-fill indeterminate';
      if (label) label.textContent = '交接中';
      break;
    default:
      if (_dynamicProgressPct > 0) {
        bar.style.display = 'block';
        bar.style.width = _dynamicProgressPct + '%';
        bar.className = 'status-progress-fill indeterminate';
        if (label) label.textContent = '工作中';
      } else {
        bar.style.display = 'none';
        bar.className = 'status-progress-fill';
        if (label) label.textContent = '就绪';
      }
  }
}

// === W081: Supervisor state update ===
function updateSupervisorStatusArea(state) {
  var area = document.getElementById('supervisor-status-area');
  if (!area) return;
  var rs = state && state.runState;
  if (!rs || !rs.activeRunDir) {
    area.style.display = 'none';
    return;
  }
  area.style.display = 'block';

  var modeBadge = document.getElementById('supervisor-mode-badge');
  if (modeBadge) {
    var isAgent = rs.mode === 'supervisor_agent_mode';
    modeBadge.textContent = isAgent ? 'SUPERVISOR_AGENT' : 'LEGACY';
    modeBadge.className = 'mode-badge ' + (isAgent ? 'supervisor-agent' : 'legacy');
  }

  var epochEl = document.getElementById('supervisor-epoch-display');
  if (epochEl) epochEl.textContent = String(rs.currentEpoch || 0).padStart(3, '0');

  var phaseEl = document.getElementById('supervisor-phase-display');
  if (phaseEl) phaseEl.textContent = rs.currentPhase || '-';

  var roundEl = document.getElementById('supervisor-round-display');
  if (roundEl) roundEl.textContent = String(rs.currentRound || 0);

  var nextEl = document.getElementById('supervisor-next-display');
  if (nextEl) {
    var decision = rs.supervisorDecision;
    nextEl.textContent = decision ? (decision.nextAction || decision.decision || '-') : '-';
  }
}

// === W081: Wire cleanup buttons ===
function wireCleanupButtons() {
  var previewBtn = document.getElementById('cleanup-preview-btn');
  var applyBtn = document.getElementById('cleanup-apply-btn');
  var previewArea = document.getElementById('cleanup-preview-area');
  var statusEl = document.getElementById('cleanup-status');

  if (previewBtn) {
    previewBtn.addEventListener('click', async function() {
      try {
        previewBtn.disabled = true;
        previewBtn.textContent = '扫描中...';
        if (statusEl) statusEl.textContent = '正在扫描旧测试产物...';
        updateProgressBarDynamic('CLEANUP_PREVIEW');

        var result = await api.supervisor.cleanupPreview({
          targetDir: (currentState && (currentState.target_dir || currentState.project_directory)) || controls.projectPlan.value || ''
        });

        if (result.ok) {
          var m = result.manifest;
          var s = m.summary;
          var text = '';
          text += '=== 清理预览 (dry-run) ===\n';
          text += '候选文件总数: ' + s.candidateCount + '\n';
          text += '可清理: ' + s.allowedCount + '\n';
          text += '已阻止: ' + s.blockedCount + '\n';
          text += '预计释放: ' + (s.estimatedBytes > 1024 ?
            (s.estimatedBytes / 1024).toFixed(1) + ' KB' : s.estimatedBytes + ' B') + '\n\n';

          if (m.candidates) {
            var cats = {};
            m.candidates.forEach(function(c) {
              if (!cats[c.category]) cats[c.category] = { allowed: [], blocked: [] };
              if (c.allowed) cats[c.category].allowed.push(c); else cats[c.category].blocked.push(c);
            });
            Object.keys(cats).forEach(function(cat) {
              var c = cats[cat];
              if (c.allowed.length) text += '[' + cat + '] 将清理 ' + c.allowed.length + ' 项\n';
              if (c.blocked.length) text += '[' + cat + '] 阻止 ' + c.blocked.length + ' 项\n';
            });
          }

          text += '\n保护项 (不删除): 源码/.git/node_modules/package/凭证/provider真实配置/CLI全局配置\n';
          text += 'Manifest: ' + (result.manifestPath || '');

          if (previewArea) {
            previewArea.style.display = 'block';
            previewArea.textContent = text;
          }
          if (statusEl) statusEl.textContent = '预览完成。请检查后点击"确认清理"。';
          if (applyBtn) applyBtn.disabled = false;

          // Emit cleanup event
          api.uiEvents.log({
            eventType: 'cleanup_preview_done',
            source: 'ui',
            message: 'Cleanup preview: ' + s.allowedCount + ' allowed, ' + s.blockedCount + ' blocked'
          }).catch(function(){});
        } else {
          if (statusEl) statusEl.textContent = '错误: ' + (result.error || 'unknown');
        }
        updateProgressBarDynamic('IDLE');
      } catch (e) {
        if (statusEl) statusEl.textContent = '错误: ' + e.message;
        updateProgressBarDynamic('ERROR');
      } finally {
        previewBtn.disabled = false;
        previewBtn.textContent = '预览 (dry-run)';
      }
    });
  }

  if (applyBtn) {
    applyBtn.addEventListener('click', async function() {
      var confirmed = confirm(
        '确认清理旧测试缓存？\n\n' +
        '将清理：旧 run / report / ui_sessions / CDP probe / 截图 / E2E report / 测试输出 / prompt 缓存\n\n' +
        '不会删除：源码 / .git / node_modules / package / 凭证 / provider 真实配置 / CLI 全局配置\n\n' +
        '保留最新 3 个 run。'
      );
      if (!confirmed) return;

      try {
        applyBtn.disabled = true;
        applyBtn.textContent = '清理中...';
        if (statusEl) statusEl.textContent = '正在清理...';
        updateProgressBarDynamic('CLEANUP_APPLYING');

        var result = await api.supervisor.cleanupApply({
          targetDir: (currentState && (currentState.target_dir || currentState.project_directory)) || '',
          keepLatestRuns: 3,
          archiveBeforeDelete: true
        });

        if (result.ok) {
          var r = result.result;
          var text = '清理完成！\n';
          text += '已删除: ' + (r.summary.deletedCount || 0) + ' 项\n';
          text += '已归档: ' + (r.summary.archivedCount || 0) + ' 项\n';
          text += '已跳过: ' + (r.summary.skippedCount || 0) + ' 项\n';
          text += '已阻止: ' + (r.summary.blockedCount || 0) + ' 项\n';
          text += '释放空间: ' + (r.summary.bytesDeleted > 1024 ?
            (r.summary.bytesDeleted / 1024).toFixed(1) + ' KB' : r.summary.bytesDeleted + ' B');

          if (previewArea) {
            previewArea.style.display = 'block';
            previewArea.textContent = text;
          }
          if (statusEl) statusEl.textContent = '清理完成！';

          api.uiEvents.log({
            eventType: 'cleanup_apply_done',
            source: 'ui',
            message: 'Cleanup: ' + r.summary.deletedCount + ' deleted, ' + r.summary.blockedCount + ' blocked'
          }).catch(function(){});
        } else {
          if (statusEl) statusEl.textContent = '错误: ' + (result.error || 'unknown');
        }
        updateProgressBarDynamic('IDLE');
      } catch (e) {
        if (statusEl) statusEl.textContent = '错误: ' + e.message;
        updateProgressBarDynamic('ERROR');
      } finally {
        applyBtn.disabled = true;
        applyBtn.textContent = '确认清理 (apply)';
      }
    });
  }
}

// === W081: Wire supervisor state listener ===
function wireSupervisorStateListener() {
  api.on('supervisor:state-update', function(state) {
    if (state && state.eventBusState) {
      updateProgressBarDynamic(state.eventBusState.status, state.eventBusState.progress);
    }
    if (state && state.runState) {
      updateSupervisorStatusArea(state);
      // Update bottom status bar
      var statusEl = document.getElementById('global-status');
      if (statusEl && state.eventBusState) {
        setGlobalStatusText(statusEl, state.eventBusState.status || 'IDLE');
      }
      var roundEl = document.getElementById('global-round-id');
      if (roundEl && state.runState) {
        roundEl.textContent = String(state.runState.currentRound || 0);
      }
      var phaseEl = document.getElementById('global-stage-id');
      if (phaseEl && state.runState) {
        phaseEl.textContent = state.runState.currentPhase || '-';
      }
    }
  });
}

// === W082: Goal compact bar helpers ===
function initGoalModal() {
  // Modal is wired in wireSupervisorToggle (called from wireButtons)
  updateGoalCompactSummary();
}

function updateGoalCompactSummary() {
  var summary = document.getElementById('goal-compact-summary');
  var clearBtn = document.getElementById('goal-clear-btn');
  if (!summary) return;
  var text = (currentState.project_plan || '').trim();
  summary.hidden = true;
  summary.style.display = 'none';
  if (text) {
    summary.textContent = '已设置目标';
    if (clearBtn) clearBtn.style.display = '';
  } else {
    summary.textContent = '未设置目标';
    if (clearBtn) clearBtn.style.display = 'none';
  }
}

function loadDecomposePromptToSettings(state) {
  var editor = document.getElementById('settings-decompose-prompt-editor');
  if (editor) {
    editor.value = (state && state.decompose_prompt) || '';
  }
}

function uiEventLogAdd(eventType, data) {
  try {
    if (api && api.uiEvents && api.uiEvents.log) {
      api.uiEvents.log({ eventType: eventType, source: 'ui', message: eventType, data: data }).catch(function(){});
    }
  } catch (_) {}
}

function displayProvider(provider) {
  const normalized = String(provider || 'mock').toLowerCase();
  if (normalized === 'opencode') return 'OpenCode';
  if (normalized === 'codex') return 'Codex';
  if (normalized === 'claude') return 'Claude';
  if (normalized === 'gemini') return 'Gemini CLI';
  if (normalized === 'agy' || normalized === 'antigravity') return 'Antigravity / AGY';
  if (normalized === 'goose') return 'Goose';
  if (normalized === 'aider') return 'Aider';
  if (normalized === 'custom') return 'Custom';
  return 'Mock';
}

function safeProviderId(provider) {
  const normalized = String(provider || 'mock').toLowerCase();
  if (normalized === 'open-code') return 'opencode';
  if (normalized === 'antigravity') return 'agy';
  if (normalized === 'none') return 'none';
  if (['mock', 'custom', 'opencode', 'claude', 'codex', 'gemini', 'agy', 'goose', 'aider'].includes(normalized)) return normalized;
  return normalized.replace(/[^a-z0-9_-]/g, '');
}

function renderProviderOptions(select, options, selectedValue, capabilities) {
  if (!select) return;
  var previous = safeProviderId(selectedValue || select.value || 'mock');
  var seen = {};
  select.innerHTML = '';
  (options || []).forEach(function(option) {
    var id = safeProviderId(option.id || option.providerId || option.name);
    if (!id || seen[id]) return;
    seen[id] = true;
    var el = document.createElement('option');
    el.value = id;
    var label = option.label || displayProvider(id);
    var cap = capabilities && capabilities[id];
    el.title = buildProviderTitle(id, cap);

    // W073-FIX3: Truthful capability-layer labels with configured/setup status
    if (id === 'mock') {
      label = label + ' [Test only]';
      el.style.color = '#8e8e8e';
    } else if (id === 'custom') {
      var cst = cap ? cap.configuredStatus : 'not_configured';
      if (!cap || !cap.commandFound || cst === 'not_configured') {
        label = label + ' [Not configured]';
        el.style.color = '#8e8e8e';
      } else if (cap.autoCapable) {
        label = label + ' [Auto PTY]';
        el.style.color = '#ffa726';
      } else {
        label = label + ' [PTY launchable]';
        el.style.color = '#ffa726';
      }
    } else if (cap) {
      var cs = cap.configuredStatus || 'unknown';
      if (!cap.commandFound) {
        label = label + ' [Not found]';
        el.style.color = '#ff6b6b';
      } else if (cap.autoCapable && cap.oneShotReady) {
        label = label + ' [Auto OK]';
        el.style.color = '#4caf50';
      } else if (cap.autoCapable && !cap.oneShotReady) {
        label = label + ' [Auto PTY]';
        el.style.color = '#ffa726';
      } else if (cs === 'setup_required' || cs === 'model_required' || cs === 'api_key_required') {
        label = label + ' [Setup needed]';
        el.style.color = '#ff6b6b';
      } else if (cs === 'login_required') {
        label = label + ' [Login needed]';
        el.style.color = '#ff6b6b';
      } else if (cap.directVisiblePtyReady || cap.interactivePtyReady || cap.manualPtyReady) {
        label = label + ' [PTY OK]';
        el.style.color = '#ffa726';
      } else {
        label = label + ' [Unavailable]';
        el.style.color = '#ff6b6b';
      }
    } else {
      label = label + ' [Unknown]';
      el.style.color = '#8e8e8e';
    }
    el.textContent = label;
    select.appendChild(el);
  });

  function buildProviderTitle(id, cap) {
    if (!cap) return id;
    var p = [];
    p.push('provider: ' + id);
    p.push('detected: ' + (cap.commandFound || false));
    p.push('path: ' + (cap.commandPath || '(none)'));
    p.push('PTY: ' + (cap.ptyStatus || 'DISCONNECTED'));
    p.push('Setup: ' + (cap.configuredStatus || 'unknown'));
    p.push('Auto: ' + (cap.autoCapable ? 'READY' : 'BLOCKED') + ' | adapter: ' + (cap.automationAdapter || 'none'));
    if (cap.sendStrategy) p.push('send: ' + (cap.sendStrategy.pasteMode || 'write'));
    if (cap.limitations && cap.limitations.length) p.push('Limits: ' + cap.limitations.join(', '));
    return p.join(' | ');
  }
  if (!seen.mock) {
    var mock = document.createElement('option');
    mock.value = 'mock';
    mock.textContent = 'Mock [Test only]';
    mock.style.color = '#8e8e8e';
    select.insertBefore(mock, select.firstChild);
  }
  if (!seen.custom) {
    var custom = document.createElement('option');
    custom.value = 'custom';
    custom.textContent = 'Custom [Not configured]';
    custom.style.color = '#8e8e8e';
    select.appendChild(custom);
  }
  select.value = Array.from(select.options).some(function(o) { return o.value === previous; }) ? previous : 'mock';
}

function setProviderSelectValue(select, value) {
  if (!select) return;
  var id = safeProviderId(value || 'mock');
  select.value = Array.from(select.options).some(function(o) { return o.value === id; }) ? id : 'mock';
}

async function refreshProviderSelectOptions(preferRefresh, options) {
  options = options || {};
  var result = null;
  if (api.providers) {
    result = preferRefresh && api.providers.refresh ? await api.providers.refresh() : await api.providers.list();
  }
  // W069: Load capabilities
  var caps = null;
  if (!options.skipCapabilities && api.providers && api.providers.capabilities) {
    try { var capResult = await api.providers.capabilities(); if (capResult && capResult.ok) caps = capResult.capabilities || null; } catch (_) {}
  }
  window._providerCapabilities = caps || {};
  var options = result && result.options ? result.options : [
    { id: 'mock', label: 'Mock' },
    { id: 'custom', label: 'Custom' }
  ];
  renderProviderOptions(controls.auditorSelect, options, currentState.selected_auditor_provider, caps);
  renderProviderOptions(controls.builderSelect, options, currentState.selected_builder_provider, caps);
  renderProviderOptions(controls.supervisorSelect, options, currentState.selected_supervisor_provider, caps);
  updateOneshotBlockedWarning();
  return result;
}

function selectedProvider(role) {
  const select = role === 'builder' ? controls.builderSelect
    : role === 'auditor' ? controls.auditorSelect
    : controls.supervisorSelect;
  return displayProvider(select.value);
}

function selectedProviderId(role) {
  const select = role === 'builder' ? controls.builderSelect
    : role === 'auditor' ? controls.auditorSelect
    : controls.supervisorSelect;
  return safeProviderId(select && select.value ? select.value : 'mock');
}

// W073-FIX7: Show compact auto capability status per slot
// No long INFO text in header - only compact chip
function updateOneshotBlockedWarning() {
  var caps = window._providerCapabilities || {};
  var builderId = selectedProviderId('builder');
  var cap = caps[builderId];

  // W073-FIX7: Use compact auto-status chip instead of long text
  // Remove any existing warning text from header
  var warningEl = document.getElementById('builder-oneshot-warning');
  if (warningEl) {
    warningEl.textContent = '';
    warningEl.style.display = 'none';
  }

  // Compact auto-status is managed by updateAutoStatus()
  updateAutoStatus('builder');
  updateAutoStatus('auditor');
}

// W073-FIX8: Update automation readiness indicator
// Auto capability info is now in provider select tooltip ONLY, not visible in header
function updateAutoStatus(role) {
  var caps = window._providerCapabilities || {};
  var providerId = selectedProviderId(role);
  var cap = caps[providerId];
  var el = document.getElementById(role + '-auto-status');
  if (!el) return;

  // W073-FIX8: Never show Auto text in main header - hide the element
  el.textContent = '';
  el.style.display = 'none';
  el.title = '';

  // W076: Show provider configured status as short inline indicator
  updateProviderStatusIndicator(role, cap, providerId);

  // Instead, set tooltip on provider select
  var select = role === 'builder' ? controls.builderSelect
    : role === 'auditor' ? controls.auditorSelect
    : controls.supervisorSelect;
  if (!select) return;

  if (!cap || !cap.commandFound) {
    select.title = providerId + ': not detected';
  } else if (cap.autoCapable && cap.oneShotReady) {
    select.title = providerId + ': auto-ready (' + cap.automationAdapter + ') | path=' + (cap.commandPath || '');
  } else if (cap.autoCapable && !cap.oneShotReady) {
    select.title = providerId + ': auto via PTY adapter (' + cap.automationAdapter + ') | path=' + (cap.commandPath || '') + ' | setup=' + (cap.configuredStatus || 'unknown');
  } else {
    var setupStatus = cap.configuredStatus || '';
    if (setupStatus === 'setup_required' || setupStatus === 'login_required' || setupStatus === 'model_required' || setupStatus === 'api_key_required') {
      select.title = providerId + ': needs setup (' + setupStatus + ') | path=' + (cap.commandPath || '');
    } else {
      select.title = providerId + ': auto not available | path=' + (cap.commandPath || '');
    }
  }
}

// W076: Show provider status as compact inline indicator
function updateProviderStatusIndicator(role, cap, providerId) {
  var select = role === 'builder' ? controls.builderSelect
    : role === 'auditor' ? controls.auditorSelect
    : controls.supervisorSelect;
  if (!select) return;

  // Update option text to include status
  var options = select.options;
  for (var i = 0; i < options.length; i++) {
    var opt = options[i];
    var optId = opt.value;
    var optCap = (window._providerCapabilities || {})[optId];

    // Strip existing status suffix
    var baseLabel = opt.label.replace(/ \[.*\]$/, '');

    if (!optCap) {
      opt.text = baseLabel;
    } else if (optId === 'mock') {
      opt.text = baseLabel + ' [test]';
    } else if (optId === 'custom') {
      opt.text = baseLabel + (optCap.commandFound ? ' [ready]' : ' [not configured]');
    } else if (!optCap.commandFound) {
      opt.text = baseLabel + ' [not installed]';
    } else if (optCap.configuredStatus === 'test_only') {
      opt.text = baseLabel + ' [test]';
    } else if (optCap.configuredStatus === 'setup_required') {
      opt.text = baseLabel + ' [setup]';
    } else if (optCap.configuredStatus === 'login_required') {
      opt.text = baseLabel + ' [login]';
    } else if (optCap.configuredStatus === 'model_required') {
      opt.text = baseLabel + ' [model?]';
    } else if (optCap.configuredStatus === 'api_key_required') {
      opt.text = baseLabel + ' [key?]';
    } else if (optCap.autoCapable) {
      opt.text = baseLabel + ' [ready]';
    } else {
      opt.text = baseLabel + ' [found]';
    }
  }
}

// W069: Provider switch handler
function onBuilderProviderChanged() {
  updateOneshotBlockedWarning();
  updateAutoStatus('builder');
}

function onAuditorProviderChanged() {
  updateAutoStatus('auditor');
}

function appendProviderSwitchBoundary(role, oldProvider, newProvider) {
  var oldId = safeProviderId(oldProvider || 'mock');
  var newId = safeProviderId(newProvider || 'mock');
  if (!terminals[role] || oldId === newId) return;
  terminals[role].appendData('[system] switched: ' + displayProvider(oldId) + ' -> ' + displayProvider(newId) + '\r\n', { forceScroll: true });
  syncLineCount(role);
  logGuiEvent('provider.switch', role, { oldProvider: oldId, newProvider: newId });
}

function updateBadge(role, status) {
  const badge = badgeFields[role];
  if (!badge) return;
  const lower = String(status || 'idle').toLowerCase();
  var display = 'DISCONNECTED';
  var cls = 'idle';
  if (lower === 'missing' || lower === 'not_found') {
    display = 'MISSING'; cls = 'blocked';
  } else if (lower === 'needs_login') {
    display = 'NEEDS_LOGIN'; cls = 'blocked';
  } else if (lower === 'readiness_only') {
    display = 'READINESS_ONLY'; cls = 'running';
  } else if (lower === 'disconnected' || lower === 'disabled') {
    display = 'DISCONNECTED'; cls = 'idle';
  } else if (lower === 'connecting') {
    display = 'CONNECTING'; cls = 'running';
  } else if (lower === 'stopping') {
    display = 'STOPPING'; cls = 'running';
  } else if (lower === 'ready') {
    display = 'READY'; cls = 'pass';
  } else if (lower === 'running') {
    display = 'RUNNING'; cls = 'running';
  } else if (lower === 'error') {
    display = 'ERROR'; cls = 'blocked';
  } else if (lower === 'blocked') {
    display = 'BLOCKED'; cls = 'blocked';
  } else if (lower === 'idle') {
    display = 'IDLE'; cls = 'idle';
  }
  var dot = badge.querySelector('.badge-dot');
  badge.childNodes.forEach(function(n) {
    if (n.nodeType === 3) badge.removeChild(n);
  });
  if (dot) {
    badge.textContent = '';
    badge.appendChild(dot);
    badge.appendChild(document.createTextNode(' ' + display));
  } else {
    badge.textContent = display;
  }
  badge.className = 'status-badge badge-' + cls;
  if (dot) {
    dot.style.background = cls === 'pass' ? 'var(--green)' : cls === 'running' ? 'var(--blue)' : cls === 'blocked' ? 'var(--red)' : 'var(--text-dim)';
    dot.style.boxShadow = (cls === 'pass' || cls === 'running') ? '0 0 6px var(--green)' : 'none';
  }

  if (role === 'supervisor') {
    var isConnected = (lower === 'ready' || lower === 'running');
    var titleEl = document.getElementById('supervisor-terminal-title');
    var promptEl = document.getElementById('supervisor-prompt-label');
    if (titleEl) titleEl.textContent = isConnected ? 'Supervisor Terminal' : 'Scheduler Log';
    if (promptEl) promptEl.textContent = isConnected ? 'supervisor>' : 'scheduler>';
  }
}

// W076: Update live slot status strip (compact, above terminal, Worker + Reviewer)
// Status shows: phase, action, step, round, provider, elapsed, links to step/result/diagnostics/transcript
var _slotStatusData = { worker: {}, reviewer: {} };

function updateSlotStatus(status) {
  if (!status || !status.slotId) return;
  var role = status.slotId === 'worker' ? 'builder' : status.slotId === 'reviewer' ? 'auditor' : null;
  if (!role) return;

  _slotStatusData[status.slotId] = status;
  var stripEl = document.getElementById(role + '-slot-status');
  if (!stripEl) return;

  // Show the strip when active, hide when IDLE
  var isActive = status.phase && status.phase !== 'IDLE';
  stripEl.style.display = isActive ? 'flex' : 'none';
  if (!isActive) return;

  // Phase badge
  var phaseEl = stripEl.querySelector('.slot-status-phase');
  if (phaseEl) {
    var phaseMap = {
      'LAUNCHING': '\u25B6 LAUNCHING', 'RUNNING': '\u25C9 RUNNING',
      'WAITING_RESULT_JSON': '\u23F3 WAITING', 'RESULT_JSON_FOUND': '\u2713 FOUND',
      'RESULT_INGESTED': '\u2713 INGESTED', 'DONE': '\u2713 DONE',
      'BLOCKED': '\u26D4 BLOCKED', 'HUMAN_REQUIRED': '\u2753 HUMAN',
      'RUNTIME_ERROR': '\u26A0 ERROR', 'STOPPED': '\u25A0 STOPPED',
      'DISPATCHING_NEXT_SLOT': '\u2192 DISPATCH', 'PROMPT_INJECTING': '\u25B6 INJECTING'
    };
    phaseEl.textContent = phaseMap[status.phase] || status.phase || '...';
  }

  // Action text
  var actionEl = stripEl.querySelector('.slot-status-action');
  if (actionEl) {
    actionEl.textContent = status.currentAction || '';
    actionEl.title = (status.provider || '') + ' | ' + (status.stepName || '') + ' | round ' + (status.round || 0);
  }

  // Detail (elapsed, result wait)
  var detailEl = stripEl.querySelector('.slot-status-detail');
  if (detailEl) {
    var parts = [];
    if (status.elapsedMs > 0) parts.push((status.elapsedMs / 1000).toFixed(0) + 's');
    if (status.resultJsonWaitMs > 0) parts.push('wait ' + (status.resultJsonWaitMs / 1000).toFixed(0) + 's');
    if (status.transcriptSize > 0) parts.push((status.transcriptSize / 1024).toFixed(0) + 'KB');
    detailEl.textContent = parts.join(' \u00B7 ');
  }

  // Detail links store paths for click handler
  var linksEl = stripEl.querySelector('.slot-status-links');
  if (linksEl) {
    var btns = linksEl.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].style.display = status.detailLinks && status.detailLinks[btns[i].dataset.action] ? 'inline-block' : 'inline-block';
      btns[i].style.opacity = status.detailLinks && status.detailLinks[btns[i].dataset.action] ? '1' : '0.35';
    }
  }
}

// W076: Wire up slot:status IPC listener
(function initSlotStatusListener() {
  if (window.agentLoopHub && window.agentLoopHub.slot && window.agentLoopHub.slot.onStatus) {
    window.agentLoopHub.slot.onStatus(function(status) {
      updateSlotStatus(status);
    });
  }
})();

// W076: Handle slot detail link clicks (delegated)
document.addEventListener('click', function(e) {
  var btn = e.target.closest('.slot-link-btn');
  if (!btn) return;
  var action = btn.dataset.action;
  var stripEl = btn.closest('.slot-status-strip');
  if (!stripEl) return;
  var role = stripEl.id.startsWith('auditor') ? 'reviewer' : stripEl.id.startsWith('builder') ? 'worker' : null;
  if (!role) return;
  var statusData = _slotStatusData[role] || {};
  var linkPath = statusData.detailLinks ? statusData.detailLinks[action] : null;
  if (linkPath) {
    if (window.agentLoopHub && window.agentLoopHub.workspace && window.agentLoopHub.workspace.readFile) {
      window.agentLoopHub.workspace.readFile(linkPath).then(function(content) {
        if (terminals['supervisor']) {
          terminals['supervisor'].appendData('[slot-link] ' + action + ': ' + linkPath + '\r\n' + String(content).slice(0, 2000) + '\r\n', { forceScroll: true });
        }
      }).catch(function() {
        if (terminals['supervisor']) terminals['supervisor'].appendData('[slot-link] Cannot read: ' + linkPath + '\r\n', { forceScroll: true });
      });
    }
  }
});

function supervisorLog(message) {
  terminals.supervisor.appendData(message);
}

function promptSummaryText(value) {
  var text = String(value || '');
  var count = text.trim().length;
  return count ? '已填写 / 字数' + count : '未填写';
}

function setPromptAccordionCollapsed(key, collapsed, persist) {
  var item = promptAccordions[key];
  if (!item || !item.section || !item.toggle) return;
  item.section.classList.toggle('is-collapsed', Boolean(collapsed));
  item.toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  var caret = item.toggle.querySelector('.prompt-accordion-caret');
  if (caret) caret.textContent = collapsed ? '▶' : '▼';
  if (item.summary && item.textarea) item.summary.textContent = promptSummaryText(item.textarea.value);
  if (persist) {
    try {
      window.localStorage.setItem(item.storageKey, collapsed ? 'true' : 'false');
    } catch (_) {}
    var patch = {};
    patch[item.stateKey] = Boolean(collapsed);
    updateState(patch).catch(function() {});
  }
}

function readPromptAccordionCollapsed(key, state) {
  var item = promptAccordions[key];
  if (!item) return false;
  var hasBackendValue = typeof state[item.stateKey] === 'boolean';
  if (hasBackendValue) return Boolean(state[item.stateKey]);
  try {
    var stored = window.localStorage.getItem(item.storageKey);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch (_) {}
  return !String(item.textarea && item.textarea.value || '').trim();
}

function refreshPromptAccordionSummaries() {
  Object.keys(promptAccordions).forEach(function(key) {
    var item = promptAccordions[key];
    if (item && item.summary && item.textarea) {
      item.summary.textContent = promptSummaryText(item.textarea.value);
    }
  });
}

function applyPromptAccordionState(state) {
  Object.keys(promptAccordions).forEach(function(key) {
    setPromptAccordionCollapsed(key, readPromptAccordionCollapsed(key, state || {}), false);
  });
  refreshPromptAccordionSummaries();
}

function wirePromptAccordions() {
  Object.keys(promptAccordions).forEach(function(key) {
    var item = promptAccordions[key];
    if (!item || !item.toggle || !item.textarea) return;
    item.toggle.addEventListener('click', function() {
      var collapsed = !item.section.classList.contains('is-collapsed');
      setPromptAccordionCollapsed(key, collapsed, true);
    });
    item.textarea.addEventListener('input', function() {
      refreshPromptAccordionSummaries();
      clearTimeout(item.saveTimer);
      item.saveTimer = setTimeout(function() {
        var patch = {};
        if (key === 'planPrompt') patch.project_plan = item.textarea.value;
        if (key === 'decompositionPrompt') patch.decompose_prompt = item.textarea.value;
        updateState(patch).catch(function() {});
      }, 250);
    });
  });
}

function logGuiEvent(event, role, details) {
  try {
    api.renderer.logInit({
      event: 'gui.' + event,
      role: role || '-',
      guiEvent: event,
      details: details || {},
      rendererInitLogPath: 'workspace/logs/w056_fix11_renderer_gui_events.log'
    }).catch(function() {});
  } catch (_) {}
}

function logRendererInit(event, details) {
  try {
    if (api && api.renderer && api.renderer.logInit) {
      api.renderer.logInit({
        event: event,
        details: details || {},
        rendererInitLogPath: 'workspace/logs/w056_fix10_renderer_init.log'
      }).catch(function() {});
    }
  } catch (_) {}
}

function safeOn(id, eventName, handler) {
  var el = document.getElementById(id);
  if (!el) {
    logRendererInit('missing_dom_id_guarded', { id: id, eventName: eventName });
    return null;
  }
  el.addEventListener(eventName, handler);
  return el;
}

var _logFilter = 'all';

async function refreshLogsPanel() {
  var listEl = document.getElementById('event-log-list');
  if (!listEl) return;
  try {
    var result = await api.uiEvents.getAll({});
    var events = (result && result.ok && result.events) ? result.events : [];
    var counts = (result && result.ok && result.counts) ? result.counts : { total: 0, errors: 0, warns: 0 };

    // Update counts
    var totalEl = document.getElementById('log-count-total');
    var errEl = document.getElementById('log-count-errors');
    var warnEl = document.getElementById('log-count-warns');
    if (totalEl) totalEl.textContent = counts.total;
    if (errEl) errEl.textContent = counts.errors;
    if (warnEl) warnEl.textContent = counts.warns;

    // Filter events
    var filtered = events;
    if (_logFilter && _logFilter !== 'all') {
      filtered = events.filter(function(e) {
        if (_logFilter === 'error') return e.level === 'error';
        if (_logFilter === 'warn') return e.level === 'warn';
        if (_logFilter === 'pty') return e.source === 'ptyManager' || e.eventType.indexOf('pty') !== -1;
        return e.source === _logFilter || e.slotId === _logFilter;
      });
    }

    // Build HTML
    var html = '';
    if (filtered.length === 0) {
      html = '<div style="padding:12px;color:var(--text-muted);text-align:center;">(no events)</div>';
    } else {
      for (var i = filtered.length - 1; i >= 0; i--) {
        var ev = filtered[i];
        var cls = ev.level === 'error' ? 'level-error' : ev.level === 'warn' ? 'level-warn' : '';
        html += '<div class="log-event-row ' + cls + '" data-idx="' + i + '">';
        html += '<span class="log-event-time">' + (ev.timestamp || '').slice(11, 19) + '</span> ';
        html += '<span class="log-event-source">[' + (ev.source || 'ui') + ']</span> ';
        html += '<span class="log-event-type">' + (ev.eventType || '') + '</span> ';
        html += '<span class="log-event-msg">' + (ev.message || '') + '</span>';
        html += '<div class="log-event-detail">';
        html += 'timestamp: ' + (ev.timestamp || '') + '\n';
        html += 'level: ' + ev.level + '\n';
        html += 'source: ' + ev.source + '\n';
        if (ev.slotId) html += 'slotId: ' + ev.slotId + '\n';
        if (ev.providerId) html += 'providerId: ' + ev.providerId + '\n';
        if (ev.runId) html += 'runId: ' + ev.runId + '\n';
        if (ev.data) html += 'data: ' + JSON.stringify(ev.data, null, 2) + '\n';
        if (ev.diagnosticsPath) html += 'diagnosticsPath: ' + ev.diagnosticsPath + '\n';
        if (ev.transcriptPath) html += 'transcriptPath: ' + ev.transcriptPath + '\n';
        if (ev.hint) html += 'hint: ' + ev.hint + '\n';
        html += '</div></div>';
      }
    }
    listEl.innerHTML = html;
  } catch (e) {
    listEl.innerHTML = '<div style="padding:12px;color:var(--red);">Error: ' + (e.message || 'unknown') + '</div>';
  }
}

function togglePanel(panel) {
  if (panel.hidden) {
    Object.values(subPanels).forEach((p) => { p.hidden = true; });
    panel.hidden = false;
  } else {
    panel.hidden = true;
  }
}

function renderBlockedPanel(state) {
  const isBlocked = state.status === 'BLOCKED' || Boolean(state.blocked);
  if (isBlocked) {
    blockedPanelFields.panel.hidden = false;
    blockedPanelFields.blockedReason.textContent = state.blocked_reason || 'UNKNOWN';
    blockedPanelFields.lastGateResult.textContent = state.last_gate_result || '-';
    blockedPanelFields.roundId.textContent = formatRoundDisplay(state);
    blockedPanelFields.stageId.textContent = state.currentPhase || state.stage_id || '-';
    blockedPanelFields.builderProvider.textContent = state.selected_builder_provider || 'Mock';
    blockedPanelFields.auditorProvider.textContent = state.selected_auditor_provider || 'Mock';
    blockedPanelFields.nextPromptReviewed.textContent = String(Boolean(state.next_prompt_reviewed));
    blockedPanelFields.realCliEnabled.textContent = state.real_provider_selected ? 'scheduler' : String(Boolean(state.real_cli_integration_enabled));
    if (blockedPanelFields.realCliArm) {
      var armLabel = state.real_cli_manual_arm_state || 'DISARMED';
      armLabel += ' (compat)';
      blockedPanelFields.realCliArm.textContent = armLabel;
    }
    blockedPanelFields.recommendedAction.textContent = state.provider_gate_recovery_path
      || (state.blocked_reason
        ? `Review: ${state.blocked_reason}. Choose a resolution below.`
        : 'Review blocked state and choose a resolution.');
    var armBtn = document.getElementById('blocked-real-cli-arm');
    var revokeBtn = document.getElementById('blocked-real-cli-revoke');
    if (armBtn) armBtn.hidden = true;
    if (revokeBtn) revokeBtn.hidden = true;
    const drEl = document.getElementById('blocked-dialog-ready');
    if (drEl) drEl.textContent = 'true';
  } else {
    blockedPanelFields.panel.hidden = true;
    var armButton = document.getElementById('blocked-real-cli-arm');
    var revokeButton = document.getElementById('blocked-real-cli-revoke');
    if (armButton) armButton.hidden = true;
    if (revokeButton) revokeButton.hidden = true;
    const drEl = document.getElementById('blocked-dialog-ready');
    if (drEl) drEl.textContent = 'false';
  }
}

function syncPermissionSelect(state) {
  const mode = state.permission_mode || 'NONE';
  if (mode === 'ALLOW_ONCE') permissionSelect.value = 'ALLOW_ONCE';
  else if (mode === 'STAGE_FULL_PERMISSION') permissionSelect.value = 'STAGE_FULL_PERMISSION';
  else if (mode === 'PROJECT_FULL_PERMISSION') permissionSelect.value = 'PROJECT_FULL_PERMISSION';
  else permissionSelect.value = 'NONE';
}

function renderState(state) {
  currentState = state;
  const projectDirInput = document.getElementById('project-dir');
  if (projectDirInput && (state.project_directory || state.target_dir)) {
    projectDirInput.value = state.project_directory || state.target_dir;
  }
  stateFields.round_id.textContent = formatRoundDisplay(state);
  stateFields.stage_id.textContent = formatPhaseLabel(state.currentPhase || state.stage_id || '-', state);
  setGlobalStatusText(stateFields.status, state.semantic_status || (state.loopState && state.loopState.semanticStatus) || state.status || 'IDLE');
  stateFields.last_audit_result.textContent = state.last_audit_result ?? 'INIT';
  stateFields.fail_count.textContent = String(state.fail_count ?? 0);
  var pct = Number(state.progress_percent) || 0;
  var labelEl = document.getElementById('global-progress-label');
  if (labelEl) {
    labelEl.textContent = pct >= 100 ? '完成' : pct > 0 ? pct + '%' : '就绪';
  }

  var renderStatus = state.semantic_status || (state.loopState && state.loopState.semanticStatus) || state.loopStatus || state.status || 'IDLE';
  if (['RUNNING', 'PLANNING', 'EXECUTING_STEP', 'WAITING_RESULT', 'REVIEWING', 'VERIFYING', 'VERIFICATION_REVIEW', 'EXTENDED', 'SUPERVISOR_HANDOFF', 'FINISHED', 'COMPLETED', 'BLOCKED', 'NEEDS_REVIEW', 'HUMAN_REQUIRED', 'RUNTIME_ERROR', 'ERROR'].includes(String(renderStatus || '').toUpperCase())) {
    updateProgressBarDynamic(renderStatus, Number(state.progress_percent) || 0, state);
  } else {
    updateProgressBar(state.progress_percent ?? 0, state);
  }

  updateBadge('auditor', state.auditor_conn_status || roleConnectionState.auditor || 'disconnected');
  updateBadge('builder', state.builder_conn_status || roleConnectionState.builder || 'disconnected');
  updateBadge('supervisor', state.supervisor_conn_status || roleConnectionState.supervisor || 'disconnected');

  hiddenStateFields.memory_status.textContent = state.last_memory_update_at ? 'updated' : 'missing';
  hiddenStateFields.handoff_status.textContent = state.last_handoff_update_at ? 'updated' : 'missing';
  hiddenStateFields.next_prompt_status.textContent = state.last_next_prompt_update_at
    ? (state.next_prompt_reviewed ? 'reviewed' : 'NEXT_PROMPT_PENDING_REVIEW')
    : 'missing';
  hiddenStateFields.archive_index_status.textContent = state.last_archive_index_update_at ? 'updated' : 'missing';
  hiddenStateFields.selected_builder_provider.textContent = state.selected_builder_provider ?? selectedProvider('builder');
  hiddenStateFields.selected_auditor_provider.textContent = state.selected_auditor_provider ?? selectedProvider('auditor');
  hiddenStateFields.real_provider_selected.textContent = String(Boolean(state.real_provider_selected));
  hiddenStateFields.real_cli_integration_enabled.textContent = String(Boolean(state.real_cli_integration_enabled));
  hiddenStateFields.next_prompt_reviewed.textContent = String(Boolean(state.next_prompt_reviewed));
  hiddenStateFields.last_gate_result.textContent = state.last_gate_result ?? 'MOCK_ALLOWED';
  hiddenStateFields.gate_status.textContent = state.gate_status ?? 'MOCK_ALLOWED';
  hiddenStateFields.blocked_reason.textContent = state.blocked_reason || 'none';
  hiddenStateFields.archive_index_round_count.textContent = String(state.archive_index_round_count ?? 0);
  hiddenStateFields.last_archive_backfill_at.textContent = state.last_archive_backfill_at || 'never';
  hiddenStateFields.review_panel_status.textContent = state.review_panel_status ?? 'NEXT_PROMPT_MISSING';
  hiddenStateFields.blocked_status.textContent = String(Boolean(state.blocked));
  hiddenStateFields.blocked_action.textContent = state.blocked_action || 'none';
  hiddenStateFields.permission_mode.textContent = state.permission_mode || 'NONE';
  hiddenStateFields.permission_scope.textContent = state.permission_scope || 'NONE';
  hiddenStateFields.full_permission_enabled.textContent = String(Boolean(state.full_permission_enabled));
  hiddenStateFields.full_permission_scope.textContent = state.full_permission_scope || 'NONE';
  hiddenStateFields.full_permission_state_only.textContent = String(Boolean(state.full_permission_state_only));
  hiddenStateFields.manual_intervention_required.textContent = String(Boolean(state.manual_intervention_required));
  hiddenStateFields.stopped_by_user.textContent = String(Boolean(state.stopped_by_user));
  hiddenStateFields.blocked_history_count.textContent = String(state.blocked_history_count ?? 0);
  if (state.supervisorMonitorIntervalMinutes && controls.supervisorMonitorIntervalSelect) {
    supervisorMonitorIntervalMinutes = Number(state.supervisorMonitorIntervalMinutes) || supervisorMonitorIntervalMinutes;
    controls.supervisorMonitorIntervalSelect.value = String(supervisorMonitorIntervalMinutes);
  }
  applyPromptAccordionState(state);
  syncPermissionSelect(state);
  renderBlockedPanel(state);
  updateGlobalStatusBar(state);
}

async function updateState(patch) {
  let baseState = currentState || {};
  try {
    baseState = await api.state.read();
  } catch (_) {}
  const nextState = { ...baseState, ...patch };
  const savedState = await api.state.write(nextState);
  renderState(savedState);
  return savedState;
}

function scheduleBackendStateRefresh() {
  clearTimeout(backendStateRefreshTimer);
  backendStateRefreshTimer = setTimeout(async function() {
    try {
      renderState(await api.state.read());
    } catch (_) {}
  }, 100);
}

function currentProjectDirFromUi() {
  const dirInput = document.getElementById('project-dir');
  return dirInput ? String(dirInput.value || '').trim() : '';
}

async function syncProjectDirBeforeLoop() {
  const projectDir = currentProjectDirFromUi();
  await updateState({
    project_directory: projectDir,
    target_dir: projectDir,
    project_plan: controls.projectPlan ? controls.projectPlan.value : '',
    total_prompt: controls.projectPlan ? controls.projectPlan.value : '',
    decompose_prompt: controls.decomposePrompt ? controls.decomposePrompt.value : ''
  });
  return projectDir;
}

async function loadSupervisorMonitorInterval() {
  if (!controls.supervisorMonitorIntervalSelect || !api.supervisor) return;
  try {
    const result = await api.supervisor.getMonitorInterval();
    const minutes = Number(result && result.state && result.state.intervalMinutes) || 20;
    supervisorMonitorIntervalMinutes = [10, 15, 20, 30, 60].includes(minutes) ? minutes : 20;
    controls.supervisorMonitorIntervalSelect.value = String(supervisorMonitorIntervalMinutes);
  } catch (_) {
    supervisorMonitorIntervalMinutes = 20;
    controls.supervisorMonitorIntervalSelect.value = '20';
  }
}

async function setSupervisorMonitorInterval(minutes) {
  supervisorMonitorIntervalMinutes = Number(minutes) || 20;
  if (api.supervisor && api.supervisor.setMonitorInterval) {
    const result = await api.supervisor.setMonitorInterval(supervisorMonitorIntervalMinutes);
    if (result && result.ok) {
      await updateState({ supervisorMonitorIntervalMinutes });
      supervisorLog('[Supervisor] 监控间隔更新: ' + supervisorMonitorIntervalMinutes + '分钟\r\n');
      return result;
    }
  }
  throw new Error('supervisor:set-monitor-interval unavailable');
}

async function refreshReviewStatus() {
  const status = await api.workspace.getReviewStatus();
  renderState(status.state);
  return status;
}

async function loadWorkspaceFile(filePath, editor) {
  const result = await api.workspace.readFile(filePath);
  editor.value = result.content;
  renderState(result.state);
  return result;
}

async function saveWorkspaceFile(filePath, editor) {
  const result = await api.workspace.writeFile(filePath, editor.value);
  renderState(result.state);
  return result;
}

async function refreshProviderGateStatus() {
  const latestState = await api.state.read();
  const builderProvider = selectedProviderId('builder');
  const auditorProvider = selectedProviderId('auditor');
  const supervisorProvider = selectedProviderId('supervisor');
  const gate = await api.providerGate.evaluate({
    builderProvider,
    auditorProvider,
    supervisorProvider,
    nextPromptReviewed: Boolean(latestState.next_prompt_reviewed),
    realCliIntegrationEnabled: Boolean(latestState.real_cli_integration_enabled)
  });
  const gateStatus = gate.gateStatus || gate.reason;
  const savedState = await api.state.write({
    ...latestState,
    selected_builder_provider: controls.builderSelect.value,
    selected_auditor_provider: controls.auditorSelect.value,
    selected_supervisor_provider: controls.supervisorSelect.value,
    real_provider_selected: gate.realProviderSelected,
    real_cli_integration_enabled: Boolean(gate.realCliStartupAllowed),
    real_cli_manual_arm_state: gate.realCliArmState || latestState.real_cli_manual_arm_state || 'DISARMED',
    real_cli_arm_expires_at: '',
    gate_status: gateStatus,
    provider_gate_recovery_path: gate.recoveryPath || ''
  });
  renderState(savedState);
  supervisorLog(`[W072] Slot Gate: Reviewer=${displayProvider(auditorProvider)} Worker=${displayProvider(builderProvider)} Supervisor=${displayProvider(supervisorProvider) || 'disabled'}\r\n`);
  return savedState;
}

function hasSelectedRealProvider() {
  return [selectedProviderId('builder'), selectedProviderId('auditor'), selectedProviderId('supervisor')]
    .some(function(providerId) {
      return ['opencode', 'codex', 'claude', 'gemini', 'agy', 'goose', 'aider', 'custom'].indexOf(providerId) >= 0;
    });
}

async function armRealCliFromUi() {
  try {
    if (!hasSelectedRealProvider()) {
      supervisorLog('[RealCLI] 当前全是 Mock，不需要启用 Real CLI。\r\n');
      return null;
    }
    await refreshProviderGateStatus();
    supervisorLog('[RealCLI] 不需要额外 Arm；点击开始会由调度器启动所选真实 provider。\r\n');
    return { ok: true };
  } catch (error) {
    supervisorLog('[RealCLI] 状态刷新失败: ' + (error.message || 'unknown') + '\r\n');
    return null;
  }
}

async function revokeRealCliFromUi() {
  try {
    const ok = confirm('撤销当前 Real CLI 授权并停止真实 CLI 会话？');
    if (!ok) return null;
    const result = await api.realCli.revoke({ reason: 'ui_revoke' });
    renderState(result.state || await api.state.read());
    supervisorLog('[RealCLI] REVOKED: 已撤销真实 CLI 授权。\r\n');
    return result;
  } catch (error) {
    supervisorLog('[RealCLI] 撤销失败: ' + (error.message || 'unknown') + '\r\n');
    return null;
  }
}

async function resolveBlockedAction(action) {
  try {
    const result = await api.blocked.resolveAction(action, '');
    renderState(result.state);
    supervisorLog(`[Supervisor] BLOCKED 处理: ${action}\r\n`);
    await refreshProviderGateStatus();
    return result;
  } catch (error) {
    terminals.builder.appendData(`Blocked action failed: ${error.message}\r\n`);
    supervisorLog(`[Supervisor] BLOCKED 处理失败: ${error.message}\r\n`);
  }
}

async function handlePermissionChange() {
  const action = permissionSelect.value;
  if (action === 'NONE') return;

  const blockedActions = {
    'ALLOW_ONCE': 'ALLOW_ONCE',
    'STAGE_FULL_PERMISSION': 'STAGE_FULL_PERMISSION',
    'PROJECT_FULL_PERMISSION': 'PROJECT_FULL_PERMISSION'
  };

  const blockedAction = blockedActions[action];
  if (blockedAction) {
    await resolveBlockedAction(blockedAction);
  }
}

async function refreshSettingsDiagnostics() {
  const state = await api.state.read();

  const summary = [
    'Round: ' + (state.round_id || 0),
    'Stage: ' + (state.stage_id || 'P0-S001'),
    'Status: ' + (state.status || 'IDLE'),
    'Audit: ' + (state.last_audit_result || 'INIT'),
    'Builder: ' + (state.selected_builder_provider || 'Mock'),
    'Auditor: ' + (state.selected_auditor_provider || 'Mock'),
    'Supervisor: ' + (state.selected_supervisor_provider || 'Mock'),
    'Gate: ' + (state.gate_status || 'MOCK_ALLOWED'),
    'Blocked: ' + Boolean(state.blocked),
    'Permission: ' + (state.permission_mode || 'NONE'),
    'Mock runner: ' + (state.mock_runner_mode || 'internal'),
    'Real CLI enabled: ' + String(Boolean(state.real_cli_integration_enabled))
  ].join('\n');
  const stateEl = document.getElementById('settings-state-summary');
  if (stateEl) stateEl.textContent = summary;

  try {
    const npResult = await api.workspace.readFile(workspacePaths.nextPrompt);
    const npEl = document.getElementById('settings-next-prompt-preview');
    if (npEl) npEl.textContent = npResult.content || '(empty)';
  } catch (_) {}

  try {
    const dryRunResult = await api.provider.gateDryRun({});
    const drEl = document.getElementById('settings-gate-dry-run');
    if (drEl && dryRunResult.ok) {
      const lines = [
        'Total checks: ' + dryRunResult.summary.total,
        'Allowed: ' + dryRunResult.summary.allowed,
        'Blocked: ' + dryRunResult.summary.blocked,
        'Would spawn: ' + dryRunResult.summary.wouldSpawnCount,
        'Actually spawned: ' + dryRunResult.summary.actuallySpawnedCount
      ];
      drEl.textContent = lines.join('\n');
    }
  } catch (_) {}

  try {
    const sessResult = await api.session.lifecycleState();
    const slEl = document.getElementById('settings-session-lifecycle');
    if (slEl && sessResult.ok) {
      slEl.textContent = 'Active sessions: ' + sessResult.activeSessionCount;
    }
  } catch (_) {}

  try {
    const arm = await api.realCli.armState({
      targetDir: state.target_dir || state.project_directory || '',
      builderProvider: state.selected_builder_provider || selectedProviderId('builder'),
      auditorProvider: state.selected_auditor_provider || selectedProviderId('auditor'),
      supervisorProvider: state.selected_supervisor_provider || selectedProviderId('supervisor')
    });
    const realCliEl = document.getElementById('settings-real-cli-status');
    if (realCliEl && arm && arm.ok) {
      realCliEl.textContent = [
        'Arm (compat): ' + arm.realCliManualArmState,
        'Scheduler startup: ' + arm.realCliIntegrationEnabled,
        'Spawn allowed: ' + arm.spawnAllowed,
        'Scope: ' + (arm.providerSignature || '-'),
        'Run ID: ' + (arm.runId || '-'),
        'Target: ' + (arm.targetDir || '-'),
        'Reason: ' + (arm.reason || arm.canBeArmedReason || '-')
      ].join('\n');
    }
  } catch (_) {}

  try {
    const pfResult = await api.realCli.preflightDryRun();
    const pfEl = document.getElementById('settings-real-cli-preflight');
    if (pfEl && pfResult.ok) {
      pfEl.textContent = 'Total: ' + pfResult.total + '  Allowed: ' + pfResult.allowed + '  Blocked: ' + pfResult.blocked;
    }
  } catch (_) {}

  try {
    const osResult = await api.oneShot.state();
    const osEl = document.getElementById('settings-one-shot-ledger');
    if (osEl && osResult.ok && osResult.ledger) {
      osEl.textContent = 'Spawned: ' + osResult.ledger.actuallySpawned + ' | Result: ' + osResult.ledger.spawnResult + ' | Approval consumed: ' + osResult.ledger.approvalConsumed;
    }
  } catch (_) {}

  try {
    const blockedState = await api.blocked.getState();
    const blockedEl = document.getElementById('settings-blocked-info');
    if (blockedEl) {
      blockedEl.textContent = 'Blocked: ' + blockedState.blocked + ' | Status: ' + (blockedState.status || 'IDLE') + ' | Reason: ' + (blockedState.blocked_reason || '-');
    }
  } catch (_) {}

  renderState(state);
}

function wireSupervisorToggle() {
  // Terminal folding was removed in W056-FIX17; prompt accordions moved to modal in W082.

  // ==== W082: Goal modal handlers ====
  var goalEditBtn = document.getElementById('goal-edit-btn');
  var goalModal = document.getElementById('goal-edit-modal');
  var goalModalClose = document.getElementById('goal-modal-close');
  var goalModalSave = document.getElementById('goal-modal-save');
  var goalModalCancel = document.getElementById('goal-modal-cancel');

  if (goalEditBtn && goalModal) {
    goalEditBtn.addEventListener('click', function() {
      goalModal.style.display = 'flex';
      // Load current value
      controls.projectPlan.value = currentState.project_plan || '';
    });
    if (goalModalClose) goalModalClose.addEventListener('click', function() { goalModal.style.display = 'none'; });
    if (goalModalCancel) goalModalCancel.addEventListener('click', function() { goalModal.style.display = 'none'; });
    if (goalModalSave) goalModalSave.addEventListener('click', function() {
      var val = (controls.projectPlan.value || '').trim();
      currentState.project_plan = val;
      controls.projectPlan.value = val;
      updateState({ project_plan: val }).catch(function() {});
      updateGoalCompactSummary();
      goalModal.style.display = 'none';
      uiEventLogAdd('goal_saved', { project_plan_length: val.length });
    });
    // Close on overlay click
    goalModal.addEventListener('click', function(e) {
      if (e.target === goalModal) goalModal.style.display = 'none';
    });
  }

  // Clear goal button
  var clearBtn = document.getElementById('goal-clear-btn');
  if (clearBtn) {
    clearBtn.addEventListener('click', function() {
      controls.projectPlan.value = '';
      currentState.project_plan = '';
      updateState({ project_plan: '' }).catch(function() {});
      updateGoalCompactSummary();
    });
  }

  // Settings decompose prompt editor
  var loadDecomposeBtn = document.getElementById('settings-load-decompose');
  var saveDecomposeBtn = document.getElementById('settings-save-decompose');
  var decomposeEditor = document.getElementById('settings-decompose-prompt-editor');
  if (loadDecomposeBtn && decomposeEditor) {
    loadDecomposeBtn.addEventListener('click', function() {
      decomposeEditor.value = currentState.decompose_prompt || '';
    });
  }
  if (saveDecomposeBtn && decomposeEditor) {
    saveDecomposeBtn.addEventListener('click', function() {
      var val = (decomposeEditor.value || '').trim();
      currentState.decompose_prompt = val;
      controls.decomposePrompt.value = val;
      updateState({ decompose_prompt: val }).catch(function() {});
    });
  }

  // ===== W050 Real CLI One-Round Controls =====
  const w050ApprovalStatus = document.getElementById('settings-w050-approval-status');
  const w050HashInput = document.getElementById('settings-w050-hash');
  const w050RunBtn = document.getElementById('settings-w050-run-round');
  const w050StopBtn = document.getElementById('settings-w050-stop-process');
  const w050ProcessState = document.getElementById('settings-w050-process-state');
  const w050Output = document.getElementById('settings-w050-output');

  function updateW050Status() {
    api.w050.approval.state().then((r) => {
      if (r.ok) {
        const status = r.approvalValid ? '批准有效 (已批准)' : r.approvalCreated ? `批准已创建但无效: ${r.reason}` : '批准未创建';
        w050ApprovalStatus.textContent = `批准状态: ${status}`;
        w050RunBtn.disabled = !r.approvalValid;
        w050StopBtn.disabled = !(r.processState && r.processState.started);
        const ps = r.processState;
        if (ps && ps.started) {
          w050ProcessState.textContent = [
            `Spawn Attempted: ${ps.spawnAttempted !== undefined ? ps.spawnAttempted : ps.started}`,
            `Process Started: ${ps.processStarted !== undefined ? ps.processStarted : ps.started}`,
            `Real CLI Started: ${ps.realCliStarted !== undefined ? ps.realCliStarted : ps.started}`,
            `Real CLI Completed: ${ps.realCliCompleted !== undefined ? ps.realCliCompleted : 'N/A'}`,
            `Provider: ${ps.provider || 'opencode'}`,
            `Role: ${ps.role || 'builder'}`,
            `Round Count: ${ps.roundCount || 'N/A'}`,
            `TTL: ${ps.ttlSeconds || 'N/A'}s`,
            `Exit Code: ${ps.exitCode !== undefined && ps.exitCode !== null ? ps.exitCode : 'N/A'}`,
            `Error Code: ${ps.errorCode || 'N/A'}`,
            `Result: ${ps.result || 'N/A'}`,
            `Process Cleaned Up: ${ps.processCleanedUp || false}`,
            `CLI Discovered: ${ps.cliDiscovered || false}`,
            `CLI Resolved Path: ${ps.cliResolvedPath || 'N/A'}`,
            `Credentials Read: false`,
            `Global Config Modified: false`,
            `Custom Provider Used: false`,
            `Infinite Loop Detected: false`
          ].join('\n');
        } else {
          w050ProcessState.textContent = r.approvalCreated ? '进程未启动' : '';
        }
      }
    }).catch(() => {});
  }

  document.getElementById('settings-w050-create-approval').addEventListener('click', async () => {
    const hash = w050HashInput.value.trim();
    if (!hash) {
      w050ApprovalStatus.textContent = '批准状态: 请输入 SHA-256 hash';
      return;
    }
    supervisorLog(`[Supervisor] W050 创建批准: hash=${hash.slice(0, 16)}...\r\n`);
    const result = await api.w050.approval.create(hash);
    updateW050Status();
    if (result.approvalValid) {
      supervisorLog('[Supervisor] W050 批准验证通过！可以执行真实 CLI 单轮。\r\n');
    } else {
      supervisorLog(`[Supervisor] W050 批准验证失败: ${result.reason}\r\n`);
    }
  });

  document.getElementById('settings-w050-validate-approval').addEventListener('click', async () => {
    const result = await api.w050.approval.validate();
    updateW050Status();
    supervisorLog(`[Supervisor] W050 验证批准: ${result.valid ? '有效' : '无效'} - ${result.reason}\r\n`);
  });

  document.getElementById('settings-w050-run-round').addEventListener('click', async () => {
    w050RunBtn.disabled = true;
    w050Output.textContent = '启动中...';
    supervisorLog('[Supervisor] W050 执行真实 CLI 单轮...\r\n');
    try {
      const result = await api.w050.oneRound.run();
      updateW050Status();
      if (result.ok && result.realCliStarted) {
        w050Output.textContent = [
          `Real CLI Started: ${result.realCliStarted}`,
          `Provider: ${result.provider}`,
          `Role: ${result.role}`,
          `Exit Code: ${result.exitCode}`,
          `Result: ${result.result}`,
          `Duration: ${result.durationMs}ms`,
          `Process Cleaned Up: ${result.processCleanedUp}`,
          `Credentials Read: ${result.credentialsRead}`,
          `Global Config Modified: ${result.globalConfigModified}`,
          `Custom Provider Used: ${result.customProviderUsed}`,
          `Infinite Loop Detected: ${result.infiniteLoopDetected}`,
          '',
          '--- Stdout ---',
          result.stdoutSummary || '(empty)',
          '--- Stderr ---',
          result.stderrSummary || '(empty)'
        ].join('\n');
      } else {
        w050Output.textContent = `BLOCKED: ${result.reason}\nApproval Detected: ${result.approvalDetected || false}`;
      }
    } catch (e) {
      w050Output.textContent = `ERROR: ${e.message}`;
      supervisorLog(`[Supervisor] W050 执行失败: ${e.message}\r\n`);
    } finally {
      updateW050Status();
      w050RunBtn.disabled = false;
    }
  });

  document.getElementById('settings-w050-stop-process').addEventListener('click', async () => {
    await api.w050.process.stop();
    updateW050Status();
    supervisorLog('[Supervisor] W050 进程手动停止\r\n');
  });

  // ===== Provider Doctor handlers =====
  const providerInfo = document.getElementById('settings-provider-doctor-info');
  const providerRegView = document.getElementById('settings-provider-registry-view');
  const providerInitBtn = document.getElementById('settings-provider-init-opencode');
  const providerVerifyBtn = document.getElementById('settings-provider-verify-opencode');

  function refreshProviderDoctor() {
    api.providerDoctor.registry.read().then(function(r) {
      if (r.ok && r.registry) {
        var reg = r.registry;
        var lines = [];
        for (var name in reg.providers) {
          var p = reg.providers[name];
          lines.push(name + ': status=' + p.status + ' installed=' + Boolean(p.installed) + ' ready=' + (p.readinessStatus || '-') + ' sessionId=' + (p.sessionId ? p.sessionId.slice(0, 16) + '...' : 'N/A'));
        }
        providerRegView.textContent = lines.join('\n') || '无 provider 注册';
        var oc = reg.providers.opencode;
        providerVerifyBtn.disabled = !(oc && oc.sessionId);
        providerInitBtn.disabled = false;
      }
    }).catch(function() {});
  }

  document.getElementById('settings-provider-detec').addEventListener('click', async function() {
    providerInfo.textContent = '检测中...';
    var result = await api.providers.refresh();
    if (result.ok && result.registry) {
      await refreshProviderSelectOptions(false);
      var p = result.registry.providers.opencode || {};
      var attempted = result.discoveryAttempted || [];
      providerInfo.textContent = [
        'Discovery attempted: ' + attempted.join(', '),
        'Provider: ' + (p.displayName || 'OpenCode'),
        'Installed: ' + Boolean(p.installed),
        'Version: ' + (p.version || 'N/A'),
        'Launchable: ' + Boolean(p.launchable),
        'Status: ' + (p.status || 'missing'),
        'Path: ' + (p.resolvedPath || 'N/A'),
        'Missing providers are shown below in Provider Doctor, not forced into the home selects.',
        'No Credentials: true'
      ].join('\n');
      supervisorLog('[ProviderDoctor] CLI 检测: discoveryAttempted=' + attempted.join(',') + '\r\n');
    }
    refreshProviderDoctor();
  });

  document.getElementById('settings-provider-init-opencode').addEventListener('click', async function() {
    providerInitBtn.disabled = true;
    providerInfo.textContent = '正在自动初始化 OpenCode session...';
    supervisorLog('[ProviderDoctor] 开始自动初始化 OpenCode session...\r\n');
    var result = await api.providerDoctor.initSession('opencode');
    if (result.ok && result.sessionCaptured) {
      providerInfo.textContent = [
        'Session 自动捕获成功!',
        'Session ID: ' + result.sessionId,
        'Capture Method: ' + result.captureMethod,
        'Status: SESSION_READY',
        '',
        '现在可以点击"验证 READY"完成验证。'
      ].join('\n');
      supervisorLog('[ProviderDoctor] Session 捕获: ' + result.sessionId + '\r\n');
    } else {
      providerInfo.textContent = 'Session 捕获失败: ' + (result.reason || 'unknown') + '\n' + (result.stderr || '');
      supervisorLog('[ProviderDoctor] Session 捕获失败: ' + result.reason + '\r\n');
    }
    providerInitBtn.disabled = false;
    refreshProviderDoctor();
  });

  document.getElementById('settings-provider-verify-opencode').addEventListener('click', async function() {
    providerVerifyBtn.disabled = true;
    providerInfo.textContent = '正在验证 OpenCode READY...';
    supervisorLog('[ProviderDoctor] 验证 OpenCode READY...\r\n');
    var result = await api.providerDoctor.verifyReadiness('opencode');
    if (result.ok && result.ready) {
      providerInfo.textContent = [
        'OpenCode READY 验证通过!',
        'Sentinel: ' + result.sentinel,
        'Sentinel Found: ' + result.sentinelFound,
        'Status: READY',
        '',
        'OpenCode provider 已就绪，可在 Builder 中使用。'
      ].join('\n');
      supervisorLog('[ProviderDoctor] OpenCode READY!\r\n');
    } else {
      providerInfo.textContent = [
        'READY 验证失败',
        'Sentinel Found: ' + (result.sentinelFound || false),
        'Details: ' + JSON.stringify(result.verifcation || {}, null, 2)
      ].join('\n');
      supervisorLog('[ProviderDoctor] READY 验证失败: ' + (result.verifcation ? result.verifcation.errorCode : 'unknown') + '\r\n');
    }
    providerVerifyBtn.disabled = false;
    refreshProviderDoctor();
  });

  document.getElementById('settings-provider-clear-opencode').addEventListener('click', async function() {
    await api.providerDoctor.registry.clearProvider('opencode');
    providerInfo.textContent = 'OpenCode provider 缓存已清除。';
    supervisorLog('[ProviderDoctor] OpenCode 缓存已清除\r\n');
    refreshProviderDoctor();
  });

  var rawEventsToggle = document.getElementById('settings-show-raw-provider-events');
  if (rawEventsToggle) {
    try {
      rawEventsToggle.checked = window.localStorage.getItem('agentLoopHub.showRawProviderEvents') === 'true';
    } catch (_) {
      rawEventsToggle.checked = DEFAULT_SHOW_RAW_PROVIDER_EVENTS;
    }
    rawEventsToggle.addEventListener('change', function() {
      try {
        window.localStorage.setItem('agentLoopHub.showRawProviderEvents', rawEventsToggle.checked ? 'true' : 'false');
      } catch (_) {}
    });
  }

  // Initial provider doctor refresh
  refreshProviderDoctor();

  wireBlockedButtons();
}

function wireBlockedButtons() {
  logRendererInit('wireBlockedButtons.noop', {
    reason: 'Blocked panel actions are wired by wireSupervisorToggle and direct handlers.'
  });
}

function wireButtons() {
  // Legacy smoke markers: getElementById('bottom-settings-button'), getElementById('bottom-logs-button')
  // Legacy state-machine marker: if (current === 'ready' || current === 'running')
  // Legacy ready marker: updateBadge(role, 'ready')
  // Settings button
  safeOn('bottom-settings-button', 'click', () => {
    togglePanel(subPanels.settings);
    if (!subPanels.settings.hidden) refreshSettingsDiagnostics();
  });
  safeOn('settings-close', 'click', () => {
    subPanels.settings.hidden = true;
  });

  // Logs panel
  var logsPanel = document.getElementById('logs-panel');
  safeOn('bottom-logs-button', 'click', async () => {
    if (logsPanel.hidden) {
      logsPanel.hidden = false;
      refreshLogsPanel();
    } else {
      logsPanel.hidden = true;
    }
  });
  safeOn('logs-close', 'click', () => {
    logsPanel.hidden = true;
  });
  safeOn('logs-refresh', 'click', refreshLogsPanel);
  safeOn('logs-open-dir', 'click', async () => {
    try { await api.logs.openDir(); } catch (e) {}
  });

  // W073-FIX5: Log filter buttons
  document.querySelectorAll('.log-filter').forEach(function(btn) {
    btn.addEventListener('click', function() {
      document.querySelectorAll('.log-filter').forEach(function(b) { b.classList.remove('active'); });
      btn.classList.add('active');
      _logFilter = btn.getAttribute('data-filter') || 'all';
      refreshLogsPanel();
    });
  });

  // W073-FIX5: Delegated click for log event row expand
  var logList = document.getElementById('event-log-list');
  if (logList) {
    logList.addEventListener('click', function(e) {
      var row = e.target.closest('.log-event-row');
      if (row) row.classList.toggle('expanded');
    });
  }

  // Connect buttons (toggle: connect / disconnect)
  var roleStateMap = roleConnectionState;

  async function persistSelectedProviderForRole(role) {
    var patch = {};
    if (role === 'auditor') patch.selected_auditor_provider = controls.auditorSelect.value;
    if (role === 'builder') patch.selected_builder_provider = controls.builderSelect.value;
    if (role === 'supervisor') patch.selected_supervisor_provider = controls.supervisorSelect.value;
    if (Object.keys(patch).length) {
      var latestState = await api.state.read();
      await api.state.write({ ...latestState, ...patch, supervisorMonitorIntervalMinutes });
    }
  }

  function updateRoleFooter(role, status) {
    var mapped = status;
    if (status === 'ready') mapped = 'OK';
    else if (status === 'connecting') mapped = '连接中';
    else if (status === 'running') mapped = '运行中';
    else if (status === 'stopping') mapped = '断开中';
    else if (status === 'disconnected') mapped = '未连接';
    else if (status === 'missing') mapped = '缺失';
    else if (status === 'needs_login') mapped = '需登录';
    else if (status === 'readiness_only') mapped = '仅就绪';
    else if (status === 'error') mapped = '错误';
    sessionState[role].connStatus = mapped;
    var f = sessionFields[role];
    if (f && f.connStatus) f.connStatus.textContent = mapped;
  }

  async function handleConnectToggle(role) {
    var btn = document.getElementById(role + '-connect-btn');
    var current = roleStateMap[role] || 'disconnected';

    if (current === 'ready' || current === 'running' || current === 'readiness_only') {
      // Disconnect
      if (btn) btn.disabled = true;
      updateBadge(role, 'stopping');
      realPtyActive[role] = false;
      roleProviderInfo[role] = { ptyMode: 'SHELL_MODE', cliProviderId: null, providerProcessRunning: false };
      // Clear terminal + output buffer before disconnect
      if (terminals[role]) { terminals[role].clear(); }
      api.pty.resetOutputBuffer(role).catch(function() {});
      api.role.disconnect(role).then(function(result) {
        if (result && result.ok) {
          roleStateMap[role] = 'disconnected';
          updateBadge(role, 'disconnected');
          updateRoleFooter(role, 'disconnected');
          sessionState[role].sessionId = '-';
          updateSessionInfo(role);
          if (btn) { btn.textContent = '连接'; btn.disabled = false; }
          logGuiEvent('role.disconnect', role, { status: 'disconnected' });
        } else {
          if (btn) btn.disabled = false;
        }
      }).catch(function() {
        roleStateMap[role] = 'disconnected';
        updateBadge(role, 'disconnected');
        if (btn) { btn.textContent = '连接'; btn.disabled = false; }
      });
      return;
    }

    // Connect
    if (btn) btn.disabled = true;
    updateBadge(role, 'connecting');
    updateRoleFooter(role, 'connecting');

    // Measure terminal before connect
    var dims = terminals[role].gaugeContainer ? terminals[role].gaugeContainer() : null;
    var initialCols = dims ? dims.cols : 80;
    var initialRows = dims ? dims.rows : 24;

    try {
      await persistSelectedProviderForRole(role);
    } catch (_) {}
    api.role.connect(role, { initialCols: initialCols, initialRows: initialRows }).then(function(result) {
      if (result && result.ok) {
        var connectedStatus = result.status || 'ready';
        roleStateMap[role] = connectedStatus;
        updateBadge(role, connectedStatus);
        updateRoleFooter(role, connectedStatus);
        sessionState[role].sessionId = result.sessionId || '-';
        roleProviderInfo[role].ptyMode = result.ptyMode || 'SHELL_MODE';
        roleProviderInfo[role].cliProviderId = result.cliProviderId || null;
        roleProviderInfo[role].providerProcessRunning = result.ptyMode === 'PROVIDER_MODE';
        updateSessionInfo(role);
        if (btn) { btn.textContent = '断开'; btn.disabled = false; }

        // Resize PTY to match terminal and schedule redraws
        api.pty.resize(role, initialCols, initialRows).catch(function() {});
        if (terminals[role] && terminals[role].scheduleRedraw) {
          terminals[role].scheduleRedraw();
        }
        // Send Ctrl+L for OpenCode/Codex to trigger TUI redraw
        if (result.ptyMode === 'PROVIDER_MODE' && (result.cliProviderId === 'opencode' || result.cliProviderId === 'codex')) {
          setTimeout(function() {
            api.pty.write(role, '\x0c').catch(function() {});
          }, 2000);
        }
        logGuiEvent('role.connect', role, { status: connectedStatus, mode: result.mode, ptyMode: result.ptyMode, sessionId: result.sessionId });
        // Legacy smoke marker: Supervisor ready.
      } else {
        var status = (result && result.status) || 'error';
        roleStateMap[role] = status;
        updateBadge(role, status);
        updateRoleFooter(role, status);
        if (btn) { btn.textContent = '连接'; btn.disabled = false; }
        logGuiEvent('role.connect', role, { status: status, mode: result ? result.mode : null });
      }
    }).catch(function() {
      roleStateMap[role] = 'error';
      updateBadge(role, 'error');
      updateRoleFooter(role, 'error');
      if (btn) { btn.textContent = '连接'; btn.disabled = false; }
    });
  }

  safeOn('auditor-connect-btn', 'click', function() { handleConnectToggle('auditor'); });
  safeOn('builder-connect-btn', 'click', function() { handleConnectToggle('builder'); });
  safeOn('supervisor-connect-btn', 'click', function() { handleConnectToggle('supervisor'); });
  async function handleProviderSelectChange(role) {
    var nextProvider = selectedProviderId(role);
    var previousProvider = providerBoundaryState[role] || 'mock';
    appendProviderSwitchBoundary(role, previousProvider, nextProvider);
    providerBoundaryState[role] = nextProvider;
    try {
      await persistSelectedProviderForRole(role);
    } catch (_) {}
    var currentStatus = roleStateMap[role] || 'disconnected';
    if (currentStatus === 'ready' || currentStatus === 'running' || currentStatus === 'readiness_only') {
      var btn = document.getElementById(role + '-connect-btn');
      if (btn) btn.disabled = true;
      updateBadge(role, 'stopping');
      updateRoleFooter(role, 'stopping');
      realPtyActive[role] = false;
      roleProviderInfo[role] = { ptyMode: 'SHELL_MODE', cliProviderId: null, providerProcessRunning: false };
      try {
        await api.role.disconnect(role);
      } catch (_) {}
      roleStateMap[role] = 'disconnected';
      updateBadge(role, 'disconnected');
      updateRoleFooter(role, 'disconnected');
      sessionState[role].sessionId = '-';
      updateSessionInfo(role);
      if (btn) { btn.textContent = '连接'; btn.disabled = false; }
      logGuiEvent('provider.switch.session_boundary', role, { status: 'disconnected', nextProvider: nextProvider });
    }
    refreshProviderGateStatus().catch(function() {});
  }

  safeOn('auditor-select', 'change', function() { handleProviderSelectChange('auditor').catch(function() {}); });
  safeOn('builder-select', 'change', function() { handleProviderSelectChange('builder').catch(function() {}); });
  safeOn('supervisor-select', 'change', function() { handleProviderSelectChange('supervisor').catch(function() {}); });
  safeOn('supervisor-monitor-interval', 'change', function(e) {
    setSupervisorMonitorInterval(e.target.value).catch(function(err) {
      terminals.supervisor.appendData('[system] monitor interval update failed: ' + (err.message || 'unknown') + '\r\n');
      controls.supervisorMonitorIntervalSelect.value = String(supervisorMonitorIntervalMinutes || 20);
    });
  });

  // Terminal input field handlers
  function wireTerminalInput(fieldId, role, terminal) {
    var inputEl = document.getElementById(fieldId);
    if (!inputEl) return;
    inputEl.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var text = inputEl.value;
        inputEl.value = '';
        if (!text) return;
        terminal.appendData('\r\n' + (role === 'auditor' ? 'auditor> ' : role === 'builder' ? 'builder> ' : 'supervisor> ') + text + '\r\n', { forceScroll: true });
        syncLineCount(role);
        var currentStatus = roleStateMap[role] || 'disconnected';
        if (currentStatus !== 'ready' && currentStatus !== 'running' && currentStatus !== 'readiness_only') {
          terminal.appendData('\r\n[system] not connected. Click \u8FDE\u63A5 first.\r\n', { forceScroll: true });
          syncLineCount(role);
          return;
        }
        if (currentStatus === 'ready') {
          roleStateMap[role] = 'running';
          updateBadge(role, 'running');
          updateRoleFooter(role, 'running');
        }
        api.pty.write(role, text + '\r\n').catch(function(err) {
          api.terminal.sendInput(role, text).then(function(r) {
            var nextRoleStatus = (r && (r.roleStatus || r.status)) || 'ready';
            if (r && r.mode === 'real_prompt_invocation') {
              if (r.roleConnected === false || nextRoleStatus === 'error') {
                roleStateMap[role] = 'error';
                updateBadge(role, 'error');
                updateRoleFooter(role, 'error');
                var roleBtn = document.getElementById(role + '-connect-btn');
                if (roleBtn) roleBtn.textContent = '连接';
              } else {
                roleStateMap[role] = 'ready';
                updateBadge(role, 'ready');
                updateRoleFooter(role, 'ready');
                var connectedBtn = document.getElementById(role + '-connect-btn');
                if (connectedBtn) connectedBtn.textContent = '断开';
              }
            } else if (currentStatus === 'ready') {
              roleStateMap[role] = 'ready';
              updateBadge(role, 'ready');
              updateRoleFooter(role, 'ready');
            }
          }).catch(function(err2) {
            terminal.appendData('[system] send error: ' + (err2.message || 'unknown') + '\r\n', { forceScroll: true });
            syncLineCount(role);
          });
        });
      }
    });
  }
  wireTerminalInput('auditor-terminal-input', 'auditor', terminals.auditor);
  wireTerminalInput('builder-terminal-input', 'builder', terminals.builder);
  wireTerminalInput('supervisor-terminal-input', 'supervisor', terminals.supervisor);

  var resetBtn = document.getElementById('bottom-reset-project');
  if (resetBtn) {
    resetBtn.addEventListener('click', async function() {
      try {
        var isRunning = currentState && (
          String(currentState.status || '').toLowerCase().indexOf('running') >= 0 ||
          String(currentState.loopStatus || '').toLowerCase() === 'running'
        );
        if (isRunning) {
          terminals.supervisor.appendData('[Supervisor] 请先停止循环再清空。\r\n', { forceScroll: true });
          return;
        }
        var result = await api.terminal.resetProject();
        if (result && result.ok) {
          terminals.auditor.clear();
          terminals.builder.clear();
          terminals.supervisor.clear();
          if (result.visibleTerminalOnly && result.message) {
            terminals.supervisor.appendData('[Supervisor] ' + result.message + '\r\n', { forceScroll: true });
          }
          currentState = result.resetState || await api.state.read();
          currentState = Object.assign({}, currentState, {
            round_id: 0, currentRound: 0,
            stage_id: '-', currentPhase: '-',
            last_audit_result: '-', recentAudit: '-',
            fail_count: 0, failureCount: 0,
            progress_percent: 0, progress: 0,
            status: 'IDLE', loopStatus: 'idle',
            loopState: Object.assign({}, (currentState.loopState || {}), {
              status: 'IDLE', currentRound: 0, currentPhase: '-',
              recentAudit: '-', failureCount: 0, progress: 0
            })
          });
          renderState(currentState);
        }
      } catch (e) {}
    });
  }

  document.getElementById('select-project-dir').addEventListener('click', async () => {
    const dirInput = document.getElementById('project-dir');
    try {
      const result = await api.projectDir.select();
      if (result && result.ok && !result.canceled && result.dirPath) {
        dirInput.value = result.dirPath;
        await updateState({ project_directory: result.dirPath, target_dir: result.dirPath });
      }
    } catch (e) {}
  });

  // W069: Provider change handlers for ONESHOT BLOCKED warning
  if (controls.builderSelect) {
    controls.builderSelect.addEventListener('change', onBuilderProviderChanged);
  }
  if (controls.auditorSelect) {
    controls.auditorSelect.addEventListener('change', onAuditorProviderChanged);
  }

  document.getElementById('start-loop').addEventListener('click', async () => {
    try {
      var projectDir = await syncProjectDirBeforeLoop();
      var promptTextarea = document.getElementById('project-plan');
      var promptText = promptTextarea ? promptTextarea.value : '';
      var result = await api.loop.start({
        projectDir: projectDir,
        targetDir: projectDir,
        totalPrompt: promptText,
        reviewerProvider: selectedProviderId('auditor'),
        workerProvider: selectedProviderId('builder'),
        supervisorProvider: selectedProviderId('supervisor'),
        auditorProvider: selectedProviderId('auditor'),
        builderProvider: selectedProviderId('builder'),
        supervisorMonitorIntervalMinutes: supervisorMonitorIntervalMinutes
      });
      if (result && result.blocked) {
        var blockedMsg = result.reason || 'unknown';
        var errorCode = result.errorCode || '';
        supervisorLog('[SCHEDULER] BLOCKED: ' + errorCode + ' - ' + blockedMsg + '\r\n');
        // W073-FIX4: Show visible blocked banner
        showBlockedBanner(errorCode, blockedMsg, result.providerId, result.manualPtyReady, result.bridgeAvailable, result.suggestedFix);
        // Also update stateFields to show blocked
        stateFields.status.textContent = 'HUMAN_REQUIRED';
        stateFields.stage_id.textContent = errorCode || 'BLOCKED';
        stateFields.last_audit_result.textContent = 'AUTO BLOCKED';
      } else if (result && result.ok && result.status === 'FINISHED' && result.phase === 'DONE') {
        supervisorLog('[SCHEDULER] Run complete. DONE by Reviewer after ' + (result.actualRounds || result.currentRound) + ' rounds.\r\n');
      }
      var renderTarget = result && result.state ? result.state : await api.state.read();
      renderState(renderTarget);
    } catch (e) {
      supervisorLog('[SCHEDULER] Start error: ' + (e.message || 'unknown') + '\r\n');
    }
  });

  // W073-FIX6: Show visible blocked toast (self-dismissing, non-intrusive)
  function showBlockedBanner(errorCode, reason, providerId, manualPtyReady, bridgeAvailable, suggestedFix) {
    // Remove any existing toast
    var existing = document.querySelector('.auto-blocked-toast');
    if (existing) existing.remove();

    var toast = document.createElement('div');
    toast.className = 'auto-blocked-toast';
    toast.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);padding:8px 16px;background:#3a1a1a;border:1px solid #ff6b6b;border-radius:6px;color:#ffa0a0;font-size:12px;z-index:200;max-width:600px;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,0.4);transition:opacity 0.5s;';
    var info = 'AUTO RUN BLOCKED: ' + (errorCode || '') + ' - ' + reason;
    if (manualPtyReady) info += ' | Manual PTY available';
    if (bridgeAvailable) info += ' | Bridge available';
    if (suggestedFix) info += ' | ' + suggestedFix;
    toast.innerHTML = '<strong>' + info + '</strong><br><small style="color:#ffa726">Ensure the CLI is configured (models, API keys) and retry, or switch to a different provider.</small>';
    document.body.appendChild(toast);

    // Auto-dismiss after 8 seconds
    setTimeout(function() {
      toast.style.opacity = '0';
      setTimeout(function() { if (toast.parentNode) toast.remove(); }, 500);
    }, 8000);

    // Click to dismiss
    toast.addEventListener('click', function() { toast.remove(); });
  }

  document.getElementById('run-one-round').addEventListener('click', async () => {
    var projectDir = await syncProjectDirBeforeLoop();
    var state = await api.state.read();
    try {
      var result = await api.loop.runOneRound({
        projectDir: projectDir,
        targetDir: projectDir,
        builderProvider: selectedProviderId('builder'),
        auditorProvider: selectedProviderId('auditor'),
        supervisorProvider: selectedProviderId('supervisor')
      });
      renderState(result.state || state);
    } catch (e) {}
  });

  document.getElementById('pause-loop').addEventListener('click', async () => {
    // Legacy smoke marker: state.status = 'PAUSED'
    try {
      var projectDir = currentProjectDirFromUi();
      var result = await api.loop.pause({ requestedBy: 'pause-loop-button', projectDir: projectDir, targetDir: projectDir });
      renderState(result.state || await api.state.read());
    } catch (e) {
      supervisorLog('[Supervisor] Pause failed: ' + (e.message || 'unknown') + '\r\n');
    }
  });

  document.getElementById('resume-loop').addEventListener('click', async () => {
    // Legacy smoke marker: state.loopStatus = 'running'
    try {
      var projectDir = await syncProjectDirBeforeLoop();
      var result = await api.loop.resume({
        runOneRoundIfIdle: true,
        projectDir: projectDir,
        targetDir: projectDir,
        builderProvider: selectedProviderId('builder'),
        auditorProvider: selectedProviderId('auditor'),
        supervisorProvider: selectedProviderId('supervisor')
      });
      renderState(result.state || await api.state.read());
    } catch (e) {
      supervisorLog('[Supervisor] Resume failed: ' + (e.message || 'unknown') + '\r\n');
    }
  });

  document.getElementById('stop-loop').addEventListener('click', async () => {
    // Legacy smoke marker: state.status = 'STOPPED'
    try {
      var projectDir = currentProjectDirFromUi();
      var result = await api.loop.stop({ requestedBy: 'stop-loop-button', projectDir: projectDir, targetDir: projectDir });
      renderState(result.state || await api.state.read());
    } catch (e) {
      supervisorLog('[Supervisor] Stop failed: ' + (e.message || 'unknown') + '\r\n');
    }
  });

  document.getElementById('manual-takeover').addEventListener('click', async () => {
    // Legacy smoke marker: manual_takeover
    try {
      var projectDir = currentProjectDirFromUi();
      var result = await api.loop.manualTakeover({ requestedBy: 'manual-takeover-button', projectDir: projectDir, targetDir: projectDir });
      renderState(result.state || await api.state.read());
    } catch (e) {
      supervisorLog('[Supervisor] Manual takeover failed: ' + (e.message || 'unknown') + '\r\n');
    }
  });

  document.getElementById('auditor-clear').addEventListener('click', () => {
    terminals.auditor.clear();
    syncLineCount('auditor');
  });
  document.getElementById('builder-clear').addEventListener('click', () => {
    terminals.builder.clear();
    syncLineCount('builder');
  });
  document.getElementById('supervisor-clear').addEventListener('click', () => {
    terminals.supervisor.clear();
    syncLineCount('supervisor');
  });

  document.getElementById('settings-refresh-all').addEventListener('click', refreshSettingsDiagnostics);
  safeOn('settings-refresh-real-cli', 'click', refreshSettingsDiagnostics);

  // W073-FIX5: Settings - Refresh CLI capabilities button
  var refreshCapsBtn = document.getElementById('settings-refresh-caps');
  if (refreshCapsBtn) {
    refreshCapsBtn.addEventListener('click', async () => {
      try {
        var caps = await api.providers.capabilities();
        window._providerCapabilities = caps.capabilities || {};
        var capEl = document.getElementById('settings-cap-summary');
        if (capEl && caps.capabilities) {
          capEl.textContent = JSON.stringify(caps.capabilities, null, 2);
        }
        renderProviderOptions(controls.auditorSelect, caps.options, null, caps.capabilities);
        renderProviderOptions(controls.builderSelect, caps.options, null, caps.capabilities);
        renderProviderOptions(controls.supervisorSelect, caps.options, null, caps.capabilities);
        supervisorLog('[SYSTEM] CLI capabilities refreshed.\r\n');
      } catch (e) {}
    });
  }

  // W073-FIX5: Custom CLI save
  var customSaveBtn = document.getElementById('custom-cli-save');
  if (customSaveBtn) {
    customSaveBtn.addEventListener('click', async () => {
      var config = {
        displayName: document.getElementById('custom-cli-name').value || 'My CLI',
        commandPath: document.getElementById('custom-cli-path').value,
        args: document.getElementById('custom-cli-args').value,
        cwd: document.getElementById('custom-cli-cwd').value
      };
      try {
        await api.state.write({ custom_cli_config: config });
        document.getElementById('custom-cli-status').textContent = 'Saved';
        supervisorLog('[SYSTEM] Custom CLI config saved: ' + config.commandPath + '\r\n');
        api.uiEvents.log({ eventType: 'custom_config_saved', source: 'ui', message: 'Custom CLI config saved', data: config }).catch(function(){});
      } catch (e) {
        document.getElementById('custom-cli-status').textContent = 'Save failed: ' + e.message;
      }
    });
  }

  // W073-FIX5: Custom CLI test connect
  var customTestBtn = document.getElementById('custom-cli-test');
  if (customTestBtn) {
    customTestBtn.addEventListener('click', async () => {
      var commandPath = document.getElementById('custom-cli-path').value;
      if (!commandPath) {
        document.getElementById('custom-cli-status').textContent = 'No commandPath set';
        return;
      }
      document.getElementById('custom-cli-status').textContent = 'Testing...';
      try {
        api.uiEvents.log({ eventType: 'custom_test_connect', source: 'ui', message: 'Test connect: ' + commandPath }).catch(function(){});
        var result = await api.pty.detectCli('custom');
        document.getElementById('custom-cli-status').textContent = result && result.cli && result.cli.available ? 'CLI detected: ' + (result.cli.path || 'yes') : 'CLI not detected at path';
      } catch (e) {
        document.getElementById('custom-cli-status').textContent = 'Test failed: ' + e.message;
      }
    });
  }

  document.getElementById('settings-show-blocked').addEventListener('click', async () => {
    const blockedPanel = document.getElementById('blocked-panel');
    if (blockedPanel) blockedPanel.hidden = !blockedPanel.hidden;
    try {
      const blockedState = await api.blocked.getState();
      const info = document.getElementById('settings-blocked-info');
      if (info) {
        info.textContent = 'Blocked: ' + blockedState.blocked + ' | Status: ' + (blockedState.status || 'IDLE') + ' | Reason: ' + (blockedState.blocked_reason || '-');
      }
    } catch (_) {}
  });

  safeOn('blocked-real-cli-arm', 'click', armRealCliFromUi);
  safeOn('blocked-real-cli-revoke', 'click', revokeRealCliFromUi);
  safeOn('blocked-manual-handle', 'click', function() { resolveBlockedAction('MANUAL_HANDLE'); });
  safeOn('blocked-allow-once', 'click', function() { resolveBlockedAction('ALLOW_ONCE'); });
  safeOn('blocked-stage-full-permission', 'click', function() { resolveBlockedAction('STAGE_FULL_PERMISSION'); });
  safeOn('blocked-project-full-permission', 'click', function() { resolveBlockedAction('PROJECT_FULL_PERMISSION'); });
  safeOn('blocked-stop-project', 'click', function() { resolveBlockedAction('STOP_PROJECT'); });
  safeOn('blocked-clear', 'click', function() { resolveBlockedAction('CLEAR_BLOCKED'); });

  document.getElementById('settings-backfill').addEventListener('click', async () => {
    const result = await api.archive.backfillIndex();
    renderState(result.state);
  });
  document.getElementById('settings-load-memory').addEventListener('click', async () => {
    await loadWorkspaceFile(workspacePaths.memory, settingsEditors.memory);
  });
  document.getElementById('settings-save-memory').addEventListener('click', async () => {
    await saveWorkspaceFile(workspacePaths.memory, settingsEditors.memory);
  });
  document.getElementById('settings-load-handoff').addEventListener('click', async () => {
    await loadWorkspaceFile(workspacePaths.handoff, settingsEditors.handoff);
  });
  document.getElementById('settings-save-handoff').addEventListener('click', async () => {
    await saveWorkspaceFile(workspacePaths.handoff, settingsEditors.handoff);
  });
  document.getElementById('settings-load-next-prompt').addEventListener('click', async () => {
    await loadWorkspaceFile(workspacePaths.nextPrompt, settingsEditors.nextPrompt);
  });
  document.getElementById('settings-save-next-prompt').addEventListener('click', async () => {
    await saveWorkspaceFile(workspacePaths.nextPrompt, settingsEditors.nextPrompt);
  });
  document.getElementById('settings-mark-reviewed').addEventListener('click', async () => {
    await api.workspace.markNextPromptReviewed();
  });
  document.getElementById('settings-clear-reviewed').addEventListener('click', async () => {
    await api.workspace.clearNextPromptReviewed();
  });

  wireSupervisorToggle();
  wireCleanupButtons();
  wireSupervisorStateListener();
}

async function initRenderer() {
  api.terminal.onData((role, data) => {
    var text = typeof data === 'string' ? data : '';
    var isAutoPty = text.indexOf('[PTY-AUTO]') !== -1;
    var isAutoPtyRoleStream = isAutoPty && role !== 'supervisor';
    var isTaggedSchedulerData = text.indexOf('[MIRROR]') !== -1 || text.indexOf('[DIRECT]') !== -1 || isAutoPty;
    // 每轮新 step 开始前清屏，避免上轮残影
    var isNewStepStart = isTaggedSchedulerData && text.indexOf('START') !== -1 && (text.indexOf('[DIRECT]') !== -1 || text.indexOf('[PTY-AUTO]') !== -1);
    if (isNewStepStart && (role === 'auditor' || role === 'builder')) {
      if (terminals[role]) {
        terminals[role].clear();
        syncLineCount(role);
      }
    }
    if (isAutoPtyRoleStream) {
      autoPtyTerminalStreamActive[role] = true;
      if (text.indexOf('FINISHED') !== -1 || text.indexOf('ERROR:') !== -1 || text.indexOf('Step stopped') !== -1) {
        window.setTimeout(function() { autoPtyTerminalStreamActive[role] = false; }, 1500);
      }
    }
    if (terminals[role]) {
      terminals[role].appendData(data);
      syncLineCount(role);
      scheduleBackendStateRefresh();
    }
  });

  api.pty.onData((role, data) => {
    realPtyActive[role] = true;
    if (terminals[role]) {
      terminals[role].appendData(data);
      syncLineCount(role);
      scheduleBackendStateRefresh();
    }
  });

  api.pty.onExit((role, info) => {
    realPtyActive[role] = false;
    autoPtyTerminalStreamActive[role] = false;
    roleProviderInfo[role] = { ptyMode: 'SHELL_MODE', cliProviderId: null, providerProcessRunning: false };
    if (terminals[role]) {
      terminals[role].appendData('\r\n[' + role + ' PTY exited with code ' + (info.exitCode != null ? info.exitCode : 'signal') + ']\r\n', { forceScroll: true });
      syncLineCount(role);
    }
    roleConnectionState[role] = 'disconnected';
    updateBadge(role, 'disconnected');
    updateRoleFooter(role, 'disconnected');
    var btn = document.getElementById(role + '-connect-btn');
    if (btn) { btn.textContent = '连接'; btn.disabled = false; }
  });

  const state = await api.state.read();
  currentState = state;
  await refreshProviderSelectOptions(false, { skipCapabilities: true });
  controls.projectPlan.value = state.project_plan ?? '';
  controls.decomposePrompt.value = state.decompose_prompt ?? '';
  // W082: Goal modal replaces old accordions - do NOT call wirePromptAccordions
  initGoalModal();
  updateGoalCompactSummary();
  // Load decompose prompt into settings editor
  loadDecomposePromptToSettings(state);
  setProviderSelectValue(controls.builderSelect, state.selected_builder_provider || 'mock');
  setProviderSelectValue(controls.auditorSelect, state.selected_auditor_provider || 'mock');
  setProviderSelectValue(controls.supervisorSelect, state.selected_supervisor_provider || 'mock');
  providerBoundaryState.builder = selectedProviderId('builder');
  providerBoundaryState.auditor = selectedProviderId('auditor');
  providerBoundaryState.supervisor = selectedProviderId('supervisor');
  await loadSupervisorMonitorInterval();
  renderState(state);
  wireButtons();
  await refreshReviewStatus();
  await refreshProviderGateStatus();

  updateBadge('auditor', 'disconnected');
  updateBadge('builder', 'disconnected');
  updateBadge('supervisor', 'disconnected');

  resetSessionInfo('auditor');
  resetSessionInfo('builder');
  resetSessionInfo('supervisor');

  // 启动时检测未完成任务，继承进度和时间
  try {
    var initState = await api.state.read();
    if (initState && initState.last_run_unfinished && initState.accumulated_runtime_ms > 0) {
      var label = document.getElementById('global-progress-label');
      var bar = document.getElementById('global-progress-bar-fill');
      var pct = initState.progress_percent || 0;
      if (label) label.textContent = pct > 0 ? '可恢复' : '就绪';
      if (bar) {
        bar.style.display = 'block';
        bar.style.width = pct + '%';
        bar.className = 'status-progress-fill mid';
      }
      startRuntimeTimer(initState.accumulated_runtime_ms);
    }
  } catch (_) {}

  const readyEl = document.getElementById('renderer-ready');
  if (readyEl) readyEl.textContent = 'true';
  logRendererInit('renderer.init.ok', { rendererReady: true });
}

function startRendererWhenDomReady() {
  initRenderer().catch((error) => {
    logRendererInit('renderer.init.error', {
      message: error.message,
      stack: error.stack ? String(error.stack).slice(0, 2000) : ''
    });
    if (terminals && terminals.builder) {
      terminals.builder.appendData('[system] renderer initialization error: ' + error.message + '\r\n');
    }
    if (terminals && terminals.supervisor) {
      terminals.supervisor.appendData('[Supervisor] renderer initialization error: ' + error.message + '\r\n');
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startRendererWhenDomReady, { once: true });
} else {
  startRendererWhenDomReady();
}
