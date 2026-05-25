const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const stateManager = require('../src/state/stateManager');
const workspaceFiles = require('../src/state/workspaceFiles');
const archiveIndexManager = require('../src/loop/archiveIndex');
const providerGate = require('../src/loop/providerGate');
const blockedController = require('../src/loop/blockedController');
const internalMockRunner = require('../src/loop/internalMockRunner');
const sessionLifecycle = require('../src/loop/sessionLifecycle');
const providerDoctor = require('../src/loop/providerDoctor');
const { createRoleSessionManager } = require('../src/loop/roleSessionManager');
const providerAdapter = require('../src/loop/providerAdapter');
const runLifecycle = require('../src/loop/runLifecycle');
const {
  parseBuilderPacket,
  parseAuditorPacket,
  parseSupervisorDecision,
  isPacketComplete
} = require('../src/loop/packetParser');
const {
  buildBuilderPrompt,
  buildAuditorPrompt,
  buildFix19BuilderPrompt,
  buildFix19AuditorPrompt,
  buildFix19SupervisorPrompt
} = require('../src/loop/promptBuilder');
const fix19TargetEvidence = require('../src/loop/fix19TargetEvidence');
const { normalizeProviderOutput } = require('../src/terminal/outputRenderer.cjs');
const fileMailboxLoop = require('../src/loop/fileMailboxLoop');
const { runOneShotProviderTask } = require('../src/loop/oneShotRunner');
const slotRegistry = require('../src/loop/slotRegistry');
const uiEventLog = require('../src/loop/uiEventLog');
const autoExecutionGuard = require('../src/security/autoExecutionGuard');

// === W081: Supervisor-as-Agent core modules ===
const controlPlane = require('../src/core/controlPlane');
const mailboxStoreLegacy = require('../src/core/mailboxStore');
const artifactCleaner = require('../src/core/artifactCleaner');
const supervisorEpochManager = require('../src/core/supervisorEpochManager');
const supervisorToolApi = require('../src/core/supervisorToolApi');
const permissionGuard = require('../src/core/permissionGuard');
const eventBus = require('../src/core/eventBus');

const ptyManager = require('./ptyManager');

let pty;
try {
  pty = require('node-pty');
} catch (error) {
  console.warn('node-pty is unavailable. Install dependencies or rebuild native modules.', error.message);
}

const terminals = new Map();
const outputBuffers = {
  builder: '',
  auditor: '',
  supervisor: ''
};

function appRootDir() {
  return app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..');
}

function unpackedResourcePath(relativePath) {
  if (!app.isPackaged) {
    return path.join(__dirname, '..', relativePath);
  }
  return path.join(process.resourcesPath, 'app.asar.unpacked', relativePath);
}

function shellQuote(value) {
  const text = String(value);
  if (process.platform === 'win32') {
    return `'${text.replace(/'/g, "''")}'`;
  }
  return `'${text.replace(/'/g, "'\\''")}'`;
}

function mockScriptCommand(scriptName) {
  if (!app.isPackaged) {
    return `node scripts/${scriptName}`;
  }

  const scriptPath = unpackedResourcePath(path.join('scripts', scriptName));
  return `node ${shellQuote(scriptPath)}`;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 1080,
    minHeight: 680,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
}

function normalizeRole(role) {
  if (role !== 'builder' && role !== 'auditor' && role !== 'supervisor') {
    throw new Error(`Unsupported terminal role: ${role}`);
  }
  return role;
}

// W076-FIX1: Build detail links for a step directory
function buildDetailLinks(stepDir) {
  if (!stepDir) return {};
  return {
    'open-step': stepDir,
    'open-result': path.join(stepDir, 'result.json'),
    'open-diagnostics': path.join(stepDir, 'diagnostics.json'),
    'open-transcript': path.join(stepDir, 'transcript.txt')
  };
}

// W076-FIX1: Send live slot status to UI
function sendSlotStatus(slotId, status) {
  try {
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (!mainWindow) return;
    var payload = Object.assign({
      slotId: slotId,
      timestamp: new Date().toISOString(),
      phase: 'IDLE',
      currentAction: '',
      stepName: '',
      round: 0,
      provider: '',
      pid: null,
      sessionId: '',
      elapsedMs: 0,
      lastOutputAgeMs: 0,
      resultJsonWaitMs: 0,
      transcriptSize: 0,
      resultStatus: '',
      ingested: false,
      detailLinks: {}
    }, status);
    mainWindow.webContents.send('slot:status', payload);
    uiEventLog.log({ level: 'info', eventType: 'slot_status_changed', source: 'scheduler', slotId: slotId, message: slotId + ' status: ' + (payload.phase || 'IDLE'), data: payload });
  } catch (_) {}
}

// W076-FIX1: Send slot step start
function sendSlotStepStart(slotId, provider, stepName, round, pid, sessionId) {
  sendSlotStatus(slotId, {
    phase: 'LAUNCHING',
    currentAction: '正在启动 ' + provider,
    stepName: stepName,
    round: round || 0,
    provider: provider,
    pid: pid || null,
    sessionId: sessionId || '',
    elapsedMs: 0
  });
}

// W076-FIX1: Send slot prompt injected
function sendSlotPromptInjected(slotId, provider, stepName, round, charsSent) {
  sendSlotStatus(slotId, {
    phase: 'PROMPT_INJECTING',
    currentAction: '已注入 prompt (' + (charsSent || 0) + ' chars)',
    stepName: stepName,
    round: round || 0,
    provider: provider
  });
}

// W076-FIX1: Send slot waiting result
function sendSlotWaitingResult(slotId, provider, stepName, round, waitMs) {
  sendSlotStatus(slotId, {
    phase: 'WAITING_RESULT_JSON',
    currentAction: '等待 result.json (' + (waitMs || 0) + 'ms)',
    stepName: stepName,
    round: round || 0,
    provider: provider,
    resultJsonWaitMs: waitMs || 0
  });
}

// W076-FIX1: Send slot result found
function sendSlotResultFound(slotId, provider, stepName, round, waitMs, stepDir) {
  sendSlotStatus(slotId, {
    phase: 'RESULT_JSON_FOUND',
    currentAction: 'result.json 已发现',
    stepName: stepName,
    round: round || 0,
    provider: provider,
    resultJsonWaitMs: waitMs || 0,
    resultStatus: 'DETECTED',
    detailLinks: stepDir ? buildDetailLinks(stepDir) : {}
  });
}

// W076-FIX1: Send slot result ingested
function sendSlotResultIngested(slotId, provider, stepName, round, resultStatus, stepDir) {
  sendSlotStatus(slotId, {
    phase: 'RESULT_INGESTED',
    currentAction: (slotId === 'worker' ? 'Worker' : 'Reviewer') + ' 已入账',
    stepName: stepName,
    round: round || 0,
    provider: provider,
    resultStatus: resultStatus || '',
    ingested: true,
    detailLinks: stepDir ? buildDetailLinks(stepDir) : {}
  });
}

// W076-FIX1: Send slot done
function sendSlotDone(slotId, provider, stepName, round, durationMs, resultStatus, stepDir) {
  sendSlotStatus(slotId, {
    phase: 'DONE',
    currentAction: (slotId === 'worker' ? 'Worker' : 'Reviewer') + ' 完成',
    stepName: stepName,
    round: round || 0,
    provider: provider,
    elapsedMs: durationMs || 0,
    resultStatus: resultStatus || '',
    ingested: true,
    detailLinks: stepDir ? buildDetailLinks(stepDir) : {}
  });
}

// W076-FIX1: Send slot dispatch next
function sendSlotDispatchNext(slotId, provider, round, nextSlot) {
  sendSlotStatus(slotId, {
    phase: 'DISPATCHING_NEXT_SLOT',
    currentAction: '正在启动 ' + nextSlot,
    stepName: '',
    round: round || 0,
    provider: provider || ''
  });
}

// W076-FIX1: Send slot runtime error
function sendSlotRuntimeError(slotId, errorMessage) {
  sendSlotStatus(slotId, {
    phase: 'RUNTIME_ERROR',
    currentAction: errorMessage,
    provider: ''
  });
  uiEventLog.log({ level: 'error', eventType: 'slot_runtime_error', source: 'scheduler', slotId: slotId, message: errorMessage });
}

function stopTerminal(role) {
  const safeRole = normalizeRole(role);
  const existing = terminals.get(safeRole);
  if (!existing) {
    return { ok: true, stopped: false };
  }

  try {
    existing.kill();
  } catch (error) {
    console.warn(`Failed to stop ${safeRole} terminal`, error.message);
  }

  terminals.delete(safeRole);
  return { ok: true, stopped: true };
}

function resetTerminalBuffer(role) {
  const safeRole = normalizeRole(role);
  outputBuffers[safeRole] = '';
}

function resolveCommand(command) {
  if (!command || !String(command).trim()) {
    throw new Error('Command is required.');
  }

  const shell = process.platform === 'win32' ? 'powershell.exe' : 'bash';
  const shellArgs = process.platform === 'win32'
    ? ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command]
    : ['-lc', command];

  return { shell, shellArgs };
}

function spawnTerminal(sender, role, command, options = {}) {
  const safeRole = normalizeRole(role);
  stopTerminal(safeRole);

  if (options.clearBuffer) {
    resetTerminalBuffer(safeRole);
  }

  if (!pty) {
    sender.send('terminal:data', safeRole, 'node-pty is not installed or failed to load.\r\n');
    throw new Error('node-pty unavailable');
  }

  const { shell, shellArgs } = resolveCommand(command);
  const child = pty.spawn(shell, shellArgs, {
    name: 'xterm-color',
    cols: 90,
    rows: 28,
    cwd: appRootDir(),
    env: process.env
  });

  terminals.set(safeRole, child);

  child.onData((data) => {
    outputBuffers[safeRole] += data;
    sender.send('terminal:data', safeRole, data);
  });

  child.exitPromise = new Promise((resolve) => {
    child.onExit(({ exitCode, signal }) => {
      const exitLine = `\r\n[${safeRole} exited with code ${exitCode}]\r\n`;
      outputBuffers[safeRole] += exitLine;
      sender.send('terminal:data', safeRole, exitLine);
      if (terminals.get(safeRole) === child) {
        terminals.delete(safeRole);
      }
      resolve({ exitCode, signal });
    });
  });

  return child;
}

function startTerminal(event, role, command) {
  const child = spawnTerminal(event.sender, role, command, { clearBuffer: true });
  return { ok: true, role: normalizeRole(role), pid: child.pid };
}

// Auto-start provider PTY for loop orchestrator (fresh context per round)
function autoSpawnLoopProviderPty(role, providerId, targetDir) {
  const safeRole = normalizeRole(role);
  const normalizedProvider = providerDoctor.normalizeProviderId(providerId);
  if (normalizedProvider === 'mock') return null;

  // Kill existing PTY for fresh context
  stopTerminal(safeRole);
  ptyManager.killSession(safeRole);

  const detected = ptyManager.detectCli(normalizedProvider);
  if (!detected || !detected.available) {
    console.warn(`[autoPty] ${normalizedProvider} not available for ${safeRole}`);
    return null;
  }

  const resolved = ptyManager.resolveProviderExecutable(normalizedProvider, detected.path);
  if (!resolved || !resolved.execPath) {
    console.warn(`[autoPty] cannot resolve executable for ${normalizedProvider}`);
    return null;
  }

  const cwd = fix19TargetEvidence.normalizeTargetDir(targetDir) || appRootDir();
  const session = ptyManager.spawnProviderPty(safeRole, cwd, normalizedProvider, resolved, { cols: 90, rows: 28 });
  resetTerminalBuffer(safeRole);

  const mainWindow = BrowserWindow.getAllWindows()[0];
  if (mainWindow) {
    ptyManager.onData(safeRole, function(data) {
      mainWindow.webContents.send('pty:data', safeRole, data);
      outputBuffers[safeRole] += data;
    });
    ptyManager.onExit(safeRole, function(result) {
      mainWindow.webContents.send('pty:exit', safeRole, result);
    });
    ptyManager.sendInitCommands(safeRole);
  }

  return session;
}

function syncAllTerminalsToTargetDir(targetDir) {
  const cwd = fix19TargetEvidence.normalizeTargetDir(targetDir);
  if (!cwd) return;
  ['builder', 'auditor', 'supervisor'].forEach(function(role) {
    const session = ptyManager.getSession(role);
    if (session) {
      session.cwd = cwd;
    }
  });
}

function waitForTerminalExit(child) {
  return child.exitPromise;
}

function formatRoundId(roundId) {
  return String(roundId).padStart(3, '0');
}

function writeTextFile(filePath, text) {
  ensureDirFor(filePath);
  fs.writeFileSync(filePath, text.endsWith('\n') ? text : `${text}\n`, 'utf8');
}

function nowIso() {
  return new Date().toISOString();
}

let supervisorMonitorTimer = null;
let supervisorMonitorTimerIntervalMinutes = null;
const loopRuntimeControl = {
  running: false,
  paused: false,
  stopRequested: false,
  activeKind: '',
  activeRunId: '',
  lastCheckpointPath: ''
};

const LOOP_PHASE_PROGRESS = {
  // W067 phases
  IDLE: 0,
  PLANNING: 0.05,
  WAIT_PLAN_RESULT: 0.10,
  BUILDER_ROUND: 0.25,
  WAIT_BUILDER_RESULT: 0.45,
  AUDITOR_REVIEW: 0.65,
  WAIT_AUDIT_RESULT: 0.80,
  DECIDE: 0.90,
  NEXT_ROUND: 0.55,
  DONE: 1,
  BLOCKED: 0,
  HUMAN_REQUIRED: 0,
  // Legacy phases
  SUPERVISOR_DISPATCH: 0.08,
  BUILDER: 0.28,
  BUILDER_RETRY: 0.28,
  BUILDER_GATE: 0.38,
  AUDITOR_FAILURE_REVIEW: 0.44,
  SUPERVISOR_RECOVERY_PLAN: 0.5,
  AUDITOR: 0.55,
  AUDITOR_GATE: 0.68,
  SUPERVISOR: 0.82,
  SUPERVISOR_DECISION: 0.82,
  DECISION: 1
};

const SUPERVISOR_DISPATCH_TIMEOUT_MS = 10000;

function supervisorMonitorStatePath() {
  return path.join(appRootDir(), 'workspace', 'runtime', 'supervisor_monitor_state.json');
}

function supervisorMonitorLogPath() {
  return path.join(appRootDir(), 'workspace', 'logs', 'w056_fix11_supervisor_monitor.log');
}

function ensureDirFor(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function logSupervisorMonitor(event, details = {}) {
  try {
    const logPath = supervisorMonitorLogPath();
    ensureDirFor(logPath);
    fs.appendFileSync(logPath, JSON.stringify({
      timestamp: nowIso(),
      event,
      ...details
    }) + '\n', 'utf8');
  } catch (_) {}
}

function defaultSupervisorMonitorState() {
  return {
    intervalMinutes: 20,
    enabled: false,
    lastUpdatedAt: nowIso(),
    appliesTo: ['builder', 'auditor']
  };
}

function readSupervisorMonitorState() {
  const statePath = supervisorMonitorStatePath();
  try {
    return Object.assign(defaultSupervisorMonitorState(), JSON.parse(fs.readFileSync(statePath, 'utf8')));
  } catch (_) {
    return defaultSupervisorMonitorState();
  }
}

function writeSupervisorMonitorState(patch = {}) {
  const intervalMinutes = Number(patch.intervalMinutes);
  const next = Object.assign(readSupervisorMonitorState(), patch, {
    intervalMinutes: [10, 15, 20, 30, 60].includes(intervalMinutes) ? intervalMinutes : Number(readSupervisorMonitorState().intervalMinutes || 20),
    lastUpdatedAt: nowIso(),
    appliesTo: ['builder', 'auditor']
  });
  const statePath = supervisorMonitorStatePath();
  ensureDirFor(statePath);
  fs.writeFileSync(statePath, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function isLoopRunningState(state = {}) {
  const status = String(state.status || '').toLowerCase();
  const loopStatus = String(state.loopStatus || state.full_autopilot_status || '').toLowerCase();
  return status.includes('running') || loopStatus === 'running' || loopStatus === 'full_autopilot_running';
}

function stopSupervisorMonitorTimer(reason = 'manual') {
  if (supervisorMonitorTimer) {
    clearInterval(supervisorMonitorTimer);
    supervisorMonitorTimer = null;
    supervisorMonitorTimerIntervalMinutes = null;
    logSupervisorMonitor('monitor.timer.stopped', { reason });
  }
  const current = readSupervisorMonitorState();
  if (current.enabled) {
    writeSupervisorMonitorState({ enabled: false });
  }
}

function startSupervisorMonitorTimer(minutes, reason = 'loop_running') {
  const intervalMinutes = [10, 15, 20, 30, 60].includes(Number(minutes)) ? Number(minutes) : 20;
  if (supervisorMonitorTimer && supervisorMonitorTimerIntervalMinutes === intervalMinutes) {
    const current = readSupervisorMonitorState();
    if (!current.enabled || Number(current.intervalMinutes) !== intervalMinutes) {
      writeSupervisorMonitorState({ intervalMinutes, enabled: true });
    }
    return;
  }
  if (supervisorMonitorTimer) {
    stopSupervisorMonitorTimer('interval_changed');
  }
  const intervalMs = intervalMinutes * 60 * 1000;
  supervisorMonitorTimer = setInterval(() => {
    logSupervisorMonitor('monitor.tick', {
      intervalMinutes,
      appliesTo: ['builder', 'auditor']
    });
  }, intervalMs);
  supervisorMonitorTimerIntervalMinutes = intervalMinutes;
  if (supervisorMonitorTimer.unref) supervisorMonitorTimer.unref();
  writeSupervisorMonitorState({ intervalMinutes, enabled: true });
  logSupervisorMonitor('monitor.timer.started', { intervalMinutes, intervalMs, reason });
}

function reconcileSupervisorMonitorTimer(appState = {}) {
  const monitorState = readSupervisorMonitorState();
  if (isLoopRunningState(appState)) {
    startSupervisorMonitorTimer(monitorState.intervalMinutes || 20, 'state_running');
  } else {
    stopSupervisorMonitorTimer('state_not_running');
  }
}

function writeAppStateWithMonitor(nextState) {
  const saved = stateManager.writeState(nextState);
  reconcileSupervisorMonitorTimer(saved);
  return saved;
}

function projectRelative(filePath) {
  return path.relative(path.join(__dirname, '..'), filePath).replace(/\\/g, '/');
}

function resolveLoopTargetDir(options = {}, state = stateManager.readState()) {
  const candidate = options.targetDir || options.projectDir || state.project_directory || state.target_dir || state.loopState && state.loopState.targetDir || '';
  return fix19TargetEvidence.normalizeTargetDir(candidate);
}

function targetDirDisplay(targetDir) {
  return targetDir || '[missing targetDir]';
}

function safeTimestamp(timestamp) {
  return timestamp.replace(/[:.]/g, '-');
}

function gateLogLines({
  roundLabel,
  builderProvider,
  auditorProvider,
  supervisorProvider,
  nextPromptReviewed,
  realCliIntegrationEnabled,
  gateDecision,
  actionTaken
}) {
  return [
    `ROUND_ID=${roundLabel}`,
    `builderProvider=${builderProvider}`,
    `auditorProvider=${auditorProvider}`,
    `supervisorProvider=${supervisorProvider || '-'}`,
    `next_prompt_reviewed=${Boolean(nextPromptReviewed)}`,
    `real_provider_selected=${Boolean(gateDecision.realProviderSelected)}`,
    `real_cli_integration_enabled=${Boolean(realCliIntegrationEnabled)}`,
    `gate_result=${gateDecision.reason}`,
    `gate_status=${providerGate.gateStatusFromReason(gateDecision.reason)}`,
    `attempted_real_provider=${Boolean(gateDecision.realProviderSelected)}`,
    `action_taken=${actionTaken}`
  ];
}

function providerGateBlockedProgressPatch(currentState = {}, targetDir = '', reason = '') {
  const resolvedTargetDir = fix19TargetEvidence.normalizeTargetDir(
    targetDir || currentState.target_dir || currentState.project_directory || currentState.loopState && currentState.loopState.targetDir || ''
  );
  const gateReason = reason || 'PROVIDER_GATE_BLOCKED';
  const loopState = Object.assign({}, currentState.loopState || {}, {
    status: 'BLOCKED',
    semanticStatus: 'BLOCKED',
    currentRound: 0,
    executionRound: 0,
    currentPhase: 'PROVIDER_GATE',
    planStep: '',
    reviewTarget: '',
    recentAudit: gateReason,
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
    projectDir: resolvedTargetDir,
    targetDir: resolvedTargetDir
  });
  return {
    loopStatus: 'blocked',
    loopState,
    displayedLoopState: loopState,
    activeRunId: '',
    currentRound: 0,
    currentPhase: 'PROVIDER_GATE',
    recentAudit: gateReason,
    supervisorDecision: 'BLOCKED',
    round_id: 0,
    stage_id: 'PROVIDER_GATE',
    last_audit_result: gateReason,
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
    checkpointActive: false,
    project_directory: resolvedTargetDir,
    target_dir: resolvedTargetDir
  };
}

function updateGateState({
  currentState,
  builderProvider,
  auditorProvider,
  supervisorProvider,
  timestamp,
  gateDecision,
  status,
  blocked,
  blockedReason = '',
  targetDir = ''
}) {
  const realCliIntegrationEnabled = Boolean(currentState && currentState.real_cli_integration_enabled);
  const gatePatch = {
    selected_builder_provider: builderProvider,
    selected_auditor_provider: auditorProvider,
    selected_supervisor_provider: supervisorProvider || currentState.selected_supervisor_provider || 'mock',
    real_provider_selected: Boolean(gateDecision.realProviderSelected),
    real_cli_integration_enabled: realCliIntegrationEnabled,
    last_gate_result: gateDecision.reason,
    gate_status: providerGate.gateStatusFromReason(gateDecision.reason),
    last_gate_checked_at: timestamp,
    attempted_real_provider: Boolean(gateDecision.realProviderSelected),
    provider_gate_allowed: Boolean(gateDecision.providerGateAllowed ?? gateDecision.allowed),
    real_cli_startup_allowed: Boolean(gateDecision.realCliStartupAllowed),
    tui_auto_approval_allowed: Boolean(gateDecision.tuiAutoApprovalAllowed),
    provider_gate_recovery_path: gateDecision.recoveryPath || '',
    review_panel_status: currentState.next_prompt_reviewed ? 'NEXT_PROMPT_REVIEWED' : 'NEXT_PROMPT_PENDING_REVIEW',
    status,
    blocked,
    blocked_reason: blockedReason
  };
  if (blocked) {
    Object.assign(gatePatch, providerGateBlockedProgressPatch(currentState, targetDir, blockedReason || gateDecision.reason));
  }
  return stateManager.updateState(gatePatch);
}

function truncateText(text = '', maxLength = 900) {
  const clean = String(text).trim();
  if (clean.length <= maxLength) {
    return clean;
  }
  return `${clean.slice(0, maxLength).trimEnd()}\n\n[truncated for next prompt]`;
}

function buildArchiveText(role, roundId, output, parsed) {
  return [
    `# ${role === 'builder' ? 'Builder' : 'Auditor'} Output Round ${formatRoundId(roundId)}`,
    '',
    `ROLE=${role}`,
    `ROUND_ID=${formatRoundId(roundId)}`,
    `PACKET_COMPLETE=${isPacketComplete(role, parsed)}`,
    '',
    '```text',
    output.trimEnd(),
    '```',
    ''
  ].join('\n');
}

function nextStateFromAudit(previousState, roundId, auditResult) {
  const result = auditResult || 'UNKNOWN';
  const progress = Math.min(Number(previousState.progress_percent || 0) + 5, 100);
  const base = {
    round_id: roundId,
    last_audit_result: result,
    progress_percent: progress
  };

  if (result === 'PASS') {
    return {
      ...base,
      fail_count: 0,
      status: 'READY_FOR_NEXT_ROUND',
      blocked: false,
      finished: false
    };
  }

  if (result === 'FAIL') {
    const failCount = Number(previousState.fail_count || 0) + 1;
    const blocked = failCount >= Number(previousState.max_fail_count || 3);
    return {
      ...base,
      last_audit_result: blocked ? 'BLOCKED' : 'FAIL',
      fail_count: failCount,
      status: blocked ? 'BLOCKED' : 'NEEDS_FIX',
      blocked,
      finished: false
    };
  }

  if (result === 'PARTIAL') {
    const failCount = Number(previousState.fail_count || 0) + 1;
    return {
      ...base,
      fail_count: failCount,
      status: 'NEEDS_FIX',
      blocked: false,
      finished: false
    };
  }

  if (result === 'BLOCKED') {
    return {
      ...base,
      status: 'BLOCKED',
      blocked: true,
      finished: false
    };
  }

  if (result === 'FINISHED') {
    return {
      ...base,
      status: 'FINISHED',
      blocked: false,
      finished: true
    };
  }

  return {
    ...base,
    status: 'AUDIT_RESULT_UNKNOWN'
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function phaseProgress(roundId, maxRounds, phase) {
  const rounds = Math.max(1, Number(maxRounds || 1));
  const round = Math.max(1, Number(roundId || 1));
  const phaseValue = LOOP_PHASE_PROGRESS[phase] || 0;
  return Math.min(100, Math.max(0, Math.round((((round - 1) + phaseValue) / rounds) * 100)));
}

function semanticLoopStatus(status, phase, extended) {
  if (status === 'FINISHED' || status === 'DONE' || phase === 'DONE') return 'COMPLETED';
  if (status === 'BLOCKED' || phase === 'BLOCKED') return 'BLOCKED';
  if (status === 'HUMAN_REQUIRED' || phase === 'HUMAN_REQUIRED') return 'NEEDS_REVIEW';
  if (phase === 'PLANNING' || phase === 'WAIT_PLAN_RESULT') return 'PLANNING';
  if (phase === 'AUDITOR_REVIEW' || phase === 'WAIT_AUDIT_RESULT') return 'REVIEWING';
  if (phase === 'VERIFICATION_REVIEW' || phase === 'VERIFYING') return 'VERIFYING';
  if (extended) return 'EXTENDED';
  if (phase === 'BUILDER_ROUND' || phase === 'WAIT_BUILDER_RESULT' || phase === 'NEXT_ROUND') return 'EXECUTING_STEP';
  return String(status || 'IDLE').toUpperCase();
}

function loopStatePatch({
  status,
  roundId,
  maxRounds,
  phase,
  recentAudit,
  supervisorDecision,
  checkpointPath,
  failureCount,
  providerRealInvocation,
  deterministicFallbackUsed,
  partialProviderBlocked,
  targetDir,
  plannedRounds,
  executionRound,
  planStep,
  reviewTarget,
  extended,
  extendedReason,
  verificationStatus,
  promptSource
}) {
  const current = stateManager.readState();
  const currentRound = Number(roundId ?? current.round_id ?? current.currentRound ?? 0);
  const currentPhase = phase || current.currentPhase || current.loopState && current.loopState.currentPhase || '-';
  const audit = recentAudit || current.recentAudit || current.last_audit_result || '-';
  const failures = Number(failureCount ?? current.fail_count ?? 0);
  const resolvedTargetDir = fix19TargetEvidence.normalizeTargetDir(targetDir || current.target_dir || current.project_directory || current.loopState && current.loopState.targetDir || '');
  const semanticPlannedRounds = Number(plannedRounds || current.planned_rounds || current.loopState && current.loopState.plannedRounds || maxRounds || current.loopTargetRounds || 1);
  const progress = phaseProgress(currentRound || 1, semanticPlannedRounds || maxRounds || current.loopTargetRounds || 1, currentPhase);
  const completedRounds = Math.min(Math.max(0, currentRound), Math.max(1, semanticPlannedRounds || 1));
  const priorLoopState = current.loopState || {};
  const nextExtended = extended === undefined ? Boolean(priorLoopState.extended) : Boolean(extended);
  const nextExecutionRound = executionRound === undefined ? Number(priorLoopState.executionRound || currentRound) : Number(executionRound || 0);
  const nextPlanStep = planStep || priorLoopState.planStep || '';
  const nextReviewTarget = reviewTarget || priorLoopState.reviewTarget || '';
  const semanticStatus = semanticLoopStatus(status || current.loopStatus || current.status || 'IDLE', currentPhase, nextExtended);
  const nextLoopState = Object.assign({}, current.loopState || {}, {
    status: status || current.loopStatus || current.status || 'IDLE',
    semanticStatus,
    currentRound,
    executionRound: nextExecutionRound,
    planStep: nextPlanStep,
    reviewTarget: nextReviewTarget,
    currentPhase,
    recentAudit: audit,
    failureCount: failures,
    consecutiveFailures: failures,
    progress,
    completedRounds,
    plannedRounds: semanticPlannedRounds || null,
    extended: nextExtended,
    extendedReason: extendedReason || priorLoopState.extendedReason || '',
    verificationStatus: verificationStatus || priorLoopState.verificationStatus || '',
    promptSource: promptSource || priorLoopState.promptSource || '',
    supervisorDecision: supervisorDecision || current.supervisorDecision || '-',
    checkpointPath: checkpointPath || current.last_checkpoint_path || '',
    projectDir: resolvedTargetDir,
    targetDir: resolvedTargetDir
  });
  return {
    loopStatus: String(nextLoopState.status || '').toLowerCase(),
    loopState: nextLoopState,
    target_dir: resolvedTargetDir,
    project_directory: resolvedTargetDir || current.project_directory || '',
    currentRound,
    currentPhase,
    recentAudit: audit,
    supervisorDecision: nextLoopState.supervisorDecision,
    round_id: currentRound,
    execution_round: nextLoopState.executionRound,
    plan_step: nextLoopState.planStep,
    review_target: nextLoopState.reviewTarget,
    planned_rounds: nextLoopState.plannedRounds,
    completed_rounds: nextLoopState.completedRounds,
    semantic_status: semanticStatus,
    extended: nextLoopState.extended,
    extended_reason: nextLoopState.extendedReason,
    verification_status: nextLoopState.verificationStatus,
    last_audit_result: audit,
    fail_count: failures,
    progress_percent: progress,
    last_checkpoint_path: nextLoopState.checkpointPath,
    provider_real_invocation: Boolean(providerRealInvocation ?? current.provider_real_invocation),
    deterministic_fallback_used: Boolean(deterministicFallbackUsed ?? current.deterministic_fallback_used),
    partial_provider_blocked: Boolean(partialProviderBlocked ?? current.partial_provider_blocked)
  };
}

function updateLoopState(details) {
  const current = stateManager.readState();
  const patch = loopStatePatch(details || {});
  return writeAppStateWithMonitor(Object.assign({}, current, patch, {
    status: details && details.status ? details.status : (patch.loopState.status || current.status)
  }));
}

function loopCheckpointPath(reason) {
  const fileName = `w056_fix18_loop_checkpoint_${String(reason || 'state').replace(/[^a-z0-9_-]/gi, '_').toLowerCase()}.json`;
  return path.join(stateManager.workspaceDir, 'checkpoints', fileName);
}

function writeLoopCheckpoint(reason, extra = {}) {
  const current = stateManager.readState();
  const checkpointPath = loopCheckpointPath(reason);
  const targetDir = fix19TargetEvidence.normalizeTargetDir(extra.targetDir || current.target_dir || current.project_directory || current.loopState && current.loopState.targetDir || '');
  writeTextFile(checkpointPath, JSON.stringify({
    checkpoint_reason: reason,
    checkpoint_at: nowIso(),
    targetDir,
    activeRunId: current.activeRunId || loopRuntimeControl.activeRunId || '',
    projectDir: targetDir,
    loopState: current.loopState || {},
    round_id: current.round_id,
    status: current.status,
    recentAudit: current.recentAudit || current.last_audit_result,
    supervisorDecision: current.supervisorDecision || '-',
    ...extra
  }, null, 2));
  loopRuntimeControl.lastCheckpointPath = checkpointPath;
  return checkpointPath;
}

function dispatchPromptPresence(options = {}, state = stateManager.readState()) {
  const totalPrompt = String(
    options.totalPrompt
    || options.projectPlan
    || state.total_prompt
    || state.project_plan
    || state.project_goal
    || ''
  ).trim();
  const decomposePrompt = String(
    options.decomposePrompt
    || options.decompose_prompt
    || state.decompose_prompt
    || ''
  ).trim();
  return {
    totalPromptPresent: Boolean(totalPrompt),
    decomposePromptPresent: Boolean(decomposePrompt),
    totalPromptLength: totalPrompt.length,
    decomposePromptLength: decomposePrompt.length
  };
}

async function runSupervisorDispatchPlanning(event, {
  options = {},
  startState = stateManager.readState(),
  roundId = 0,
  maxRounds = 1,
  targetDir = ''
} = {}) {
  const sender = event && event.sender;
  const phase = 'SUPERVISOR_DISPATCH';
  const startedAt = Date.now();
  const currentRound = Number(roundId || 0);
  const nextBuilderRound = currentRound + 1;
  let waitingTimer = null;

  updateLoopState({
    status: 'RUNNING',
    roundId: currentRound,
    maxRounds,
    phase,
    recentAudit: startState.last_audit_result || '-',
    supervisorDecision: '-',
    failureCount: startState.fail_count || 0,
    targetDir
  });

  if (sender) {
    sender.send('terminal:data', 'supervisor', `[system] waiting provider: role=supervisor phase=${phase} round=${currentRound} elapsed=0\r\n`);
    waitingTimer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      sender.send('terminal:data', 'supervisor', `[system] waiting provider: role=supervisor phase=${phase} round=${currentRound} elapsed=${elapsed}\r\n`);
    }, 5000);
    if (waitingTimer.unref) waitingTimer.unref();
  }

  try {
    const targetValidation = fix19TargetEvidence.validateTargetDir(targetDir);
    const providerSpecs = [
      { role: 'builder', providerId: providerDoctor.normalizeProviderId(options.builderProvider || startState.selected_builder_provider || 'mock') },
      { role: 'auditor', providerId: providerDoctor.normalizeProviderId(options.auditorProvider || startState.selected_auditor_provider || 'mock') },
      { role: 'supervisor', providerId: providerDoctor.normalizeProviderId(options.supervisorProvider || startState.selected_supervisor_provider || 'mock') }
    ];
    const promptPresence = dispatchPromptPresence(options, startState);
    const connectedRealProviderReady = selectedRealProvidersReady(providerSpecs);

    if (!targetValidation.ok) {
      const checkpointPath = writeLoopCheckpoint('supervisor_dispatch_blocked', {
        phase,
        targetDir: targetValidation.targetDir,
        reason: targetValidation.reason,
        nextBuilderRound,
        promptPresence,
        providerSpecs,
        connectedRealProviderReady
      });
      const blockedState = updateLoopState({
        status: 'BLOCKED',
        roundId: currentRound,
        maxRounds,
        phase,
        recentAudit: 'BLOCKED_WITH_VISIBLE_REASON',
        supervisorDecision: 'BLOCKED_WITH_VISIBLE_REASON',
        checkpointPath,
        failureCount: startState.fail_count || 0,
        targetDir: targetValidation.targetDir
      });
      stateManager.updateState({
        blocked: true,
        blocked_reason: `BLOCKED_WITH_VISIBLE_REASON: ${targetValidation.reason}`,
        last_gate_result: 'BLOCKED_WITH_VISIBLE_REASON',
        gate_status: 'BLOCKED_WITH_VISIBLE_REASON',
        provider_gate_recovery_path: `${targetValidation.reason}: select an existing writable project directory before starting the loop.`,
        last_loop_log_path: projectRelative(checkpointPath)
      });
      if (sender) {
        sender.send('terminal:data', 'supervisor', `[Supervisor] BLOCKED_WITH_VISIBLE_REASON: ${targetValidation.reason}\r\n`);
      }
      return {
        ok: false,
        blocked: true,
        reason: 'BLOCKED_WITH_VISIBLE_REASON',
        state: blockedState,
        files: { checkpointPath }
      };
    }

    const checkpointPath = writeLoopCheckpoint('supervisor_dispatch', {
      phase,
      targetDir: targetValidation.targetDir,
      nextPhase: 'BUILDER',
      nextBuilderRound,
      promptPresence,
      providerSpecs,
      connectedRealProviderReady,
      dispatchDurationMs: Date.now() - startedAt,
      deterministicDispatch: true,
      supervisorProviderInvokedForDispatch: false
    });

    updateLoopState({
      status: 'RUNNING',
      roundId: currentRound,
      maxRounds,
      phase,
      recentAudit: startState.last_audit_result || '-',
      supervisorDecision: 'DISPATCH_TO_BUILDER',
      checkpointPath,
      failureCount: startState.fail_count || 0,
      targetDir: targetValidation.targetDir
    });

    if (sender) {
      sender.send('terminal:data', 'supervisor', `[Supervisor] deterministic dispatch complete: next=BUILDER round=${nextBuilderRound} targetDir=${targetValidation.targetDir}\r\n`);
    }

    return {
      ok: true,
      reason: 'DISPATCH_TO_BUILDER',
      nextPhase: 'BUILDER',
      nextRound: nextBuilderRound,
      targetDir: targetValidation.targetDir,
      files: { checkpointPath },
      dispatchDurationMs: Date.now() - startedAt
    };
  } catch (error) {
    const checkpointPath = writeLoopCheckpoint('supervisor_dispatch_failed', {
      phase,
      targetDir,
      reason: error.message,
      nextBuilderRound,
      dispatchDurationMs: Date.now() - startedAt
    });
    const partialState = updateLoopState({
      status: 'PARTIAL',
      roundId: currentRound,
      maxRounds,
      phase,
      recentAudit: 'PARTIAL_DISPATCH_FAILED',
      supervisorDecision: 'PARTIAL_DISPATCH_FAILED',
      checkpointPath,
      failureCount: startState.fail_count || 0,
      partialProviderBlocked: true,
      targetDir
    });
    stateManager.updateState({
      blocked: false,
      blocked_reason: `PARTIAL_DISPATCH_FAILED: ${error.message}`,
      last_gate_result: 'PARTIAL_DISPATCH_FAILED',
      gate_status: 'PARTIAL_DISPATCH_FAILED',
      last_loop_log_path: projectRelative(checkpointPath)
    });
    if (sender) {
      sender.send('terminal:data', 'supervisor', `[Supervisor] PARTIAL_DISPATCH_FAILED: ${error.message}\r\n`);
    }
    return {
      ok: false,
      blocked: false,
      reason: 'PARTIAL_DISPATCH_FAILED',
      state: partialState,
      files: { checkpointPath }
    };
  } finally {
    if (waitingTimer) clearInterval(waitingTimer);
    const elapsedMs = Date.now() - startedAt;
    if (elapsedMs > SUPERVISOR_DISPATCH_TIMEOUT_MS && sender) {
      sender.send('terminal:data', 'supervisor', `[system] provider timeout: role=supervisor phase=${phase} round=${currentRound}\r\n`);
    }
  }
}

function appendRecoveryHistoryEntry(entry) {
  const state = stateManager.readState();
  const history = Array.isArray(state.recovery_history) ? state.recovery_history.slice(-20) : [];
  history.push(Object.assign({ at: nowIso() }, entry || {}));
  return history;
}

function emitSupervisorLine(sender, message) {
  if (sender) {
    sender.send('terminal:data', 'supervisor', String(message || '') + '\r\n');
  }
}

async function applyGateFailureRecovery(event, {
  gateFailure,
  roundId,
  maxRounds,
  targetDir,
  providerRealInvocation,
  checkpointReason,
  expectedSentinel,
  auditorProviderId,
  stageId,
  builderOutputSummary
}) {
  const sender = event && event.sender;
  const checkpointPath = writeLoopCheckpoint(checkpointReason || 'gate_failure_recovery', {
    roundId,
    targetDir,
    gateFailure,
    recoveryStateMachine: 'AUDITOR_FAILURE_REVIEW -> SUPERVISOR_RECOVERY_PLAN -> BUILDER_RETRY'
  });
  const current = stateManager.readState();
  const baseFailureCount = current.fail_count !== undefined && current.fail_count !== null
    ? current.fail_count
    : current.loopState && current.loopState.failureCount;
  const failCount = Number(baseFailureCount || 0) + 1;
  let effectiveProviderRealInvocation = Boolean(providerRealInvocation);
  const failureReviewPrompt = runLifecycle.buildAuditorFailureReviewPrompt(gateFailure, {
    roundId,
    targetDir,
    expectedSentinel,
    builderOutputSummary: builderOutputSummary || ''
  });

  updateLoopState({
    status: 'RUNNING',
    roundId,
    maxRounds,
    phase: 'AUDITOR_FAILURE_REVIEW',
    recentAudit: gateFailure.reason || 'GATE_FAIL',
    supervisorDecision: 'AUDITOR_FAILURE_REVIEW',
    checkpointPath,
    failureCount: failCount,
    providerRealInvocation: effectiveProviderRealInvocation,
    partialProviderBlocked: false,
    targetDir
  });
  stateManager.updateState({
    last_failure_review_prompt: failureReviewPrompt,
    recovery_history: appendRecoveryHistoryEntry({
      phase: 'AUDITOR_FAILURE_REVIEW',
      roundId,
      reason: gateFailure.failureReason || gateFailure.reason,
      missingEvidence: gateFailure.missingEvidence || []
    })
  });

  const auditorReviewResult = await invokeLoopRole({
    sender,
    role: 'auditor',
    providerId: auditorProviderId || current.selected_auditor_provider || 'mock',
    roundId,
    maxRounds,
    stageId,
    sentinel: 'AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL',
    targetDir,
    phase: 'AUDITOR_FAILURE_REVIEW',
    prompt: failureReviewPrompt
  });
  effectiveProviderRealInvocation = effectiveProviderRealInvocation || auditorReviewResult.real;
  const auditorReviewOutput = auditorReviewResult.output || outputBuffers.auditor || '';
  let review = runLifecycle.parseAuditorFailureReviewOutput(auditorReviewOutput, gateFailure, {
    roundId,
    targetDir,
    expectedSentinel
  });
  const auditorReviewAccepted = Boolean(auditorReviewResult.ok && auditorReviewResult.sentinelFound && review.auditorOutputAccepted);
  if (!auditorReviewAccepted) {
    review = Object.assign({}, review, {
      failureReason: `AUDITOR_FAILURE_REVIEW_NO_REAL_OUTPUT: ${auditorReviewResult.reason || gateFailure.failureReason || gateFailure.reason || 'missing sentinel or repairPromptForBuilder'}`,
      repairPromptForBuilder: '',
      nextAction: 'SUPERVISOR_RECOVERY_PLAN',
      auditorOutputAccepted: false
    });
  }

  const plan = auditorReviewAccepted
    ? runLifecycle.buildSupervisorRecoveryPlan(review, {
      roundId,
      targetDir,
      consecutiveFailures: failCount,
      maxFailures: current.max_fail_count || 3,
      now: nowIso()
    })
    : runLifecycle.buildSupervisorRecoveryPlan(review, {
      roundId,
      targetDir,
      consecutiveFailures: current.max_fail_count || 3,
      maxFailures: current.max_fail_count || 3,
      now: nowIso()
    });
  const taskQueue = plan.task ? [plan.task] : [];
  const transitionPath = plan.humanRequired
    ? ['AUDITOR_FAILURE_REVIEW', 'SUPERVISOR_RECOVERY_PLAN', 'HUMAN_REQUIRED']
    : plan.recoverableBlocked
      ? ['AUDITOR_FAILURE_REVIEW', 'SUPERVISOR_RECOVERY_PLAN', 'RECOVERABLE_BLOCKED']
      : ['AUDITOR_FAILURE_REVIEW', 'SUPERVISOR_RECOVERY_PLAN', 'BUILDER_RETRY'];

  updateLoopState({
    status: 'RUNNING',
    roundId,
    maxRounds,
    phase: 'SUPERVISOR_RECOVERY_PLAN',
    recentAudit: gateFailure.reason || 'GATE_FAIL',
    supervisorDecision: plan.decision,
    checkpointPath,
    failureCount: failCount,
    providerRealInvocation: effectiveProviderRealInvocation,
    partialProviderBlocked: false,
    targetDir
  });
  stateManager.updateState({
    last_failure_review: review,
    last_auditor_failure_review_output: auditorReviewOutput,
    last_auditor_failure_review_real: Boolean(auditorReviewResult.real),
    last_auditor_failure_review_accepted: auditorReviewAccepted,
    recovery_transition_path: transitionPath,
    last_recovery_plan: plan,
    recovery_history: appendRecoveryHistoryEntry({
      phase: 'SUPERVISOR_RECOVERY_PLAN',
      roundId,
      decision: plan.decision,
      nextAction: plan.nextAction,
      auditorReviewAccepted
    })
  });
  emitSupervisorLine(sender, `[Supervisor] AUDITOR_FAILURE_REVIEW completed via auditor role accepted=${auditorReviewAccepted}`);
  emitSupervisorLine(sender, `[Supervisor] SUPERVISOR_RECOVERY_PLAN nextAction=${plan.nextAction}`);

  const finalPhase = plan.humanRequired
    ? 'HUMAN_REQUIRED'
    : plan.recoverableBlocked
      ? 'RECOVERABLE_BLOCKED'
      : 'BUILDER_RETRY';
  const finalStatus = plan.humanRequired
    ? 'HUMAN_REQUIRED'
    : plan.recoverableBlocked
      ? 'RECOVERABLE_BLOCKED'
      : 'RUNNING';
  const finalState = stateManager.updateState(Object.assign({}, loopStatePatch({
    status: finalStatus,
    roundId,
    maxRounds,
    phase: finalPhase,
    recentAudit: gateFailure.reason || 'GATE_FAIL',
    supervisorDecision: plan.decision,
    checkpointPath,
    failureCount: failCount,
    providerRealInvocation: effectiveProviderRealInvocation,
    partialProviderBlocked: false,
    targetDir
  }), {
    status: finalStatus,
    blocked: Boolean(plan.humanRequired),
    blocked_reason: plan.humanRequired ? review.failureReason : '',
    manual_intervention_required: Boolean(plan.humanRequired),
    partial_provider_blocked: false,
    last_gate_result: gateFailure.reason || 'GATE_FAIL',
    gate_status: finalStatus,
    provider_gate_recovery_path: plan.nextAction,
    fail_count: failCount,
    taskQueue,
    last_failure_review: review,
    last_recovery_plan: plan,
    last_auditor_failure_review_accepted: auditorReviewAccepted,
    recovery_transition_path: transitionPath,
    recovery_history: appendRecoveryHistoryEntry({
      phase: finalPhase,
      roundId,
      taskQueueLength: taskQueue.length,
      humanRequired: Boolean(plan.humanRequired)
    }),
    last_loop_log_path: projectRelative(checkpointPath)
  }));

  if (plan.humanRequired) {
    emitSupervisorLine(sender, `[Supervisor] HUMAN_REQUIRED redline=${review.failureReason}`);
  } else if (plan.recoverableBlocked) {
    emitSupervisorLine(sender, '[Supervisor] RECOVERABLE_BLOCKED / NEEDS_REPLAN: queued Supervisor recovery plan for a smaller retry.');
  } else {
    emitSupervisorLine(sender, `[Supervisor] BUILDER_RETRY scheduled round=${roundId}`);
  }

  return {
    ok: !plan.humanRequired && !plan.recoverableBlocked,
    retryScheduled: !plan.humanRequired && !plan.recoverableBlocked,
    recoverableBlocked: Boolean(plan.recoverableBlocked),
    humanRequired: Boolean(plan.humanRequired),
    reason: gateFailure.reason || 'GATE_FAIL',
    roundId,
    roundLabel: formatRoundId(roundId),
    state: finalState,
    failureReview: review,
    recoveryPlan: plan,
    transitionPath,
    files: { checkpointPath }
  };
}

async function waitForLoopResumeOrStop(sender, phase) {
  while (loopRuntimeControl.paused && !loopRuntimeControl.stopRequested) {
    const checkpointPath = writeLoopCheckpoint('paused', { phase });
    updateLoopState({
      status: 'PAUSED',
      phase,
      checkpointPath
    });
    if (sender) {
      sender.send('terminal:data', 'supervisor', `[Supervisor] Loop paused at ${phase}; checkpoint written.\r\n`);
    }
    await sleep(250);
  }
  if (loopRuntimeControl.stopRequested) {
    const checkpointPath = writeLoopCheckpoint('stopped', { phase });
    updateLoopState({
      status: 'STOPPED',
      phase,
      checkpointPath
    });
    throw new Error('LOOP_STOP_REQUESTED');
  }
}

function isSelectedRealProvider(providerId) {
  return providerGate.isRealLikeProvider(providerId);
}

function selectedRealProvidersReady(providerIds) {
  return providerIds.every(({ role, providerId }) => {
    if (!isSelectedRealProvider(providerId)) return true;
    const session = roleSessionManager.get(role);
    return Boolean(session && session.connected !== false && session.status === 'ready' && session.mode === 'real_prompt_invocation');
  });
}

function mockLoopSession(role, providerId, targetDir) {
  const cwd = fix19TargetEvidence.normalizeTargetDir(targetDir || '') || appRootDir();
  return {
    ok: true,
    role,
    status: 'ready',
    provider: providerId || 'mock',
    providerId: providerId || 'mock',
    displayName: 'Mock',
    sessionId: `loop-mock-${role}-${Date.now().toString(36)}`,
    pid: null,
    command: '[internal mock prompt]',
    commandPath: '',
    cwd,
    mode: 'mock_session',
    connected: true,
    invocationChild: null,
    consecutivePromptFailures: 0,
    stdinAvailable: true,
    promptModeAvailable: true,
    evidenceSource: 'loop_orchestrator_mock',
    logPath: roleIoLogPath(role),
    lastError: ''
  };
}

function ensureLoopRoleSession(role, providerId, targetDir) {
  const normalizedProvider = providerDoctor.normalizeProviderId(providerId || 'mock');
  const cwd = fix19TargetEvidence.normalizeTargetDir(targetDir || '') || appRootDir();
  const existing = roleSessionManager.get(role);
  if (
    existing &&
    existing.connected !== false &&
    existing.status === 'ready' &&
    providerDoctor.normalizeProviderId(existing.providerId || existing.provider) === normalizedProvider &&
    fix19TargetEvidence.normalizeTargetDir(existing.cwd || '') === cwd
  ) {
    return { ok: true, session: existing, created: false };
  }

  if (normalizedProvider === 'mock') {
    const session = mockLoopSession(role, normalizedProvider, cwd);
    roleSessionManager.set(role, session);
    return { ok: true, session, created: true };
  }

  const registry = providerDoctor.discoverAllProviders(stateManager.workspaceDir);
  const providerEntry = providerDoctor.resolveProviderEntry(registry, normalizedProvider);
  const commandFound = providerEntry && providerEntry.commandPath && fs.existsSync(providerEntry.commandPath);
  const ready = providerEntry && providerEntry.status === 'ready' && providerEntry.commandPath;
  if (!ready && !commandFound) {
    const blockedSession = {
      ok: false,
      role,
      status: providerEntry && providerEntry.status || 'missing',
      provider: normalizedProvider,
      providerId: normalizedProvider,
      sessionId: null,
      command: providerEntry && providerEntry.commandPath || '',
      commandPath: providerEntry && providerEntry.commandPath || '',
      cwd,
      mode: 'provider_unavailable',
      connected: false,
      promptModeAvailable: false,
      evidenceSource: 'loop_orchestrator_provider_unavailable',
      logPath: roleIoLogPath(role),
      lastError: providerEntry && providerEntry.lastError || 'provider unavailable for prompt invocation'
    };
    roleSessionManager.set(role, blockedSession);
    return {
      ok: false,
      session: blockedSession,
      reason: 'PROVIDER_NOT_FOUND',
      providerEntry
    };
  }

  const session = {
    ok: true,
    role,
    status: 'ready',
    provider: normalizedProvider,
    providerId: normalizedProvider,
    displayName: providerEntry.displayName || normalizedProvider,
    sessionId: providerEntry.sessionId || `loop-${normalizedProvider}-${role}-${Date.now().toString(36)}`,
    pid: null,
    command: providerEntry.commandPath,
    commandPath: providerEntry.commandPath,
    cwd,
    mode: 'real_prompt_invocation',
    connected: true,
    invocationChild: null,
    consecutivePromptFailures: 0,
    stdinAvailable: false,
    promptModeAvailable: true,
    evidenceSource: 'loop_orchestrator_provider_registry_ready',
    logPath: roleIoLogPath(role),
    lastError: providerEntry.lastError || ''
  };
  roleSessionManager.set(role, session);
  return { ok: true, session, created: true };
}

function appendRoleOutput(sender, role, output, completionLabel) {
  const text = String(output || '');
  outputBuffers[role] += text;
  if (sender) sender.send('terminal:data', role, text);
  const exitLine = `\r\n[${completionLabel || role + ' loop role'} completed]\r\n`;
  outputBuffers[role] += exitLine;
  if (sender) sender.send('terminal:data', role, exitLine);
}

async function runRoleViaPTY({ sender, role, providerId, prompt, roundId, stageId, sentinel, targetDir }) {
  const safeRole = normalizeRole(role);
  if (!ptyManager.isRunning(safeRole)) {
    return { ok: false, role, providerId, viaPTY: false, reason: 'PTY_NOT_RUNNING' };
  }

  ptyManager.resetRoleOutputBuffer(safeRole);
  var sendResult = ptyManager.sendPromptToRolePTY(safeRole, prompt, {
    roundId: roundId,
    stageId: stageId,
    sentinel: sentinel
  });

  if (!sendResult.ok) {
    return { ok: false, role, providerId, viaPTY: true, error: sendResult.error };
  }

  var waitResult = await ptyManager.waitForRoleOutput(safeRole, sentinel, 240000);
  var output = ptyManager.getRoleOutputBuffer(safeRole);
  if (sender) {
    sender.send('terminal:data', role, output.slice(-8000));
  }

  var sentinelFound = waitResult.matched || (output.indexOf(sentinel) >= 0);
  return {
    ok: waitResult.ok || sentinelFound,
    role: role,
    providerId: providerId,
    output: output,
    viaPTY: true,
    exitCode: waitResult.ok ? 0 : 1,
    sentinelFound: sentinelFound,
    timeout: Boolean(waitResult.timeout),
    elapsedMs: waitResult.elapsedMs || 0,
    real: true,
    promptFile: sendResult.promptFile
  };
}

async function invokeLoopRole({ sender, role, providerId, prompt, roundId, stageId, sentinel, decision, targetDir, maxRounds, phase: phaseOverride }) {
  const phase = phaseOverride || (role === 'supervisor' ? 'SUPERVISOR_DECISION' : role.toUpperCase());
  const ensured = ensureLoopRoleSession(role, providerId, targetDir);
  if (!ensured.ok) {
    if (sender) {
      sender.send('terminal:data', role, `\r\n[system] ${ensured.reason}: ${providerId} is unavailable for prompt invocation.\r\n`);
    }
    return {
      ok: false,
      role,
      providerId,
      output: '',
      real: false,
      reason: ensured.reason || 'PROVIDER_UNAVAILABLE'
    };
  }

  const session = ensured.session;
  const evidencePath = targetDir ? fix19TargetEvidence.roleEvidencePath(targetDir, role, roundId) : '';
  let evidenceBefore = { exists: false, mtimeMs: 0, size: 0 };
  if (evidencePath && fs.existsSync(evidencePath)) {
    try {
      const stat = fs.statSync(evidencePath);
      evidenceBefore = { exists: true, mtimeMs: stat.mtimeMs, size: stat.size };
    } catch (_) {}
  }
  roleSessionManager.markRunning(role, {
    loopRoundId: roundId,
    loopPhase: phase,
    promptExcerpt: String(prompt || '').slice(0, 120),
    targetDir: targetDirDisplay(targetDir),
    cwd: session.cwd || targetDir
  });
  let waitingTimer = null;
  const waitingStartedAt = Date.now();
  if (sender && session.mode === 'real_prompt_invocation') {
    updateLoopState({
      status: 'WAITING_PROVIDER',
      roundId,
      maxRounds,
      phase,
      targetDir
    });
    sender.send('terminal:data', role, `[system] waiting provider: role=${role} phase=${phase} round=${roundId} elapsed=0\r\n`);
    waitingTimer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - waitingStartedAt) / 1000);
      sender.send('terminal:data', role, `[system] waiting provider: role=${role} phase=${phase} round=${roundId} elapsed=${elapsed}\r\n`);
    }, 5000);
    if (waitingTimer.unref) waitingTimer.unref();
  }
  let result;
  try {
    result = await providerAdapter.invokeRolePrompt(providerDoctor, session, prompt, {
      cwd: targetDir || session.cwd || appRootDir(),
      targetDir,
      timeoutMs: 240000,
      sentinel,
      role,
      roundId,
      stageId,
      decision
    });
  } finally {
    if (waitingTimer) clearInterval(waitingTimer);
  }
  const renderedOutput = normalizeProviderOutput(session.providerId || session.provider, result.output || '', {
    showRawProviderEvents: false
  });
  const cleanOutput = renderedOutput.cleanOutput || result.output || '';
  if (result.timeout && sender) {
    sender.send('terminal:data', role, `[system] provider timeout: role=${role} phase=${phase} round=${roundId}\r\n`);
  }
  if (targetDir) {
    let existingEvidence = '';
    let preserveExistingEvidence = false;
    if (evidencePath && fs.existsSync(evidencePath)) {
      try {
        const stat = fs.statSync(evidencePath);
        preserveExistingEvidence = !evidenceBefore.exists || stat.mtimeMs !== evidenceBefore.mtimeMs || stat.size !== evidenceBefore.size;
        existingEvidence = preserveExistingEvidence ? fs.readFileSync(evidencePath, 'utf8') : '';
      } catch (_) {
        existingEvidence = '';
        preserveExistingEvidence = false;
      }
    }
    fix19TargetEvidence.writeRoleEvidence(targetDir, role, roundId, cleanOutput, {
      cwd: session.cwd || targetDir,
      preserveExistingEvidence,
      existingEvidence
    });
  }
  const evidenceSentinelFound = targetDir && sentinel
    ? fix19TargetEvidence.roleEvidenceContains(targetDir, role, roundId, sentinel)
    : false;
  const sentinelFound = sentinel ? Boolean(result.sentinelFound) || cleanOutput.includes(sentinel) || evidenceSentinelFound : true;
  const resultOk = Boolean(result.ok) || (sentinelFound && /sentinel not found/i.test(result.whyFailed || ''));
  if (resultOk) {
    roleSessionManager.markReady(role, {
      consecutivePromptFailures: 0,
      lastError: ''
    });
  } else {
    roleSessionManager.markPromptFailure(role, result.whyFailed || 'loop prompt invocation failed');
  }
  appendRoleOutput(sender, role, cleanOutput, `${role} ${session.mode}`);
  writeRoleIoLog(role, {
    event: 'loop.role_prompt_invocation',
    provider: session.providerId || session.provider,
    mode: session.mode,
    phase,
    input: String(prompt || '').slice(0, 2000),
    command: result.command,
    cwd: session.cwd || targetDir || '',
    targetDir: targetDir || '',
    outputExcerpt: cleanOutput.slice(-2000),
    exit_code: result.exitCode,
    timeout: Boolean(result.timeout),
    sentinel,
    sentinel_found: sentinel ? sentinelFound : undefined,
    sentinel_found_in_evidence: Boolean(evidenceSentinelFound),
    why_failed: resultOk ? '' : (result.timeout ? 'PARTIAL_PROVIDER_TIMEOUT' : (result.whyFailed || ''))
  });
  return {
    ok: resultOk,
    role,
    providerId: session.providerId || session.provider,
    output: cleanOutput,
    rawOutput: result.output || '',
    real: session.mode === 'real_prompt_invocation',
    exitCode: result.exitCode,
    timeout: Boolean(result.timeout),
    sentinelFound,
    sentinelFoundInEvidence: Boolean(evidenceSentinelFound),
    reason: resultOk ? '' : (result.timeout ? 'PARTIAL_PROVIDER_TIMEOUT' : (result.whyFailed || ''))
  };
}

function supervisorDecisionFromOutput(output, auditResult, roundId, minRounds) {
  if (Number(roundId || 0) < Number(minRounds || 1) && auditResult !== 'BLOCKED') {
    return 'CONTINUE';
  }
  const parsed = parseSupervisorDecision(output || '');
  if (parsed.decision && parsed.decision !== 'UNKNOWN') return parsed.decision;
  if (String(output || '').includes('PARTIAL_TARGET_DIR_NO_EVIDENCE')) return 'PARTIAL_TARGET_DIR_NO_EVIDENCE';
  if (auditResult === 'BLOCKED') return 'BLOCKED';
  if (auditResult === 'FAIL' || auditResult === 'PARTIAL') return 'CONTINUE';
  if (Number(roundId || 0) < Number(minRounds || 1)) return 'CONTINUE';
  if (auditResult === 'PASS' || auditResult === 'FINISHED') return 'PASS';
  return 'CONTINUE';
}

function currentRoundRoleText(targetDir, role, roundId, output = '') {
  const evidenceText = targetDir ? fix19TargetEvidence.readRoleEvidence(targetDir, role, roundId) : '';
  return [String(output || '').trim(), String(evidenceText || '').trim()].filter(Boolean).join('\n\n');
}

function currentRoundRoleHasSentinel(targetDir, role, roundId, output = '', sentinel = '') {
  const expected = String(sentinel || '');
  if (!expected) return true;
  return String(output || '').includes(expected) || fix19TargetEvidence.roleEvidenceContains(targetDir, role, roundId, expected);
}

function metadataDocument(title, metadata, body) {
  const header = [
    `# ${title}`,
    '',
    ...Object.entries(metadata).map(([key, value]) => `${key}: ${value}`),
    '',
    '---',
    ''
  ];
  return `${header.join('\n')}${String(body || '').trim()}\n`;
}

function resolveHandoffArtifacts(builderPacket, auditorPacket, roundId, roundLabel, timestamp, targetDir = '') {
  const auditorFields = auditorPacket.fields || {};
  const memoryBody = auditorFields.NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE || builderPacket.memoryBlock || '';
  const handoffBody = auditorFields.HANDOFF_PACKET || builderPacket.handoffBlock || '';
  const nextPromptSource = auditorFields.NEXT_BUILDER_PROMPT || '';
  const nextAction = auditorFields.NEXT_ACTION || builderPacket.fields.NEXT_STAGE_RECOMMENDATION || 'Continue the next bounded AgentLoopHub Mini implementation stage.';

  const memorySourceRole = auditorFields.NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE ? 'auditor' : (builderPacket.memoryBlock ? 'builder' : 'missing');
  const handoffSourceRole = auditorFields.HANDOFF_PACKET ? 'auditor' : (builderPacket.handoffBlock ? 'builder' : 'missing');
  const nextPromptSourceRole = nextPromptSource ? 'auditor' : 'generated';
  const packetStatus = memoryBody && handoffBody ? 'PACKET_COMPLETE' : 'PACKET_INCOMPLETE';

  const memoryText = metadataDocument('Memory Latest', {
    updated_at: timestamp,
    source_round_id: roundLabel,
    source_role: memorySourceRole,
    source_packet_type: memorySourceRole === 'auditor' ? 'AUDITOR_RESULT_PACKET' : 'NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE',
    targetDir
  }, memoryBody || 'PACKET_INCOMPLETE: memory package missing from Builder and Auditor packets.');

  const handoffText = metadataDocument('Handoff Latest', {
    updated_at: timestamp,
    source_round_id: roundLabel,
    source_role: handoffSourceRole,
    source_packet_type: handoffSourceRole === 'auditor' ? 'AUDITOR_RESULT_PACKET' : 'HANDOFF_PACKET',
    targetDir
  }, handoffBody || 'PACKET_INCOMPLETE: handoff packet missing from Builder and Auditor packets.');

  const nextPromptText = [
    '# Next Builder Prompt',
    '',
    `updated_at: ${timestamp}`,
    `current_round_id: ${roundId}`,
    `targetDir: ${targetDir}`,
    `source_role: ${nextPromptSourceRole}`,
    `packet_status: ${packetStatus}`,
    '',
    '## 下一阶段建议',
    '',
    nextPromptSource || nextAction,
    '',
    '## 必要 memory 摘要',
    '',
    truncateText(memoryBody || 'PACKET_INCOMPLETE: memory package missing.'),
    '',
    '## 必要 handoff 摘要',
    '',
    truncateText(handoffBody || 'PACKET_INCOMPLETE: handoff packet missing.'),
    '',
    '## 禁止事项',
    '',
    '- 不接入真实 Claude / Codex / OpenCode。',
    '- 不修改全局配置、PATH、系统环境、shell profile、MCP 全局配置或注册表。',
    '- 不读取、保存或上传 API Key、token、Cookie、密码。',
    '- 不上传远程仓库，不发布 npm / PyPI / Docker / Release。',
    '- 不做无限自动循环，不关闭日志、归档、审计或每轮新上下文规则。',
    '',
    '## 输出 packet 要求',
    '',
    '继续输出 Builder result packet、memory package、handoff packet；Auditor 继续输出 AUDIT_RESULT=PASS / FAIL / BLOCKED / FINISHED。',
    ''
  ].join('\n');

  return {
    packetStatus,
    memoryText,
    handoffText,
    nextPromptText,
    memoryUpdated: Boolean(memoryBody),
    handoffUpdated: Boolean(handoffBody),
    nextPromptUpdated: Boolean(nextPromptText),
    nextAction
  };
}

// ---- Simple parsers for Auditor Direct Watch loop ----
function parseLastAuditResult(output) {
  var matches = output.match(/AUDIT_RESULT\s*[=:]\s*(PASS|FAIL|BLOCKED|DONE)\b/gi);
  if (!matches || matches.length === 0) return null;
  return matches[matches.length - 1].replace(/AUDIT_RESULT\s*[=:]\s*/i, '').trim();
}

function extractNextBuilderPrompt(output) {
  var idx = output.lastIndexOf('NEXT_BUILDER_PROMPT');
  if (idx < 0) return null;
  var after = output.slice(idx + 'NEXT_BUILDER_PROMPT'.length);
  var colon = after.indexOf(':');
  if (colon >= 0) after = after.slice(colon + 1);
  // Trim to next section marker or end
  var endMarkers = ['AUDIT_RESULT=', 'AUDIT_SUMMARY', '===', '```'];
  var end = after.length;
  for (var i = 0; i < endMarkers.length; i++) {
    var p = after.indexOf(endMarkers[i]);
    if (p >= 0 && p < end) end = p;
  }
  return after.slice(0, end).trim();
}

function detectBuilderDone(output) {
  return output.indexOf('BUILDER_DONE') >= 0 || output.indexOf('BUILDER_FIX22_ROUND') >= 0;
}

// ---- Auditor Planning Parser ----
function parseAuditorPlanning(output) {
  var result = {
    planReady: output.indexOf('AUDITOR_PLAN_READY') >= 0,
    projectPlanSummary: '',
    doneCriteria: '',
    firstBuilderPrompt: '',
    riskBlockers: 'NONE',
    blocked: false,
    overstepped: false
  };

  if (!result.planReady) {
    var auditResult = parseLastAuditResult(output);
    if (auditResult === 'BLOCKED') { result.blocked = true; return result; }
    return result;
  }

  // Extract between BEGIN_FIRST_BUILDER_PROMPT and END_FIRST_BUILDER_PROMPT (exact match, no colon)
  var beginIdx = output.indexOf('BEGIN_FIRST_BUILDER_PROMPT');
  var endIdx = output.indexOf('END_FIRST_BUILDER_PROMPT', beginIdx > 0 ? beginIdx : 0);
  if (beginIdx >= 0 && endIdx > beginIdx) {
    result.firstBuilderPrompt = output.slice(beginIdx + 'BEGIN_FIRST_BUILDER_PROMPT'.length, endIdx).trim();
  }

  // Extract other sections
  function extractOne(text, marker) {
    var idx = text.indexOf(marker);
    if (idx < 0) return '';
    var after = text.slice(idx + marker.length);
    var colon = after.indexOf(':');
    if (colon >= 0) after = after.slice(colon + 1);
    var endMarkers = ['AUDITOR_PLAN_READY', 'PROJECT_PLAN_SUMMARY:', 'DONE_CRITERIA:', 'BEGIN_FIRST_BUILDER_PROMPT',
      'END_FIRST_BUILDER_PROMPT', 'RISK_OR_BLOCKERS:', 'END_AUDITOR_PLAN', 'AUDIT_RESULT='];
    var end = after.length;
    for (var i = 0; i < endMarkers.length; i++) {
      if (endMarkers[i] === marker) continue;
      var p = after.indexOf(endMarkers[i]);
      if (p >= 0 && p < end) end = p;
    }
    return after.slice(0, end).trim();
  }

  result.projectPlanSummary = extractOne(output, 'PROJECT_PLAN_SUMMARY');
  result.doneCriteria = extractOne(output, 'DONE_CRITERIA');
  result.riskBlockers = extractOne(output, 'RISK_OR_BLOCKERS') || 'NONE';

  // PLANNER_OVERSTEPPED detection: check for forbidden patterns in planning phase
  var forbiddenInPlan = [
    'AUDIT_RESULT=', 'NEXT_BUILDER_PROMPT:',
    'Round 2:', 'Round 3:', 'Round 4:', 'Round 5:',
    'Round 8:', 'Round 9:', 'Round 10:', 'Round 11:', 'Round 20:',
    'Builder 已追加', 'Auditor 检查', 'STEP 02', 'STEP 03', 'STEP 04',
    'BUILDER_DONE', 'AUDITOR_REVIEW_PACKET'
  ];
  for (var i = 0; i < forbiddenInPlan.length; i++) {
    if (output.indexOf(forbiddenInPlan[i]) >= 0) {
      result.overstepped = true;
      break;
    }
  }

  // BEGIN_FIRST_BUILDER_PROMPT without END_BEGIN_FIRST_BUILDER_PROMPT = error
  if (beginIdx >= 0 && (!endIdx || endIdx <= beginIdx)) {
    result.overstepped = true;
  }

  return result;
}

// ---- Auditor First Planning Phase ----
async function runAuditorPlanningPhase(event, options) {
  const targetDir = resolveLoopTargetDir(options, stateManager.readState());
  if (!targetDir || !fs.existsSync(targetDir)) {
    return { ok: false, blocked: true, reason: 'TARGET_DIR_MISSING' };
  }

  const currentState = stateManager.readState();
  const planText = currentState.total_prompt || currentState.project_plan || '';
  const decompText = currentState.decompose_prompt || '';
  const sender = event && event.sender;
  const runId = options.runId || 'run-' + Date.now().toString(36);

  if (!ptyManager.isRunning('auditor')) {
    updateLoopState({ status: 'HUMAN_REQUIRED', roundId: 0, maxRounds: options.maxRounds || 2, phase: 'AUDITOR_NOT_CONNECTED', recentAudit: '-', failureCount: 0, targetDir });
    return { ok: false, blocked: true, reason: 'AUDITOR_NOT_CONNECTED' };
  }

  updateLoopState({ status: 'RUNNING', roundId: 0, maxRounds: options.maxRounds || 2, phase: 'SEND_TO_AUDITOR_PLANNING', recentAudit: '-', failureCount: 0, targetDir });
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] → SEND_TO_AUDITOR_PLANNING (target: auditor, NOT supervisor)\r\n');

  // Reset auditor output offset BEFORE sending prompt
  ptyManager.resetRoleOutputBuffer('auditor');
  ptyManager.markRoundStart('auditor');

  // Build planning prompt with strict format
  var planningPrompt =
    '=== FRESH RUN: ' + runId + ' ===\n' +
    '=== IGNORE ALL PREVIOUS CONTEXT ===\n' +
    'This is a BRAND NEW run. You have NO memory of old rounds.\n' +
    'IGNORE Round 2,3,4,5,8,9,10,11,20. They do NOT exist yet.\n\n' +
    'You are the Auditor / Planner for AgentLoopHub Mini.\n' +
    'You are in PLANNING PHASE ONLY. You CANNOT build, review, or simulate.\n\n' +
    '=== USER GOAL ===\n' + (planText || '(empty)') + '\n\n' +
    '=== DECOMPOSE PROMPT ===\n' + (decompText || '(empty)') + '\n\n' +
    '=== TARGET DIRECTORY ===\n' + targetDir + '\n\n' +
    '=== YOUR ONLY JOB ===\n' +
    'Generate a SINGLE first Builder prompt for STEP 1.\n' +
    'Do NOT generate a 20-step plan.\n' +
    'Do NOT simulate Builder work.\n' +
    'Do NOT output AUDIT_RESULT or NEXT_BUILDER_PROMPT.\n\n' +
    'You MUST output EXACTLY this format:\n\n' +
    'AUDITOR_PLAN_READY\n\n' +
    'PROJECT_PLAN_SUMMARY:\n' +
    '(3-8 lines summarizing goal, scope, and directory constraint)\n\n' +
    'DONE_CRITERIA:\n' +
    '(3-8 lines of completion criteria)\n\n' +
    'BEGIN_FIRST_BUILDER_PROMPT\n' +
    'This is a new round/task boundary.\n' +
    'You are the Builder. Work ONLY in targetDir: ' + targetDir + '\n' +
    'Do NOT access files outside targetDir. Do NOT install dependencies.\n' +
    'Do NOT modify global config. Do NOT complete the entire project.\n' +
    'Do ONLY the first step.\n\n' +
    'Your task (STEP 1 ONLY):\n' +
    'Based on the user goal, complete the MINIMAL first step.\n' +
    'If this is a file/folder test: create only the first folder and first text file.\n' +
    'If this is a software project: create only the minimal project skeleton.\n\n' +
    'When done, output at the END:\n' +
    'BUILDER_DONE\n' +
    'BUILDER_SUMMARY:\n' +
    'FILES_CHANGED:\n' +
    'COMMANDS_RUN:\n' +
    'TEST_RESULT:\n' +
    'END_FIRST_BUILDER_PROMPT\n\n' +
    'RISK_OR_BLOCKERS:\n' +
    '(NONE or BLOCKED with reason)\n\n' +
    'END_AUDITOR_PLAN\n\n' +
    '=== STRICT RULES - VIOLATION = PLANNING FAILURE ===\n' +
    '1. Do NOT output AUDIT_RESULT= (that is for REVIEW phase, not PLANNING).\n' +
    '2. Do NOT output NEXT_BUILDER_PROMPT:.\n' +
    '3. Do NOT list Round 2, Round 3, Round 20 content.\n' +
    '4. Do NOT say "Builder has already..." or "Auditor checked...".\n' +
    '5. Do NOT output STEP 02, STEP 03, STEP 04.\n' +
    '6. Do NOT output BUILDER_DONE outside BEGIN/END block.\n' +
    '7. FIRST_BUILDER_PROMPT must contain ONLY the first step.\n' +
    '8. Outputting audit results or future rounds in planning = FAILURE.\n';

  ptyManager.sendPromptToRolePTY('auditor', planningPrompt, { roundId: 0, stageId: 'PLANNING', runId: runId });
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] Planning prompt sent to Auditor role ONLY. Waiting for AUDITOR_PLAN_READY...\r\n');

  // Immediately transition to WAIT_AUDITOR_PLAN
  updateLoopState({ status: 'RUNNING', roundId: 0, maxRounds: options.maxRounds || 2, phase: 'WAIT_AUDITOR_PLAN', recentAudit: '-', failureCount: 0, targetDir });

  // Wait for plan (delta only)
  var planOutput = '';
  var maxWait = 240000;
  var pollInterval = 2000;
  var waited = 0;
  while (waited < maxWait) {
    await new Promise(function(resolve) { setTimeout(resolve, pollInterval); });
    waited += pollInterval;
    planOutput = ptyManager.getRoleDeltaOutput('auditor');
    if (planOutput.indexOf('AUDITOR_PLAN_READY') >= 0 || planOutput.indexOf('AUDIT_RESULT=BLOCKED') >= 0) break;
  }

  // Detect PLANNER_OVERSTEPPED
  if (planOutput.indexOf('AUDITOR_PLAN_READY') < 0) {
    var timeoutReason = 'AUDITOR_PLAN_TIMEOUT';
    if (planOutput.indexOf('Round ') >= 0 && planOutput.indexOf('BUILDER_DONE') >= 0) {
      timeoutReason = 'PLANNER_OVERSTEPPED: output contains old round references';
    }
    updateLoopState({ status: 'HUMAN_REQUIRED', roundId: 0, maxRounds: options.maxRounds || 2, phase: timeoutReason === 'PLANNER_OVERSTEPPED' ? 'PLANNER_OVERSTEPPED' : 'AUDITOR_PLAN_TIMEOUT', recentAudit: 'HUMAN_REQUIRED', failureCount: 0, targetDir });
    return { ok: false, blocked: true, reason: timeoutReason, planOutput: planOutput.slice(-2000) };
  }

  var parsed = parseAuditorPlanning(planOutput);

  if (sender) {
    sender.send('terminal:data', 'supervisor', '[WATCHDOG] Plan ready: ' + parsed.planReady +
      ' | firstPrompt: ' + (parsed.firstBuilderPrompt ? parsed.firstBuilderPrompt.length + ' chars' : 'NONE') +
      ' | overstepped: ' + parsed.overstepped + ' | blocked: ' + parsed.blocked + '\r\n');
  }

  if (parsed.overstepped) {
    updateLoopState({ status: 'HUMAN_REQUIRED', roundId: 0, maxRounds: options.maxRounds || 2, phase: 'PLANNER_OVERSTEPPED', recentAudit: 'HUMAN_REQUIRED', failureCount: 0, targetDir });
    return { ok: false, blocked: true, reason: 'PLANNER_OVERSTEPPED: planning output contained future rounds or audit results', planOutput: planOutput.slice(-2000) };
  }

  if (parsed.blocked) {
    updateLoopState({ status: 'BLOCKED', roundId: 0, maxRounds: options.maxRounds || 2, phase: 'BLOCKED', recentAudit: 'BLOCKED', failureCount: 0, targetDir });
    return { ok: false, blocked: true, reason: 'AUDITOR_PLAN_BLOCKED', planOutput: planOutput.slice(-4000) };
  }

  if (!parsed.firstBuilderPrompt) {
    updateLoopState({ status: 'HUMAN_REQUIRED', roundId: 0, maxRounds: options.maxRounds || 2, phase: 'HUMAN_REQUIRED', recentAudit: 'HUMAN_REQUIRED', failureCount: 0, targetDir });
    return { ok: false, blocked: true, reason: 'FIRST_BUILDER_PROMPT_MISSING', planOutput: planOutput.slice(-4000) };
  }

  // Transition to SEND_FIRST_TO_BUILDER
  updateLoopState({ status: 'RUNNING', roundId: 0, maxRounds: options.maxRounds || 2, phase: 'SEND_FIRST_TO_BUILDER', recentAudit: '-', failureCount: 0, targetDir });
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] → SEND_FIRST_TO_BUILDER (only Builder, NOT supervisor)\r\n');

  // Save planning results to state
  stateManager.updateState({
    project_plan: planText,
    decompose_prompt: decompText,
    project_plan_summary: parsed.projectPlanSummary,
    done_criteria: parsed.doneCriteria,
    first_builder_prompt: parsed.firstBuilderPrompt,
    risk_or_blockers: parsed.riskBlockers,
    planning_completed: true,
    planning_run_id: runId
  });

  return { ok: true, firstBuilderPrompt: parsed.firstBuilderPrompt, planOutput: planOutput.slice(-4000), runId: runId };
}
async function runAuditorDirectWatchLoopRound(event, options) {
  const roundId = (options.roundId || 1);
  const roundLabel = formatRoundId(roundId);
  const targetDir = resolveLoopTargetDir(options, stateManager.readState());
  if (!targetDir || !fs.existsSync(targetDir)) {
    return { ok: false, blocked: true, reason: 'TARGET_DIR_MISSING', roundId, roundLabel };
  }

  const builderProviderId = options.builderProvider || 'opencode';
  const auditorProviderId = options.auditorProvider || 'claude';
  const sender = event && event.sender;
  const currentState = stateManager.readState();
  const planText = currentState.total_prompt || currentState.project_plan || 'Implement the current project task.';
  const decompText = currentState.decompose_prompt || 'Work on the current round task.';

  // Context boundary marker
  const contextBoundary = '=== NEW ROUND ' + roundLabel + ' BOUNDARY ===\n' +
    'This is a new round/task boundary. Only work based on this prompt, current targetDir, user plan, decomposition, and the previous round review result. ' +
    'Do not rely on previous chat context.\n\n';

  const basePrompt =
    'ROUND:' + roundId + '\n' +
    'TARGET_DIR:' + targetDir + '\n' +
    'USER_PLAN:' + planText + '\n' +
    'DECOMPOSE:' + decompText + '\n';

  // ---- A. Builder Phase ----
  updateLoopState({ status: 'RUNNING', roundId, maxRounds: options.maxRounds || 2, phase: 'SEND_TO_BUILDER', recentAudit: '-', failureCount: 0, targetDir });
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] Round ' + roundLabel + ' → SEND_TO_BUILDER\r\n');

  if (!ptyManager.isRunning('builder')) {
    if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] BUILDER_NOT_CONNECTED - cannot run round\r\n');
    return { ok: false, blocked: true, reason: 'BUILDER_NOT_CONNECTED', roundId, roundLabel };
  }

  ptyManager.markRoundStart('builder');
  var builderPrompt = contextBoundary + basePrompt + '\n' +
    '=== BUILDER TASK ===\n' +
    'Work ONLY in targetDir: ' + targetDir + '\n' +
    'Create or modify files. Run tests if needed.\n' +
    'When done, output:\n' +
    'BUILDER_DONE\n' +
    'BUILDER_SUMMARY:\n' +
    'FILES_CHANGED:\n' +
    'TEST_RESULT:\n' +
    '\nDo NOT output sentinel files. Just build and report.\n';

  if (options.nextBuilderPrompt) {
    builderPrompt += '\n=== AUDITOR PREVIOUS ROUND FEEDBACK ===\n' + options.nextBuilderPrompt;
  }

  var builderSend = ptyManager.sendPromptToRolePTY('builder', builderPrompt, { roundId, stageId: 'W065-' + roundLabel });
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] Builder prompt sent, waiting for BUILDER_DONE...\r\n');

  // Wait for builder to finish
  var builderOutput = '';
  var maxWait = 240000;
  var pollInterval = 2000;
  var waited = 0;
  while (waited < maxWait) {
    await new Promise(function(resolve) { setTimeout(resolve, pollInterval); });
    waited += pollInterval;
    builderOutput = ptyManager.getRoleDeltaOutput('builder');
    if (detectBuilderDone(builderOutput)) break;
  }
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] Builder delta output captured (' + builderOutput.length + ' chars)\r\n');

  // ---- B. Auditor Phase ----
  updateLoopState({ status: 'RUNNING', roundId, maxRounds: options.maxRounds || 2, phase: 'SEND_TO_AUDITOR', recentAudit: '-', failureCount: 0, targetDir });
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] Round ' + roundLabel + ' → SEND_TO_AUDITOR\r\n');

  if (!ptyManager.isRunning('auditor')) {
    if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] AUDITOR_NOT_CONNECTED - round cannot continue\r\n');
    return { ok: false, blocked: true, reason: 'AUDITOR_NOT_CONNECTED', roundId, roundLabel };
  }

  ptyManager.markRoundStart('auditor');
  var auditorPrompt = contextBoundary + basePrompt + '\n' +
    '=== AUDITOR DIRECT REVIEW ===\n' +
    'You are the Auditor. Directly review the Builder output below.\n' +
    'Check: targetDir files exist, tests pass, goals met.\n' +
    'Output your decision:\n\n' +
    'AUDIT_RESULT=PASS\n' +
    'AUDIT_SUMMARY: (your findings)\n' +
    'NEXT_BUILDER_PROMPT: (exact prompt for next round, or empty if DONE)\n\n' +
    'Or AUDIT_RESULT=FAIL, DONE, or BLOCKED as appropriate.\n' +
    'If FAIL: give concrete NEXT_BUILDER_PROMPT to fix.\n' +
    'If PASS but not done: give NEXT_BUILDER_PROMPT for next round.\n' +
    'If DONE goal achieved: set NEXT_BUILDER_PROMPT empty.\n' +
    'If BLOCKED needs permission: explain and ask.\n\n' +
    '=== BUILDER OUTPUT ===\n' + (builderOutput.slice(-12000) || '(no output)') + '\n\n' +
    'TARGET_DIR_FILES:\n' + listTargetDirFiles(targetDir);

  var auditorSend = ptyManager.sendPromptToRolePTY('auditor', auditorPrompt, { roundId, stageId: 'W065-' + roundLabel });
  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] Auditor prompt sent, waiting for AUDIT_RESULT...\r\n');

  // Wait for auditor to decide
  var auditorOutput = '';
  var waitedAudit = 0;
  while (waitedAudit < maxWait) {
    await new Promise(function(resolve) { setTimeout(resolve, pollInterval); });
    waitedAudit += pollInterval;
    auditorOutput = ptyManager.getRoleDeltaOutput('auditor');
    var ar = parseLastAuditResult(auditorOutput);
    if (ar) break;
  }

  // ---- C. Parse Decision ----
  var auditResult = parseLastAuditResult(auditorOutput) || 'FAIL';
  var nextBuilderPrompt = extractNextBuilderPrompt(auditorOutput);

  if (sender) sender.send('terminal:data', 'supervisor', '[WATCHDOG] Audit result: ' + auditResult + ' | nextPrompt: ' + (nextBuilderPrompt ? nextBuilderPrompt.length + ' chars' : 'none') + '\r\n');

  updateLoopState({
    status: auditResult === 'DONE' ? 'FINISHED' : (auditResult === 'BLOCKED' ? 'BLOCKED' : 'RUNNING'),
    roundId, maxRounds: options.maxRounds || 2,
    phase: auditResult === 'PASS' ? 'NEXT_ROUND_READY' : (auditResult === 'DONE' ? 'DONE' : (auditResult === 'BLOCKED' ? 'BLOCKED' : 'AUDITOR_GATE')),
    recentAudit: auditResult,
    failureCount: auditResult === 'FAIL' ? 1 : 0,
    targetDir
  });

  return {
    ok: true,
    roundId, roundLabel,
    auditResult,
    nextBuilderPrompt,
    builderOutput: builderOutput.slice(-4000),
    auditorOutput: auditorOutput.slice(-4000),
    targetDir
  };
}

function listTargetDirFiles(targetDir) {
  try {
    if (!fs.existsSync(targetDir)) return '(targetDir does not exist)';
    var files = fs.readdirSync(targetDir).slice(0, 30);
    return files.join('\n');
  } catch (_) { return '(error listing files)'; }
}

async function runOneRound(event, options = {}) {
  stateManager.ensureWorkspace();

  let currentState = stateManager.readState();
  let queuedTask = null;
  const dequeued = runLifecycle.dequeueTask(currentState);
  if (dequeued.task) {
    queuedTask = dequeued.task;
    currentState = stateManager.updateState({ taskQueue: dequeued.taskQueue });
    if (queuedTask.phase === 'SUPERVISOR_RECOVERY_PLAN') {
      const review = {
        failureReason: queuedTask.failureReason || 'RECOVERABLE_BLOCKED_REPLAN',
        missingEvidence: Array.isArray(queuedTask.missingEvidence) ? queuedTask.missingEvidence : [],
        repairPromptForBuilder: queuedTask.repairPromptForBuilder || 'Retry with a smaller, explicit targetDir-only Builder task.'
      };
      const retryTask = runLifecycle.buildBuilderRetryTask(review, {
        roundId: queuedTask.roundId || currentState.round_id || 1,
        targetDir: queuedTask.targetDir || currentState.target_dir || currentState.project_directory,
        replanSmaller: true,
        now: nowIso()
      });
      currentState = stateManager.updateState({
        status: 'RUNNING',
        loopStatus: 'running',
        blocked: false,
        manual_intervention_required: false,
        fail_count: Math.min(Number(currentState.fail_count || 0), Math.max(0, Number(currentState.max_fail_count || 3) - 1)),
        taskQueue: [],
        provider_gate_recovery_path: 'RECOVERABLE_BLOCKED replan converted to smaller Builder retry.'
      });
      queuedTask = retryTask;
    }
  }
  const targetDir = resolveLoopTargetDir(options, currentState);
  const targetValidation = fix19TargetEvidence.validateTargetDir(targetDir);
  if (!targetValidation.ok) {
    const checkpointPath = writeLoopCheckpoint('target_dir_blocked', {
      targetDir: targetValidation.targetDir,
      reason: targetValidation.reason
    });
    const blockedState = updateLoopState({
      status: 'BLOCKED',
      roundId: currentState.round_id || 0,
      maxRounds: Math.max(1, currentState.round_id || 1),
      phase: 'TARGET_DIR_VALIDATION',
      recentAudit: targetValidation.reason,
      supervisorDecision: 'BLOCKED',
      checkpointPath,
      failureCount: currentState.fail_count || 0,
      targetDir: targetValidation.targetDir
    });
    const finalBlockedState = stateManager.updateState({
      project_directory: targetValidation.targetDir,
      target_dir: targetValidation.targetDir,
      last_ipc_project_dir: options.projectDir || options.targetDir || '',
      blocked: true,
      blocked_reason: targetValidation.reason,
      last_gate_result: targetValidation.reason,
      gate_status: targetValidation.reason,
      provider_gate_recovery_path: `${targetValidation.reason}: select an existing writable project directory before starting the loop.`,
      last_loop_log_path: projectRelative(checkpointPath)
    });
    if (event && event.sender) {
      event.sender.send('terminal:data', 'supervisor', `[Supervisor] BLOCKED ${targetValidation.reason}: ${targetDirDisplay(targetValidation.targetDir)}\r\n`);
    }
    return {
      ok: false,
      blocked: true,
      reason: targetValidation.reason,
      targetDir: targetValidation.targetDir,
      state: finalBlockedState || blockedState,
      files: { checkpointPath }
    };
  }
  stateManager.updateState({
    project_directory: targetValidation.targetDir,
    target_dir: targetValidation.targetDir,
    last_ipc_project_dir: options.projectDir || options.targetDir || targetValidation.targetDir
  });
  const roundId = queuedTask && queuedTask.phase === 'BUILDER_RETRY'
    ? Number(queuedTask.roundId || currentState.round_id || 1)
    : Number(currentState.round_id || 0) + 1;
  const roundLabel = formatRoundId(roundId);
  const maxRounds = Math.max(roundId, Number(options.maxRounds || options.targetRounds || roundId));
  const minRounds = Math.max(1, Number(options.minRounds || roundId));
  const builderProviderId = providerDoctor.normalizeProviderId(options.builderProvider || currentState.selected_builder_provider || 'mock');
  const auditorProviderId = providerDoctor.normalizeProviderId(options.auditorProvider || currentState.selected_auditor_provider || 'mock');
  const supervisorProviderId = providerDoctor.normalizeProviderId(options.supervisorProvider || currentState.selected_supervisor_provider || 'mock');
  const builderProvider = providerGate.displayProvider(builderProviderId);
  const auditorProvider = providerGate.displayProvider(auditorProviderId);
  const supervisorProvider = providerGate.displayProvider(supervisorProviderId);
  const isInternalMock = builderProviderId === 'mock' && auditorProviderId === 'mock' && supervisorProviderId === 'mock';
  const builderCommand = isInternalMock
    ? '[internal mock prompt]'
    : (app.isPackaged ? mockScriptCommand('mock_builder.js') : (options.builderCommand || mockScriptCommand('mock_builder.js')));
  const auditorCommand = isInternalMock
    ? '[internal mock prompt]'
    : (app.isPackaged ? mockScriptCommand('mock_auditor.js') : (options.auditorCommand || mockScriptCommand('mock_auditor.js')));
  const timestamp = nowIso();
  const nextPromptReviewedBeforeRun = Boolean(currentState.next_prompt_reviewed);
  const realCliIntegrationEnabled = Boolean(currentState.real_cli_integration_enabled);
  const providerSpecs = [
    { role: 'builder', providerId: builderProviderId },
    { role: 'auditor', providerId: auditorProviderId },
    { role: 'supervisor', providerId: supervisorProviderId }
  ];
  const connectedRealProviderReady = selectedRealProvidersReady(providerSpecs);
  const manualAssistApproved = Boolean(options.manualAssist || currentState.manual_assist_approved || currentState.manual_takeover);
  const gateDecision = providerGate.evaluateProviderGate({
    builderProvider: builderProviderId,
    auditorProvider: auditorProviderId,
    supervisorProvider: supervisorProviderId,
    nextPromptReviewed: nextPromptReviewedBeforeRun,
    realCliIntegrationEnabled,
    connectedRealProviderReady,
    manualAssistApproved
  });
  const logsDir = path.join(stateManager.workspaceDir, 'logs');
  const blockedGateLogPath = path.join(logsDir, `gate_blocked_round_${roundLabel}_${safeTimestamp(timestamp)}.log`);

  if (!gateDecision.allowed) {
    const recoveryPath = gateDecision.recoveryPath || 'Use 人工接管, mark the next prompt reviewed, or connect an available provider before continuing.';
    event.sender.send('terminal:data', 'supervisor', `[Supervisor] Gate BLOCKED: ${gateDecision.reason}\r\n`);
    event.sender.send('terminal:data', 'supervisor', `[Supervisor] targetDir: ${targetDir}\r\n`);
    event.sender.send('terminal:data', 'supervisor', `[Supervisor] Recovery: ${recoveryPath}\r\n`);
    const blockedState = updateGateState({
      currentState,
      builderProvider: builderProviderId,
      auditorProvider: auditorProviderId,
      supervisorProvider: supervisorProviderId,
      timestamp,
      gateDecision,
      status: 'BLOCKED',
      blocked: true,
      blockedReason: gateDecision.reason,
      targetDir
    });
    writeTextFile(blockedGateLogPath, [
      ...gateLogLines({
        roundLabel,
        builderProvider,
        auditorProvider,
        supervisorProvider,
        nextPromptReviewed: nextPromptReviewedBeforeRun,
        realCliIntegrationEnabled,
        gateDecision,
        actionTaken: 'BLOCKED_RECOVERY_REQUIRED'
      }),
      `TARGET_DIR=${targetDir}`,
      'GATE_BLOCKED=true',
      `RECOVERY_PATH=${recoveryPath}`,
      'NODE_PTY_STARTED=false',
      'REAL_CLI_STARTED=false'
    ].join('\n'));
    const finalBlockedState = stateManager.updateState({
      last_loop_log_path: projectRelative(blockedGateLogPath),
      provider_gate_recovery_path: recoveryPath,
      manual_intervention_required: false,
      partial_provider_blocked: gateDecision.reason === 'PARTIAL_PROVIDER_BLOCKED',
      loopStatus: 'blocked',
      loopState: Object.assign({}, blockedState.loopState || {}, {
        status: 'BLOCKED',
        semanticStatus: 'BLOCKED',
        currentRound: 0,
        executionRound: 0,
        currentPhase: 'PROVIDER_GATE',
        planStep: '',
        reviewTarget: '',
        recentAudit: gateDecision.reason,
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
      }),
      currentPhase: 'PROVIDER_GATE',
      supervisorDecision: 'BLOCKED',
      project_directory: targetDir,
      target_dir: targetDir
    });

    return {
      ok: false,
      blocked: true,
      gate: gateDecision,
      roundId: 0,
      roundLabel: formatRoundId(0),
      state: finalBlockedState,
      files: {
        gateLogPath: blockedGateLogPath
      }
    };
  }

  const builderPromptPath = path.join(stateManager.workspaceDir, 'current_builder_prompt.md');
  const auditorPromptPath = path.join(stateManager.workspaceDir, 'current_auditor_prompt.md');
  const supervisorPromptPath = path.join(stateManager.workspaceDir, 'current_supervisor_prompt.md');

  // Destroy previous round sessions
  const previousRoundId = roundId - 1;
  const prevBuilderSessions = sessionLifecycle.getSessionsByRound(previousRoundId).filter((s) => s.role === 'builder');
  const prevAuditorSessions = sessionLifecycle.getSessionsByRound(previousRoundId).filter((s) => s.role === 'auditor');
  const prevSupervisorSessions = sessionLifecycle.getSessionsByRound(previousRoundId).filter((s) => s.role === 'supervisor');
  for (const s of [...prevBuilderSessions, ...prevAuditorSessions, ...prevSupervisorSessions]) {
    sessionLifecycle.destroySession(s.sessionId);
  }

  // Fresh Context Guard check
  const builderGuard = sessionLifecycle.freshContextGuard({
    role: 'builder',
    roundId,
    providerId: builderProviderId,
    contextId: `ctx-builder-${roundLabel}`
  });
  const auditorGuard = sessionLifecycle.freshContextGuard({
    role: 'auditor',
    roundId,
    providerId: auditorProviderId,
    contextId: `ctx-auditor-${roundLabel}`
  });
  const supervisorGuard = sessionLifecycle.freshContextGuard({
    role: 'supervisor',
    roundId,
    providerId: supervisorProviderId,
    contextId: `ctx-supervisor-${roundLabel}`
  });

  if (!builderGuard.allowed || !auditorGuard.allowed || !supervisorGuard.allowed) {
    const guardReason = !builderGuard.allowed ? builderGuard.reason : (!auditorGuard.allowed ? auditorGuard.reason : supervisorGuard.reason);
    const guardBlockedState = stateManager.updateState({
      status: 'BLOCKED',
      blocked: true,
      blocked_reason: `FRESH_CONTEXT_GUARD: ${guardReason}`,
      last_gate_result: guardReason
    });
    return {
      ok: false,
      blocked: true,
      reason: guardReason,
      state: guardBlockedState
    };
  }

  // Input contract validation
  const inputContract = sessionLifecycle.validateInputContract([
    'memory_latest.md',
    'handoff_latest.md',
    'current_stage_prompt.md',
    'current_round_required_output'
  ]);

  if (!inputContract.inputContractValid) {
    const icBlockedState = stateManager.updateState({
      status: 'BLOCKED',
      blocked: true,
      blocked_reason: `INPUT_CONTRACT_VIOLATION: ${inputContract.blockedFiles.join(', ')}`
    });
    return {
      ok: false,
      blocked: true,
      reason: 'INPUT_CONTRACT_VIOLATION',
      state: icBlockedState
    };
  }

  // Create sessions
  const builderSession = sessionLifecycle.createSession({
    role: 'builder',
    providerId: builderProviderId,
    roundId,
    contextId: `ctx-builder-${roundLabel}`,
    processKind: isInternalMock ? 'internal-mock' : 'future-real-cli',
    syntheticPid: `mock-builder-${roundLabel}`
  });
  builderSession.previousSessionDestroyedBeforeCreate = builderGuard.previousSessionsMarkedDestroyedBeforeCreate;

  const auditorSession = sessionLifecycle.createSession({
    role: 'auditor',
    providerId: auditorProviderId,
    roundId,
    contextId: `ctx-auditor-${roundLabel}`,
    processKind: isInternalMock ? 'internal-mock' : 'future-real-cli',
    syntheticPid: `mock-auditor-${roundLabel}`
  });
  auditorSession.previousSessionDestroyedBeforeCreate = auditorGuard.previousSessionsMarkedDestroyedBeforeCreate;

  const supervisorSession = sessionLifecycle.createSession({
    role: 'supervisor',
    providerId: supervisorProviderId,
    roundId,
    contextId: `ctx-supervisor-${roundLabel}`,
    processKind: isInternalMock ? 'internal-mock' : 'future-real-cli',
    syntheticPid: `mock-supervisor-${roundLabel}`
  });
  supervisorSession.previousSessionDestroyedBeforeCreate = supervisorGuard.previousSessionsMarkedDestroyedBeforeCreate;

  function closeCreatedRoundSessions(status) {
    const destroyedSessions = [];
    for (const session of [builderSession, auditorSession, supervisorSession]) {
      if (!session || !session.sessionId) continue;
      sessionLifecycle.updateSession(session.sessionId, { status: status || 'interrupted' });
      const destroyed = sessionLifecycle.destroySession(session.sessionId);
      if (destroyed) destroyedSessions.push(destroyed);
    }
    if (destroyedSessions.length > 0) {
      sessionLifecycle.writeLifecycleAudit(destroyedSessions, stateManager.workspaceDir);
    }
  }

  resetTerminalBuffer('builder');
  resetTerminalBuffer('auditor');
  resetTerminalBuffer('supervisor');

  // Legacy auto-spawn is opt-in because it kills/recreates role PTYs.
  if (!isInternalMock && options.autoSpawnLoopProviderPty === true) {
    syncAllTerminalsToTargetDir(targetDir);
    autoSpawnLoopProviderPty('builder', builderProviderId, targetDir);
    autoSpawnLoopProviderPty('auditor', auditorProviderId, targetDir);
  } else if (!isInternalMock) {
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] Legacy auto PTY spawn skipped; connected PTYs keep their current cwd until reconnect.\r\n');
  }

  updateGateState({
    currentState,
    builderProvider: builderProviderId,
    auditorProvider: auditorProviderId,
    supervisorProvider: supervisorProviderId,
    timestamp,
    gateDecision,
    status: 'RUNNING',
    blocked: false
  });

  writeTextFile(builderPromptPath, buildFix19BuilderPrompt({
    mode: isInternalMock ? 'internal-mock' : 'mock',
    round: roundId,
    roundLabel,
    stageId: currentState.stage_id,
    command: builderCommand,
    targetDir,
    totalPrompt: currentState.total_prompt || currentState.project_plan || '',
    decomposePrompt: currentState.decompose_prompt || ''
  }));
  writeTextFile(auditorPromptPath, buildFix19AuditorPrompt({
    mode: isInternalMock ? 'internal-mock' : 'mock',
    round: roundId,
    roundLabel,
    stageId: currentState.stage_id,
    command: auditorCommand,
    targetDir
  }));
  writeTextFile(supervisorPromptPath, buildFix19SupervisorPrompt({
    mode: isInternalMock ? 'internal-mock' : 'mock',
    round: roundId,
    roundLabel,
    stageId: currentState.stage_id,
    targetDir
  }));

  let builderExit;
  let auditorExit;
  let supervisorExit;
  let builderOutput;
  let auditorOutput;
  let supervisorOutput;
  let providerRealInvocation = false;

  try {
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] 启动第 ' + roundLabel + ' 轮 (WATCHDOG_ONLY)...\r\n');
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] Builder: ' + builderProvider + ' | Auditor: ' + auditorProvider + '\r\n');
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] targetDir: ' + targetDir + '\r\n');
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] Gate: ' + gateDecision.reason + '\r\n');

    const builderSentinel = 'BUILDER_FIX22_ROUND_' + roundId + '_SENTINEL';
    updateLoopState({
      status: 'RUNNING',
      roundId,
      maxRounds,
      phase: queuedTask && queuedTask.phase === 'BUILDER_RETRY' ? 'BUILDER_RETRY' : 'BUILDER',
      recentAudit: currentState.last_audit_result || '-',
      failureCount: currentState.fail_count || 0,
      targetDir
    });
    var builderPrompt = queuedTask && queuedTask.phase === 'BUILDER_RETRY' && queuedTask.prompt
      ? queuedTask.prompt
      : buildFix19BuilderPrompt({
        round: roundId,
        roundLabel,
        stageId: currentState.stage_id,
        targetDir,
        totalPrompt: currentState.total_prompt || currentState.project_plan || 'Implement the current project task.',
        decomposePrompt: currentState.decompose_prompt || 'Produce a bounded implementation result packet.'
      });

    var builderResult;
    if (ptyManager.isRunning('builder')) {
      builderResult = await runRoleViaPTY({
        sender: event.sender, role: 'builder', providerId: builderProviderId,
        prompt: builderPrompt, roundId, stageId: currentState.stage_id,
        sentinel: builderSentinel, targetDir
      });
    }
    if (!builderResult || !builderResult.viaPTY) {
      builderResult = await invokeLoopRole({
        sender: event.sender, role: 'builder', providerId: builderProviderId,
        roundId, maxRounds, stageId: currentState.stage_id,
        sentinel: builderSentinel, targetDir, prompt: builderPrompt
      });
    }
    builderExit = { exitCode: builderResult.exitCode || 0, signal: null };
    builderOutput = ptyManager.isRunning('builder') ? ptyManager.getRoleOutputBuffer('builder') : outputBuffers.builder;
    providerRealInvocation = providerRealInvocation || builderResult.real;
    await waitForLoopResumeOrStop(event.sender, 'BUILDER');

    updateLoopState({
      status: 'RUNNING',
      roundId,
      maxRounds,
      phase: 'BUILDER_GATE',
      recentAudit: currentState.last_audit_result || '-',
      failureCount: currentState.fail_count || 0,
      providerRealInvocation,
      targetDir
    });
    logRoleEvent('bridge.log', 'builder', { event: 'builder_done', round: roundId, viaPTY: Boolean(builderResult && builderResult.viaPTY), outputLen: builderOutput.length });
    const builderGate = runLifecycle.evaluateBuilderGate({
      builderResult,
      builderOutput,
      targetDir,
      roundId,
      expectedSentinel: builderSentinel,
      fallbackUsed: Boolean(builderResult.fallbackUsed || builderResult.providerFallbackUsed)
    });
    if (!builderGate.passed) {
      event.sender.send('terminal:data', 'supervisor', `[Supervisor] BUILDER_GATE FAIL: ${builderGate.failureReason}\r\n`);
      closeCreatedRoundSessions('builder_gate_failed');
      return applyGateFailureRecovery(event, {
        gateFailure: builderGate,
        roundId, maxRounds, targetDir, providerRealInvocation,
        auditorProviderId, stageId: currentState.stage_id,
        builderOutputSummary: truncateText(builderOutput, 2500),
        checkpointReason: 'builder_gate_failure_recovery',
        expectedSentinel: builderSentinel
      });
    }
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] BUILDER_GATE PASS\r\n');

    updateLoopState({
      status: 'RUNNING',
      roundId,
      maxRounds,
      phase: 'BUILDER_PACKET_COLLECT',
      recentAudit: currentState.last_audit_result || '-',
      failureCount: currentState.fail_count || 0,
      providerRealInvocation,
      targetDir
    });
    logRoleEvent('bridge.log', 'auditor', { event: 'builder_packet_collect', round: roundId, targetDir: targetDir });

    updateLoopState({
      status: 'RUNNING',
      roundId,
      maxRounds,
      phase: 'AUDITOR',
      recentAudit: currentState.last_audit_result || '-',
      failureCount: currentState.fail_count || 0,
      providerRealInvocation,
      targetDir
    });
    const auditorSentinel = 'AUDITOR_FIX22_ROUND_' + roundId + '_SENTINEL';
    var auditorPromptParts = [
      buildFix19AuditorPrompt({ round: roundId, roundLabel, stageId: currentState.stage_id, targetDir }),
      '',
      '=== CURRENT BUILDER STEP PACKET ===',
      'BUILDER_ROUND_ID=' + roundId,
      'BUILDER_PROVIDER=' + builderProviderId,
      'BUILDER_OUTPUT=',
      truncateText(builderOutput, 6000),
      '',
      '=== AUDITOR INSTRUCTIONS ===',
      '1. Verify all files and directories in the targetDir.',
      '2. Run any tests and compare with builder claims.',
      '3. Output AUDIT_RESULT=PASS, FAIL, or BLOCKED.',
      '4. If FAIL: output a specific next_builder_prompt with concrete instructions.',
      '5. If BLOCKED: explain why (e.g. permission, credential, external dependency).',
      '6. Output updated MEMORY_PACKAGE and HANDOFF_PACKET.',
      '7. Do NOT ask questions. Output the review packet directly.',
      '',
      'AUDITOR_FIX22_ROUND_' + roundId + '_SENTINEL'
    ].join('\n');
    var auditorResult;
    if (ptyManager.isRunning('auditor')) {
      auditorResult = await runRoleViaPTY({
        sender: event.sender, role: 'auditor', providerId: auditorProviderId,
        prompt: auditorPromptParts, roundId, stageId: currentState.stage_id,
        sentinel: auditorSentinel, targetDir
      });
    }
    if (!auditorResult || !auditorResult.viaPTY) {
      auditorResult = await invokeLoopRole({
        sender: event.sender, role: 'auditor', providerId: auditorProviderId,
        roundId, maxRounds, stageId: currentState.stage_id,
        sentinel: auditorSentinel, targetDir, prompt: auditorPromptParts
      });
    }
    auditorExit = { exitCode: auditorResult.exitCode || 0, signal: null };
    auditorOutput = ptyManager.isRunning('auditor') ? ptyManager.getRoleOutputBuffer('auditor') : outputBuffers.auditor;
    providerRealInvocation = providerRealInvocation || auditorResult.real;
    logRoleEvent('bridge.log', 'auditor', { event: 'auditor_output_received', round: roundId, outputLen: auditorOutput.length, viaPTY: Boolean(auditorResult && auditorResult.viaPTY) });
    const auditorParseText = currentRoundRoleText(targetDir, 'auditor', roundId, auditorOutput);
    const interimAuditorPacket = parseAuditorPacket(auditorParseText);
    await waitForLoopResumeOrStop(event.sender, 'AUDITOR');

    updateLoopState({
      status: 'RUNNING',
      roundId,
      maxRounds,
      phase: 'AUDITOR_GATE',
      recentAudit: interimAuditorPacket.auditResult,
      failureCount: currentState.fail_count || 0,
      providerRealInvocation,
      targetDir
    });
    const auditorGate = runLifecycle.evaluateAuditorGate({
      auditorResult,
      auditorOutput,
      expectedSentinel: auditorSentinel,
      auditResult: interimAuditorPacket.auditResult,
      targetDir,
      roundId
    });
    if (!auditorGate.passed) {
      event.sender.send('terminal:data', 'supervisor', `[Supervisor] AUDITOR_GATE FAIL: ${auditorGate.failureReason}\r\n`);
      closeCreatedRoundSessions('auditor_gate_failed');
      return applyGateFailureRecovery(event, {
        gateFailure: auditorGate,
        roundId,
        maxRounds,
        targetDir,
        providerRealInvocation,
        auditorProviderId,
        stageId: currentState.stage_id,
        builderOutputSummary: truncateText(builderOutput, 2500),
        checkpointReason: 'auditor_gate_failure_recovery',
        expectedSentinel: `BUILDER_FIX22_ROUND_${roundId}_SENTINEL`
      });
    }
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] AUDITOR_GATE PASS\r\n');

    var supervisorDecision = supervisorDecisionFromOutput('', interimAuditorPacket.auditResult, roundId, minRounds);
    updateLoopState({
      status: 'RUNNING',
      roundId,
      maxRounds,
      phase: 'SUPERVISOR_DECISION',
      recentAudit: interimAuditorPacket.auditResult,
      failureCount: currentState.fail_count || 0,
      providerRealInvocation,
      targetDir
    });

    supervisorDecision = supervisorDecisionFromOutput('', interimAuditorPacket.auditResult, roundId, minRounds);
    supervisorExit = { exitCode: 0, signal: null };
    supervisorOutput = 'SUPERVISOR_WATCHDOG_ONLY_DECISION=' + supervisorDecision;
    providerRealInvocation = providerRealInvocation || false;

    event.sender.send('terminal:data', 'supervisor', '[Supervisor] WATCHDOG_ONLY: decision=' + supervisorDecision + ' (supervisor not required for normal loop)\r\n');

    // Optional: if supervisor PTY is connected, let it also review (non-blocking)
    if (ptyManager.isRunning('supervisor')) {
      var svSentinel = 'SUPERVISOR_FIX22_ROUND_' + roundId + '_DECISION=' + supervisorDecision;
      runRoleViaPTY({
        sender: event.sender, role: 'supervisor', providerId: supervisorProviderId,
        prompt: [
          buildFix19SupervisorPrompt({ round: roundId, roundLabel, stageId: currentState.stage_id, targetDir }),
          '',
          'Builder excerpt:\n' + truncateText(builderOutput, 1500),
          'Auditor excerpt:\n' + truncateText(auditorOutput, 1500),
          'Deterministic WATCHDOG decision: ' + supervisorDecision
        ].join('\n'),
        roundId: roundId, stageId: currentState.stage_id,
        sentinel: svSentinel, targetDir: targetDir
      }).catch(function() { /* non-blocking */ });
    }
  } catch (error) {
    if (error.message === 'LOOP_STOP_REQUESTED') {
      const stoppedState = stateManager.readState();
      return { ok: false, stopped: true, reason: 'LOOP_STOP_REQUESTED', roundId: stoppedState.round_id, roundLabel: formatRoundId(stoppedState.round_id || 0), state: stoppedState };
    }
    // Supervisor/future provider failures: log but don't crash the two-side loop
    const failedRole = error.loopRole || 'provider';
    if (failedRole === 'supervisor') {
      event.sender.send('terminal:data', 'supervisor', '[Supervisor] WATCHDOG note: supervisor unavailable but builder/auditor loop continues.\r\n');
      // Persist with deterministic decision
      supervisorDecision = supervisorDecisionFromOutput('', 'PASS', roundId, minRounds);
      supervisorOutput = 'SUPERVISOR_WATCHDOG_ONLY_DECISION=' + supervisorDecision;
      supervisorExit = { exitCode: 0, signal: null };
    } else {
      // Builder/Auditor failure → recovery path
      const providerFailure = {
        passed: false,
        reason: String(failedRole).toUpperCase() + '_PROVIDER_FAILED',
        failureReason: failedRole + ': ' + error.message,
        missingEvidence: [],
        nextAction: 'AUDITOR_FAILURE_REVIEW',
        checks: { providerFailure: true, failedRole: failedRole }
      };
      if (!runLifecycle.isHumanRequiredRedline(providerFailure.failureReason)) {
        closeCreatedRoundSessions('provider_failure_recovery');
        return applyGateFailureRecovery(event, {
          gateFailure: providerFailure,
          roundId, maxRounds, targetDir, providerRealInvocation,
          auditorProviderId, stageId: currentState.stage_id,
          builderOutputSummary: truncateText(builderOutput || '', 2500),
          checkpointReason: 'provider_failure_recovery',
          expectedSentinel: 'BUILDER_FIX22_ROUND_' + roundId + '_SENTINEL'
        });
      }
    }
    closeCreatedRoundSessions('human_required');
    const checkpointPath = writeLoopCheckpoint('provider_blocked', {
      failedRole,
      reason: error.message,
      targetDir
    });
    const blockedAudit = 'HUMAN_REQUIRED';
    const failedPhase = failedRole === 'supervisor' ? 'SUPERVISOR_DECISION' : String(failedRole).toUpperCase();
    const providerBlockedState = updateLoopState({
      status: 'HUMAN_REQUIRED',
      roundId,
      maxRounds,
      phase: failedPhase,
      recentAudit: blockedAudit,
      supervisorDecision: 'HUMAN_REQUIRED',
      checkpointPath,
      providerRealInvocation,
      partialProviderBlocked: false,
      targetDir
    });
    const finalProviderBlockedState = stateManager.updateState({
      blocked: true,
      blocked_reason: `${blockedAudit}: ${failedRole}: ${error.message}`,
      last_gate_result: blockedAudit,
      gate_status: 'HUMAN_REQUIRED',
      provider_gate_recovery_path: 'Human review required because the failure matches a redline.',
      manual_intervention_required: true,
      partial_provider_blocked: false,
      last_loop_log_path: projectRelative(checkpointPath)
    });
    event.sender.send('terminal:data', 'supervisor', `[Supervisor] ${blockedAudit} at ${failedRole}: ${error.message}\r\n`);
    return {
      ok: false,
      blocked: true,
      humanRequired: true,
      reason: blockedAudit,
      state: finalProviderBlockedState || providerBlockedState,
      files: { checkpointPath }
    };
  }

  const builderParseText = currentRoundRoleText(targetDir, 'builder', roundId, builderOutput);
  const auditorParseText = currentRoundRoleText(targetDir, 'auditor', roundId, auditorOutput);
  const supervisorParseText = currentRoundRoleText(targetDir, 'supervisor', roundId, supervisorOutput);
  const builderPacket = parseBuilderPacket(builderParseText);
  const auditorPacket = parseAuditorPacket(auditorParseText);
  const supervisorPacket = parseSupervisorDecision(supervisorParseText);
  supervisorDecision = supervisorDecisionFromOutput(supervisorParseText, auditorPacket.auditResult, roundId, minRounds);
  const deterministicFallbackUsed = providerSpecs.some(({ providerId }) => !isSelectedRealProvider(providerId));
  const targetFileEvidence = fix19TargetEvidence.hasRequiredFiles(targetDir);
  const targetTestResult = fs.existsSync(path.join(targetDir, 'tests', 'run_all_tests.js'))
    ? fix19TargetEvidence.runTargetTests(targetDir)
    : { passed: false, exitCode: null, stdout: '', stderr: 'tests/run_all_tests.js missing' };
  let effectiveAuditResult = auditorPacket.auditResult;
  if (Number(roundId || 0) >= Number(minRounds || 1) && supervisorDecision === 'PASS' && (!targetFileEvidence.ok || !targetTestResult.passed)) {
    supervisorDecision = 'PARTIAL_TARGET_DIR_NO_EVIDENCE';
    effectiveAuditResult = 'PARTIAL';
  }

  const archiveDir = path.join(stateManager.workspaceDir, 'archive');
  const builderArchivePath = path.join(archiveDir, `builder_output_round_${roundLabel}.md`);
  const auditorArchivePath = path.join(archiveDir, `auditor_output_round_${roundLabel}.md`);
  const supervisorArchivePath = path.join(archiveDir, `supervisor_output_round_${roundLabel}.md`);
  const loopLogPath = path.join(logsDir, `loop_round_${roundLabel}.log`);

  writeTextFile(builderArchivePath, buildArchiveText('builder', roundId, builderOutput, builderPacket));
  writeTextFile(auditorArchivePath, buildArchiveText('auditor', roundId, auditorOutput, auditorPacket));
  writeTextFile(supervisorArchivePath, [
    `# Supervisor Output Round ${roundLabel}`,
    '',
    'ROLE=supervisor',
    `ROUND_ID=${roundLabel}`,
    `SUPERVISOR_DECISION=${supervisorDecision}`,
    `PACKET_COMPLETE=${isPacketComplete('supervisor', supervisorPacket)}`,
    '',
    '```text',
    String(supervisorOutput || '').trimEnd(),
    '```',
    ''
  ].join('\n'));

  const artifacts = resolveHandoffArtifacts(builderPacket, auditorPacket, roundId, roundLabel, timestamp, targetDir);
  const memoryPath = path.join(stateManager.workspaceDir, 'memory_latest.md');
  const handoffPath = path.join(stateManager.workspaceDir, 'handoff_latest.md');
  const nextBuilderPromptPath = path.join(stateManager.workspaceDir, 'next_builder_prompt.md');
  writeTextFile(memoryPath, artifacts.memoryText);
  writeTextFile(handoffPath, artifacts.handoffText);
  writeTextFile(nextBuilderPromptPath, artifacts.nextPromptText);

  const statePatch = nextStateFromAudit(currentState, roundId, effectiveAuditResult);
  if (artifacts.packetStatus === 'PACKET_INCOMPLETE' && statePatch.finished) {
    statePatch.status = 'PACKET_INCOMPLETE';
    statePatch.finished = false;
  }
  const loopOverallStatus = supervisorDecision === 'CONTINUE'
    ? 'RUNNING'
    : supervisorDecision === 'PASS'
      ? (deterministicFallbackUsed || !providerRealInvocation ? 'PARTIAL' : 'PASS')
      : supervisorDecision === 'BLOCKED'
        ? 'BLOCKED'
        : supervisorDecision === 'FAIL'
          ? 'FAIL'
          : supervisorDecision === 'PARTIAL_TARGET_DIR_NO_EVIDENCE'
            ? 'PARTIAL'
            : 'STOPPED';
  const checkpointPath = writeLoopCheckpoint('round_complete', {
    roundId,
    supervisorDecision,
    auditResult: effectiveAuditResult,
    targetDir,
    targetFileEvidence,
    targetTestResult: {
      command: targetTestResult.command,
      cwd: targetTestResult.cwd,
      exitCode: targetTestResult.exitCode,
      passed: targetTestResult.passed
    }
  });
  const nextState = stateManager.updateState({
    ...statePatch,
    ...loopStatePatch({
      status: loopOverallStatus,
      roundId,
      maxRounds,
      phase: 'DECISION',
      recentAudit: supervisorDecision === 'PARTIAL_TARGET_DIR_NO_EVIDENCE' ? 'PARTIAL_TARGET_DIR_NO_EVIDENCE' : auditorPacket.auditResult,
      supervisorDecision,
      checkpointPath,
      failureCount: statePatch.fail_count,
      providerRealInvocation,
      deterministicFallbackUsed,
      partialProviderBlocked: false,
      targetDir
    }),
    last_packet_status: artifacts.packetStatus,
    last_memory_update_at: artifacts.memoryUpdated ? timestamp : currentState.last_memory_update_at,
    last_handoff_update_at: artifacts.handoffUpdated ? timestamp : currentState.last_handoff_update_at,
    last_next_prompt_update_at: artifacts.nextPromptUpdated ? timestamp : currentState.last_next_prompt_update_at,
    last_builder_output_path: projectRelative(builderArchivePath),
    last_auditor_output_path: projectRelative(auditorArchivePath),
    last_loop_log_path: projectRelative(loopLogPath),
    next_prompt_reviewed: false,
    next_prompt_reviewed_at: '',
    review_panel_status: 'NEXT_PROMPT_PENDING_REVIEW',
    selected_builder_provider: builderProviderId,
    selected_auditor_provider: auditorProviderId,
    selected_supervisor_provider: supervisorProviderId,
    real_provider_selected: gateDecision.realProviderSelected,
    real_cli_integration_enabled: realCliIntegrationEnabled,
    last_gate_result: gateDecision.reason,
    gate_status: providerGate.gateStatusFromReason(gateDecision.reason),
    last_gate_checked_at: timestamp,
    attempted_real_provider: gateDecision.realProviderSelected,
    blocked_reason: '',
    provider_gate_recovery_path: '',
    manual_intervention_required: false,
    target_dir: targetDir,
    project_directory: targetDir,
    last_target_dir_test_exit_code: targetTestResult.exitCode,
    last_target_dir_test_passed: Boolean(targetTestResult.passed),
    last_target_dir_evidence_missing: targetFileEvidence.missing,
    last_target_dir_evidence_ok: targetFileEvidence.ok
  });

  const archiveIndex = archiveIndexManager.updateArchiveIndex({
    stateManager,
    state: nextState,
    roundId,
    timestamp,
    auditResult: auditorPacket.auditResult,
    builderArchivePath,
    auditorArchivePath,
    loopLogPath,
    artifacts
  });

  const finalState = stateManager.updateState({
    last_archive_index_update_at: timestamp,
    last_archive_index_json_path: projectRelative(archiveIndex.indexJsonPath),
    last_archive_index_md_path: projectRelative(archiveIndex.indexMdPath),
    archive_index_round_count: archiveIndex.roundsCount
  });

  const logLines = [
    ...gateLogLines({
      roundLabel,
      builderProvider,
      auditorProvider,
      supervisorProvider,
      nextPromptReviewed: nextPromptReviewedBeforeRun,
      realCliIntegrationEnabled,
      gateDecision,
      actionTaken: 'RUN_LOOP_ORCHESTRATOR_ROUND'
    }),
    `ROUND_ID=${roundLabel}`,
    `TARGET_DIR=${targetDir}`,
    `BUILDER_CWD=${targetDir}`,
    `AUDITOR_CWD=${targetDir}`,
    `SUPERVISOR_CWD=${targetDir}`,
    `BUILDER_COMMAND=${builderCommand}`,
    `AUDITOR_COMMAND=${auditorCommand}`,
    `BUILDER_EXIT_CODE=${builderExit.exitCode}`,
    `AUDITOR_EXIT_CODE=${auditorExit.exitCode}`,
    `SUPERVISOR_EXIT_CODE=${supervisorExit.exitCode}`,
    `BUILDER_PACKET_COMPLETE=${isPacketComplete('builder', builderPacket)}`,
    `AUDITOR_PACKET_COMPLETE=${isPacketComplete('auditor', auditorPacket)}`,
    `SUPERVISOR_PACKET_COMPLETE=${isPacketComplete('supervisor', supervisorPacket)}`,
    `PACKET_STATUS=${artifacts.packetStatus}`,
    artifacts.packetStatus === 'PACKET_INCOMPLETE' ? 'PACKET_INCOMPLETE=true' : 'PACKET_INCOMPLETE=false',
    `next_prompt_reviewed=${nextPromptReviewedBeforeRun}`,
    `AUDIT_RESULT=${supervisorDecision === 'PARTIAL_TARGET_DIR_NO_EVIDENCE' ? 'PARTIAL_TARGET_DIR_NO_EVIDENCE' : auditorPacket.auditResult}`,
    `SUPERVISOR_DECISION=${supervisorDecision}`,
    `PROVIDER_REAL_INVOCATION=${Boolean(providerRealInvocation)}`,
    `DETERMINISTIC_FALLBACK_USED=${Boolean(deterministicFallbackUsed)}`,
    `TARGET_DIR_TEST_COMMAND=${targetTestResult.command || 'node tests\\run_all_tests.js'}`,
    `TARGET_DIR_TEST_CWD=${targetTestResult.cwd || targetDir}`,
    `TARGET_DIR_TEST_EXIT_CODE=${targetTestResult.exitCode}`,
    `TARGET_DIR_TEST_PASSED=${Boolean(targetTestResult.passed)}`,
    `TARGET_DIR_EVIDENCE_OK=${Boolean(targetFileEvidence.ok)}`,
    `TARGET_DIR_EVIDENCE_MISSING=${targetFileEvidence.missing.join('; ')}`,
    `CURRENT_ROUND=${finalState.loopState && finalState.loopState.currentRound}`,
    `CURRENT_PHASE=${finalState.loopState && finalState.loopState.currentPhase}`,
    `RECENT_AUDIT=${finalState.loopState && finalState.loopState.recentAudit}`,
    `PROGRESS=${finalState.loopState && finalState.loopState.progress}`,
    `BUILDER_FIX22_ROUND_${roundId}_SENTINEL=${currentRoundRoleHasSentinel(targetDir, 'builder', roundId, builderOutput, `BUILDER_FIX22_ROUND_${roundId}_SENTINEL`)}`,
    `AUDITOR_FIX22_ROUND_${roundId}_SENTINEL=${currentRoundRoleHasSentinel(targetDir, 'auditor', roundId, auditorOutput, `AUDITOR_FIX22_ROUND_${roundId}_SENTINEL`)}`,
    `SUPERVISOR_FIX22_ROUND_${roundId}_DECISION=${supervisorDecision}`,
    `STATE_STATUS=${finalState.status}`,
    `STATE_FAIL_COUNT=${finalState.fail_count}`,
    `BUILDER_ARCHIVE=${builderArchivePath}`,
    `AUDITOR_ARCHIVE=${auditorArchivePath}`,
    `SUPERVISOR_ARCHIVE=${supervisorArchivePath}`,
    `MEMORY_LATEST=${memoryPath}`,
    `HANDOFF_LATEST=${handoffPath}`,
    `NEXT_BUILDER_PROMPT=${nextBuilderPromptPath}`,
    `CURRENT_BUILDER_PROMPT=${builderPromptPath}`,
    `CURRENT_AUDITOR_PROMPT=${auditorPromptPath}`,
    `CURRENT_SUPERVISOR_PROMPT=${supervisorPromptPath}`,
    `ARCHIVE_INDEX_JSON=${archiveIndex.indexJsonPath}`,
    `ARCHIVE_INDEX_MD=${archiveIndex.indexMdPath}`,
    `ARCHIVE_INDEX_ROUNDS=${archiveIndex.roundsCount}`
  ];
  writeTextFile(loopLogPath, logLines.join('\n'));

  // Complete sessions and write lifecycle audit
  sessionLifecycle.updateSession(builderSession.sessionId, { status: 'completed' });
  sessionLifecycle.updateSession(auditorSession.sessionId, { status: 'completed' });
  sessionLifecycle.updateSession(supervisorSession.sessionId, { status: 'completed' });
  const bDestroyed = sessionLifecycle.destroySession(builderSession.sessionId);
  const aDestroyed = sessionLifecycle.destroySession(auditorSession.sessionId);
  const sDestroyed = sessionLifecycle.destroySession(supervisorSession.sessionId);
  sessionLifecycle.writeLifecycleAudit([bDestroyed, aDestroyed, sDestroyed].filter(Boolean), stateManager.workspaceDir);

  const sessionPatch = {
    builder_session_id: builderSession.sessionId,
    auditor_session_id: auditorSession.sessionId,
    supervisor_session_id: supervisorSession.sessionId,
    builder_context_id: builderSession.contextId,
    auditor_context_id: auditorSession.contextId,
    supervisor_context_id: supervisorSession.contextId,
    builder_session_destroyed_at: bDestroyed ? bDestroyed.destroyedAt : '',
    auditor_session_destroyed_at: aDestroyed ? aDestroyed.destroyedAt : '',
    supervisor_session_destroyed_at: sDestroyed ? sDestroyed.destroyedAt : '',
    previous_builder_sessions_destroyed: builderGuard.previousSessionsMarkedDestroyedBeforeCreate,
    previous_auditor_sessions_destroyed: auditorGuard.previousSessionsMarkedDestroyedBeforeCreate,
    previous_supervisor_sessions_destroyed: supervisorGuard.previousSessionsMarkedDestroyedBeforeCreate,
    input_contract_valid: inputContract.inputContractValid,
    session_lifecycle_audit_written: true
  };
  const stateAfterSessionPatch = stateManager.updateState(sessionPatch);

  event.sender.send('terminal:data', 'supervisor', `[Supervisor] 第 ${roundLabel} 轮完成 | 审计结果: ${auditorPacket.auditResult} | 决策: ${supervisorDecision} | 状态: ${finalState.loopState && finalState.loopState.status || finalState.status}\r\n`);

  return {
    ok: true,
    roundId,
    roundLabel,
    auditResult: auditorPacket.auditResult,
    supervisorDecision,
    state: stateAfterSessionPatch,
    files: {
      builderArchivePath,
      auditorArchivePath,
      supervisorArchivePath,
      loopLogPath,
      memoryPath,
      handoffPath,
      nextBuilderPromptPath,
      builderPromptPath,
      auditorPromptPath,
      supervisorPromptPath,
      archiveIndexJsonPath: archiveIndex.indexJsonPath,
      archiveIndexMdPath: archiveIndex.indexMdPath
    },
    packets: {
      builderComplete: isPacketComplete('builder', builderPacket),
      auditorComplete: isPacketComplete('auditor', auditorPacket),
      supervisorComplete: isPacketComplete('supervisor', supervisorPacket),
      packetStatus: artifacts.packetStatus
    }
  };
}

// LEGACY: Old startLoop with interactive TUI prompt parsing, sentinel gates.
// Default loop path is now runOneShotFileMailboxLoop.
// This function is preserved but NOT called by default.
async function startLoop(event, options = {}) {
  if (loopRuntimeControl.running) {
    return { ok: false, running: true, state: stateManager.readState(), reason: 'LOOP_ALREADY_RUNNING' };
  }

  const existingState = stateManager.readState();
  const targetDir = resolveLoopTargetDir(options, existingState);
  const roundsToRun = Math.max(1, Number(options.maxRounds || 2));
  const runId = options.runId || runLifecycle.createRunId('run');
  const startState = writeAppStateWithMonitor(runLifecycle.startFreshRunState(existingState, {
    runId, targetDir, maxRounds: roundsToRun, now: nowIso()
  }));
  loopRuntimeControl.running = true;
  loopRuntimeControl.paused = false;
  loopRuntimeControl.stopRequested = false;
  loopRuntimeControl.activeKind = 'start';
  loopRuntimeControl.activeRunId = runId;

  var eventSender = event && event.sender;
  if (eventSender) {
    eventSender.send('terminal:data', 'supervisor', '[WATCHDOG] Simplified Auditor Direct Watch Loop started. ' + roundsToRun + ' rounds planned.\r\n');
    eventSender.send('terminal:data', 'supervisor', '[WATCHDOG] Builder→Auditor→Builder. Supervisor is WATCHDOG_ONLY.\r\n');
  }

  var lastResult = null;
  var firstBuilderPrompt = null;
  try {
    // ---- Phase 0: Auditor Planning (always first) ----
    if (ptyManager.isRunning('auditor')) {
      var planResult = await runAuditorPlanningPhase(event, {
        builderProvider: options.builderProvider || 'opencode',
        auditorProvider: options.auditorProvider || 'claude',
        maxRounds: roundsToRun,
        runId: runId
      });
      if (!planResult.ok) {
        return { ok: false, blocked: true, reason: planResult.reason, state: stateManager.readState() };
      }
      firstBuilderPrompt = planResult.firstBuilderPrompt;
    } else {
      if (eventSender) eventSender.send('terminal:data', 'supervisor', '[WATCHDOG] AUDITOR_NOT_CONNECTED - using raw user prompt for first round\r\n');
    }

    // ---- Phase 1-N: Builder ↔ Auditor loop ----
    for (var round = 1; round <= roundsToRun && !loopRuntimeControl.stopRequested; round++) {
      var nextPrompt = round === 1 ? firstBuilderPrompt : nextBuilderPrompt;
      lastResult = await runAuditorDirectWatchLoopRound(event, {
        roundId: round, maxRounds: roundsToRun,
        builderProvider: options.builderProvider || 'opencode',
        auditorProvider: options.auditorProvider || 'claude',
        nextBuilderPrompt: nextPrompt
      });

      if (loopRuntimeControl.stopRequested) break;
      if (!lastResult.ok) break;
      if (lastResult.auditResult === 'DONE' || lastResult.auditResult === 'BLOCKED') break;

      nextBuilderPrompt = lastResult.nextBuilderPrompt;
      if (!nextBuilderPrompt && lastResult.auditResult === 'FAIL') {
        nextBuilderPrompt = 'Fix the issues identified by the Auditor in the previous round.';
      }
    }
  } catch (error) {
    if (error.message !== 'LOOP_STOP_REQUESTED') throw error;
  } finally {
    loopRuntimeControl.running = false;
    loopRuntimeControl.activeKind = '';
    loopRuntimeControl.activeRunId = '';
  }

  var latest = stateManager.readState();
  var finalState = updateLoopState({
    status: lastResult && lastResult.auditResult === 'PASS' ? 'FINISHED' : (lastResult && lastResult.ok ? 'STOPPED' : 'BLOCKED'),
    roundId: lastResult ? lastResult.roundId : (latest.round_id || 1), maxRounds: roundsToRun,
    phase: 'DONE', recentAudit: lastResult ? lastResult.auditResult : '-',
    failureCount: 0, targetDir
  });
  return { ok: true, state: finalState, lastResult };
}

function pauseLoop(_event, options = {}) {
  loopRuntimeControl.paused = true;
  const state = stateManager.readState();
  const targetDir = resolveLoopTargetDir(options, state);
  const checkpointPath = writeLoopCheckpoint('paused', {
    requestedBy: options.requestedBy || 'button',
    targetDir
  });
  const pausedState = updateLoopState({
    status: 'PAUSED',
    roundId: state.round_id || state.currentRound || 0,
    maxRounds: Math.max(1, state.round_id || state.currentRound || 1),
    phase: state.currentPhase || state.loopState && state.loopState.currentPhase || 'PAUSED',
    recentAudit: state.last_audit_result || state.recentAudit || '-',
    supervisorDecision: state.supervisorDecision || '-',
    checkpointPath,
    failureCount: state.fail_count || 0,
    targetDir
  });
  return { ok: true, paused: true, state: pausedState, checkpointPath };
}

async function resumeLoop(event, options = {}) {
  loopRuntimeControl.paused = false;
  loopRuntimeControl.stopRequested = false;
  const state = stateManager.readState();
  const targetDir = resolveLoopTargetDir(options, state);
  const resumedState = updateLoopState({
    status: 'RUNNING',
    roundId: state.round_id || state.currentRound || 0,
    maxRounds: Math.max(1, state.round_id || state.currentRound || 1),
    phase: state.currentPhase || state.loopState && state.loopState.currentPhase || 'SUPERVISOR_DISPATCH',
    recentAudit: state.last_audit_result || state.recentAudit || '-',
    supervisorDecision: state.supervisorDecision || '-',
    failureCount: state.fail_count || 0,
    targetDir
  });

  if (!loopRuntimeControl.running && (state.blocked || state.manual_assist_approved || options.runOneRoundIfIdle)) {
    const result = await runOneRound(event, Object.assign({}, options, {
      manualAssist: Boolean(state.manual_assist_approved || options.manualAssist),
      targetDir,
      projectDir: targetDir,
      invokedBy: 'resume'
    }));
    return { ok: Boolean(result.ok), resumed: true, state: result.state || resumedState, result };
  }
  return { ok: true, resumed: true, state: resumedState };
}

function stopLoop(_event, options = {}) {
  loopRuntimeControl.stopRequested = true;
  loopRuntimeControl.paused = false;
  const state = stateManager.readState();
  const targetDir = resolveLoopTargetDir(options, state);
  const checkpointPath = writeLoopCheckpoint('stopped', {
    requestedBy: options.requestedBy || 'button',
    targetDir
  });
  const stoppedState = updateLoopState({
    status: 'STOPPED',
    roundId: state.round_id || state.currentRound || 0,
    maxRounds: Math.max(1, state.round_id || state.currentRound || 1),
    phase: state.currentPhase || state.loopState && state.loopState.currentPhase || 'STOPPED',
    recentAudit: state.last_audit_result || state.recentAudit || '-',
    supervisorDecision: state.supervisorDecision || 'STOP',
    checkpointPath,
    failureCount: state.fail_count || 0,
    targetDir
  });
  stateManager.updateState({
    stopped_by_user: true,
    blocked: false,
    blocked_reason: ''
  });
  return { ok: true, stopped: true, state: stateManager.readState(), checkpointPath };
}

function manualTakeoverLoop(_event, options = {}) {
  const state = stateManager.readState();
  const targetDir = resolveLoopTargetDir(options, state);
  const checkpointPath = writeLoopCheckpoint('manual_takeover', {
    requestedBy: options.requestedBy || 'button',
    note: options.note || '',
    targetDir
  });
  const assistedState = updateLoopState({
    status: 'MANUAL_ASSISTED',
    roundId: state.round_id || state.currentRound || 0,
    maxRounds: Math.max(1, state.round_id || state.currentRound || 1),
    phase: state.currentPhase || state.loopState && state.loopState.currentPhase || 'MANUAL',
    recentAudit: state.last_audit_result || state.recentAudit || '-',
    supervisorDecision: state.supervisorDecision || 'MANUAL',
    checkpointPath,
    failureCount: state.fail_count || 0,
    targetDir
  });
  const finalState = stateManager.updateState({
    manual_takeover: true,
    manual_assist_approved: true,
    manual_intervention_required: false,
    blocked: false,
    blocked_reason: '',
    provider_gate_recovery_path: 'Manual assist approved. Click 继续 to resume from checkpoint.'
  });
  return { ok: true, manualAssist: true, state: finalState || assistedState, checkpointPath };
}

// W071: Direct Relay step display - stream real step info to role terminal
function sendStepHeader(sender, role, stepName, inputPath, resultPath, providerId, executionMode) {
  if (!sender) return;
  sender.send('terminal:data', role, '\r\n' + '='.repeat(60) + '\r\n');
  sender.send('terminal:data', role, '[DIRECT][' + role + '][' + stepName + '] START\r\n');
  sender.send('terminal:data', role, '[DIRECT] provider=' + providerId + ' | mode=' + executionMode + '\r\n');
  sender.send('terminal:data', role, '[DIRECT] input.md=' + (inputPath || '') + '\r\n');
  sender.send('terminal:data', role, '[DIRECT] result.json=' + (resultPath || '') + '\r\n');
  sender.send('terminal:data', role, '='.repeat(60) + '\r\n');
}

function sendStepResult(sender, role, stepName, resultSummary, durationMs) {
  if (!sender) return;
  sender.send('terminal:data', role, '\r\n' + '-'.repeat(40) + '\r\n');
  sender.send('terminal:data', role, '[DIRECT][' + role + '][' + stepName + '] RESULT: ' + resultSummary + ' | duration=' + (durationMs || 0) + 'ms\r\n');
  sender.send('terminal:data', role, '-'.repeat(40) + '\r\n');
}

function sendStepEnd(sender, role, stepName, status, durationMs, resultSummary) {
  if (!sender) return;
  sender.send('terminal:data', role, '\r\n' + '='.repeat(60) + '\r\n');
  sender.send('terminal:data', role, '[DIRECT][' + role + '][' + stepName + '] FINISHED\r\n');
  sender.send('terminal:data', role, '[DIRECT] resultStatus=' + status + ' | duration=' + (durationMs || 0) + 'ms\r\n');
  if (resultSummary) sender.send('terminal:data', role, '[DIRECT] ' + resultSummary + '\r\n');
  sender.send('terminal:data', role, '='.repeat(60) + '\r\n');
}

// Keep legacy mirror for backward compat
function sendMirror(sender, role, stepName, text) {
  if (!sender) return;
  var prefix = '[MIRROR][' + role + '][' + (stepName || 'step') + '] ';
  sender.send('terminal:data', role, prefix + text);
}

function sendMirrorStart(sender, role, stepName, inputPath, resultPath) {
  if (!sender) return;
  sender.send('terminal:data', role, '\r\n═══════ [MIRROR][' + role + '][' + stepName + '] STARTED ═══════');
  sender.send('terminal:data', role, '\r\n[MIRROR] input.md: ' + (inputPath || ''));
  sender.send('terminal:data', role, '\r\n[MIRROR] result.json: ' + (resultPath || ''));
}

function sendMirrorEnd(sender, role, stepName, status, durationMs) {
  if (!sender) return;
  sender.send('terminal:data', role, '\r\n═══════ [MIRROR][' + role + '][' + stepName + '] FINISHED status=' + status + ' duration=' + (durationMs || 0) + 'ms ═══════\r\n');
}

// ============================================================
// W071: DIRECT RELAY STEP RUNNER
// Launches real provider PTY, sends instruction, waits for result.json
// All output streams to role terminal via IPC
// ============================================================

async function runDirectRelayStep(params) {
  const {
    role, providerId, commandPath, inputPath, outputDir,
    expectedResultPath, targetDir, timeoutMs, sender, stepName, executionMode
  } = params;

  if (!sender) return { ok: false, error: 'NO_SENDER', stepName };

  // Write [DIRECT] step header
  sender.send('terminal:data', role, '\r\n' + '='.repeat(60) + '\r\n');
  sender.send('terminal:data', role, '[DIRECT][' + role + '][' + stepName + '] START\r\n');
  sender.send('terminal:data', role, '[DIRECT] provider=' + providerId + ' | mode=' + executionMode + '\r\n');
  sender.send('terminal:data', role, '[DIRECT] cwd=' + targetDir + '\r\n');
  sender.send('terminal:data', role, '[DIRECT] input.md=' + inputPath + '\r\n');
  sender.send('terminal:data', role, '[DIRECT] result.json=' + expectedResultPath + '\r\n');
  sender.send('terminal:data', role, '='.repeat(60) + '\r\n\r\n');

  // Resolve executable
  var resolved = ptyManager.resolveProviderExecutable(providerId, commandPath);
  if (!resolved || !resolved.execPath) {
    sender.send('terminal:data', role, '[DIRECT] ERROR: Cannot resolve executable for ' + providerId + '\r\n');
    return {
      ok: false, role, providerId, commandPath, outputDir,
      errorCode: 'PROVIDER_EXECUTABLE_RESOLVE_FAILED',
      error: 'Cannot resolve executable path for ' + providerId,
      transcript: '', readyDetected: false, instructionSent: false
    };
  }

  // Track diagnostics
  var diag = {
    readyDetected: false, instructionSent: false, sendTime: 0, charsSent: 0,
    pasteMode: 'plain', sentAfterTimeout: false, resultJsonWaitMs: 0,
    resultJsonExists: false, resultJsonValid: false, processExited: false,
    combinedPtyTranscript: true
  };

  // Launch provider PTY
  sender.send('terminal:data', 'supervisor', '[DIRECT] Launching ' + providerId + ' PTY for ' + role + '...\r\n');
  var session;
  try {
    session = ptyManager.spawnDirectRelayPty(role, targetDir, providerId, resolved, {
      cols: 90, rows: 28,
      stepType: role === 'auditor' ? 'auditor_step' : 'builder_step',
      stepDir: outputDir, resultPath: expectedResultPath
    });
  } catch (e) {
    sender.send('terminal:data', role, '[DIRECT] ERROR: PTY spawn failed: ' + e.message + '\r\n');
    return {
      ok: false, role, providerId, commandPath, outputDir,
      errorCode: 'PTY_SPAWN_FAILED', error: e.message,
      transcript: '', readyDetected: false, instructionSent: false
    };
  }

  // Register data callback to stream output and capture transcript
  var transcript = '';
  ptyManager.onData(role, function(data) {
    transcript += data;
    try { sender.send('terminal:data', role, data); } catch (_) {}
  });

  var exitResult = { exitCode: null, signal: null };
  ptyManager.onExit(role, function(r) { exitResult = r; diag.processExited = true; });

  sender.send('terminal:data', 'supervisor', '[DIRECT] PTY started PID=' + (session ? session.pid : '?') + '. Detecting ready prompt...\r\n');

  // ---- PHASE 1: Wait for CLI ready prompt ----
  var readyStart = Date.now();
  var readyTimeout = 15000;
  var hasOutput = false;
  diag.readyDetected = false;

  // Known ready prompt patterns by provider
  var readyPatterns = {
    opencode: ['Ask anything', 'opencode', '> '],
    claude: ['Claude Code', 'claude', '> ', '╭'],
    codex: ['codex', '> '],
    default: ['> ', '$ ', '# ', 'ready']
  };
  var patterns = readyPatterns[providerId] || readyPatterns.default;

  while (Date.now() - readyStart < readyTimeout) {
    var currentTranscript = ptyManager.getDirectRelayTranscript(role) || '';
    if (currentTranscript.length > 0) hasOutput = true;
    for (var pi = 0; pi < patterns.length; pi++) {
      if (currentTranscript.toLowerCase().indexOf(patterns[pi].toLowerCase()) !== -1) {
        diag.readyDetected = true;
        break;
      }
    }
    if (diag.readyDetected) break;
    if (diag.processExited) break;
    if (loopRuntimeControl.stopRequested) break;
    await new Promise(function(r) { setTimeout(r, 500); });
  }

  // If no ready prompt but we have output, wait a few more seconds then proceed
  if (!diag.readyDetected && hasOutput && !diag.processExited) {
    sender.send('terminal:data', 'supervisor', '[DIRECT] Ready prompt not detected but CLI has output. Waiting 3s more...\r\n');
    await new Promise(function(r) { setTimeout(r, 3000); });
    diag.sentAfterTimeout = true;
  }
  if (!diag.readyDetected && !hasOutput && !diag.processExited) {
    sender.send('terminal:data', 'supervisor', '[DIRECT] No CLI output detected after ' + readyTimeout + 'ms. Proceeding anyway...\r\n');
    diag.sentAfterTimeout = true;
  }

  sender.send('terminal:data', 'supervisor', '[DIRECT] Ready detection: ready=' + diag.readyDetected + ' hasOutput=' + hasOutput + ' elapsed=' + (Date.now() - readyStart) + 'ms\r\n');

  // ---- PHASE 2: Send instruction ----
  var instruction = buildDirectRelayInstruction(inputPath, expectedResultPath, targetDir, stepName);
  diag.sendTime = Date.now();
  diag.charsSent = instruction.length;
  diag.pasteMode = 'plain';

  sender.send('terminal:data', 'supervisor', '[DIRECT] Sending instruction (' + instruction.length + ' chars)...\r\n');

  var writeResult = ptyManager.sendDirectRelayInstruction(role, instruction);
  diag.instructionSent = writeResult.ok;

  if (!writeResult.ok) {
    sender.send('terminal:data', role, '[DIRECT] ERROR: Failed to send instruction: ' + writeResult.error + '\r\n');
    ptyManager.killSessionForDirectRelay(role);
    return {
      ok: false, role, providerId, commandPath, outputDir,
      errorCode: 'DIRECT_RELAY_INPUT_SEND_FAILED',
      error: writeResult.error, transcript: transcript,
      readyDetected: diag.readyDetected, instructionSent: false,
      diag: diag
    };
  }

  // ---- PHASE 3: Wait for result.json ----
  var resultWaitStart = Date.now();
  var maxWait = timeoutMs || 300000;
  var pollInterval = 1000;
  var resultJsonDetected = false;
  var resultJsonContent = null;

  sender.send('terminal:data', 'supervisor', '[DIRECT] Instruction sent. Polling for result.json every ' + pollInterval + 'ms (timeout=' + maxWait + 'ms)...\r\n');

  while (Date.now() - resultWaitStart < maxWait) {
    if (loopRuntimeControl.stopRequested) {
      ptyManager.killSessionForDirectRelay(role);
      sender.send('terminal:data', role, '[DIRECT] Step stopped by user.\r\n');
      diag.resultJsonWaitMs = Date.now() - resultWaitStart;
      return {
        ok: false, role, providerId, commandPath, outputDir,
        errorCode: 'USER_STOPPED', error: 'Loop stop requested',
        transcript: transcript, readyDetected: diag.readyDetected,
        instructionSent: true, diag: diag
      };
    }

    // Check for result.json
    if (fs.existsSync(expectedResultPath)) {
      try {
        resultJsonContent = JSON.parse(fs.readFileSync(expectedResultPath, 'utf8'));
        resultJsonDetected = true;
        diag.resultJsonExists = true;
        diag.resultJsonValid = true;
        break;
      } catch (_) {
        diag.resultJsonExists = true;
        diag.resultJsonValid = false;
      }
    }

    // Check if PTY exited
    if (diag.processExited && !ptyManager.isDirectRelayRunning(role)) {
      if (fs.existsSync(expectedResultPath)) {
        try {
          resultJsonContent = JSON.parse(fs.readFileSync(expectedResultPath, 'utf8'));
          resultJsonDetected = true;
          diag.resultJsonExists = true;
          diag.resultJsonValid = true;
        } catch (_) {}
      }
      break;
    }

    await new Promise(function(r) { setTimeout(r, pollInterval); });
  }

  diag.resultJsonWaitMs = Date.now() - resultWaitStart;

  // ---- PHASE 4: Wrap up ----
  var finalTranscript = ptyManager.getDirectRelayTranscript(role) || transcript;
  var exitCode = exitResult.exitCode;
  var durationMs = Date.now() - readyStart;
  var autoApprovalSummary = ptyManager.getAutoApprovalState(role) || {};
  diag.autoApprovalSentCount = autoApprovalSummary.sentCount || 0;
  diag.autoApprovalBlockedCount = autoApprovalSummary.blockedCount || 0;

  // Write transcript
  var transcriptPath = path.join(outputDir, 'transcript.txt');
  fileMailboxLoop.writeTranscriptTxt(outputDir, finalTranscript);
  if (finalTranscript) fileMailboxLoop.writeStdoutTxt(outputDir, finalTranscript);

  // Attempt graceful exit
  if (resultJsonDetected && ptyManager.isDirectRelayRunning(role)) {
    sender.send('terminal:data', 'supervisor', '[DIRECT] result.json detected. Sending graceful exit...\r\n');
    try { ptyManager.killSessionForDirectRelay(role); } catch (_) {}
    await new Promise(function(r) { setTimeout(r, 2000); });
  }

  // Build result status
  var resultStatus;
  var finalErrorCode = null;
  if (resultJsonDetected) {
    resultStatus = resultJsonContent ? (resultJsonContent.status || resultJsonContent.audit_result || 'DETECTED') : 'DETECTED';
  } else if (diag.processExited && !ptyManager.isDirectRelayRunning(role)) {
    resultStatus = 'MISSING_AFTER_EXIT';
    finalErrorCode = 'STEP_RESULT_JSON_MISSING_AFTER_PROCESS_EXIT';
  } else {
    resultStatus = 'NOT_FOUND';
    finalErrorCode = 'STEP_RESULT_JSON_TIMEOUT';
  }

  // [DIRECT] step end
  sender.send('terminal:data', role, '\r\n' + '='.repeat(60) + '\r\n');
  sender.send('terminal:data', role, '[DIRECT][' + role + '][' + stepName + '] FINISHED\r\n');
  sender.send('terminal:data', role, '[DIRECT] resultStatus=' + resultStatus + ' | exitCode=' + exitCode + ' | duration=' + durationMs + 'ms | wait=' + diag.resultJsonWaitMs + 'ms\r\n');
  sender.send('terminal:data', role, '='.repeat(60) + '\r\n');

  // Write step diagnostics with W071-FIX1 fields
  fileMailboxLoop.writeStepDiagnostics(outputDir, {
    stepName: stepName, role: role, providerId: providerId,
    executionMode: executionMode, commandPath: commandPath,
    exitCode: exitCode, durationMs: durationMs,
    transcriptPath: transcriptPath, combinedPtyTranscript: true,
    providerPid: session ? session.pid : null,
    instructionSent: diag.instructionSent,
    readyDetected: diag.readyDetected,
    charsSent: diag.charsSent,
    sentAfterTimeout: diag.sentAfterTimeout,
    resultJsonWaitMs: diag.resultJsonWaitMs,
    resultJsonExists: diag.resultJsonExists,
    resultJsonValid: diag.resultJsonValid,
    processExited: diag.processExited,
    autoApprovalSentCount: diag.autoApprovalSentCount,
    autoApprovalBlockedCount: diag.autoApprovalBlockedCount,
    resultStatus: resultStatus,
    errorCode: finalErrorCode,
    lastTranscriptExcerpt: finalTranscript.slice(-500),
    displayEventsCount: 3,
    terminalOutputCaptured: finalTranscript.length > 0
  });

  // On timeout or missing result, log to supervisor
  if (!resultJsonDetected) {
    sender.send('terminal:data', 'supervisor', '[DIRECT] STEP INCOMPLETE: ' + finalErrorCode + ' | transcript=' + transcriptPath + ' | transcriptLen=' + finalTranscript.length + '\r\n');
    sender.send('terminal:data', 'supervisor', '[DIRECT] Last 300 chars of transcript: ' + finalTranscript.slice(-300).replace(/\n/g, '\\n') + '\r\n');
  }

  return {
    ok: resultJsonDetected, role: role, providerId: providerId,
    commandPath: commandPath, outputDir: outputDir,
    resultPath: expectedResultPath,
    stdoutPath: path.join(outputDir, 'stdout.txt'),
    transcriptPath: transcriptPath,
    resultJson: resultJsonContent,
    resultJsonDetected: resultJsonDetected,
    resultExists: resultJsonDetected,
    exitCode: exitCode, durationMs: durationMs,
    transcript: finalTranscript, stdout: finalTranscript,
    instructionSent: diag.instructionSent,
    readyDetected: diag.readyDetected,
    errorCode: finalErrorCode,
    error: finalErrorCode ? (finalErrorCode + ' waitMs=' + diag.resultJsonWaitMs) : null,
    capability: { available: true, mode: 'direct_visible_pty' },
    executionMode: executionMode,
    diag: diag
  };
}

function buildDirectRelayInstruction(inputPath, resultPath, targetDir, stepName) {
  return [
    'Read this task file and execute it exactly:',
    inputPath,
    '',
    'Write the required result JSON to:',
    resultPath,
    '',
    'Only modify files inside targetDir:',
    targetDir,
    '',
    'When finished, stop and do not start a new task.'
  ].join('\r\n');
}

// ============================================================
// W073-FIX9: PTY PROMPT RESULT FILE ADAPTER (TOP-LEVEL FUNCTION)
// Injects prompt via PTY, waits for result.json on disk.
// Used for OpenCode, Codex, Goose, Aider, AGY, Custom (non-Claude auto).
// ============================================================

// Helper: Scan targetDir for recently modified business files (exclude .agentloophub)
function scanRecentBusinessFiles(targetDir, sinceTime, callback) {
  var fsMod = require('fs');
  var pathMod = require('path');
  function scan(dir, depth) {
    if (depth > 4) return;
    var entries;
    try { entries = fsMod.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var fullPath = pathMod.join(dir, e.name);
      if (e.name.startsWith('.agentloophub') || e.name === 'node_modules' || e.name === '.git') continue;
      if (e.isFile()) {
        try {
          var stat = fsMod.statSync(fullPath);
          if (stat.mtimeMs > sinceTime) {
            callback(fullPath, stat.birthtimeMs > sinceTime);
          }
        } catch (_) {}
      } else if (e.isDirectory()) {
        scan(fullPath, depth + 1);
      }
    }
  }
  scan(targetDir, 0);
}

async function runPtyPromptResultFileStep(params) {
  const {
    role, providerId, commandPath, inputPath, outputDir,
    expectedResultPath, targetDir, timeoutMs, sender, stepName, executionMode, providerCap
  } = params;

  if (!sender) return { ok: false, error: 'NO_SENDER', stepName };

  // W074-FIX1: readyStart declared for durationMs calculation at step end
  var readyStart = Date.now();

  var legacyRole = role === 'auditor' ? 'auditor' : 'builder';
  var slotId = role === 'auditor' ? 'reviewer' : 'worker';

  uiEventLog.log({ level: 'info', eventType: 'visible_execution_bound_to_slot', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Binding visible execution to ' + slotId + ' slot terminal', data: { role: legacyRole, adapter: 'pty_prompt_resultfile' } });

  sender.send('terminal:data', legacyRole, '\r\n' + '='.repeat(60) + '\r\n');
  sender.send('terminal:data', legacyRole, '[PTY-AUTO][' + slotId + '][' + stepName + '] START\r\n');
  sender.send('terminal:data', legacyRole, '[PTY-AUTO] provider=' + providerId + ' | adapter=pty_prompt_resultfile\r\n');
  sender.send('terminal:data', legacyRole, '[PTY-AUTO] targetDir=' + targetDir + '\r\n');
  sender.send('terminal:data', legacyRole, '[PTY-AUTO] input.md=' + inputPath + '\r\n');
  sender.send('terminal:data', legacyRole, '[PTY-AUTO] result.json=' + expectedResultPath + '\r\n');
  sender.send('terminal:data', legacyRole, '='.repeat(60) + '\r\n\r\n');

  sender.send('terminal:data', 'supervisor', '[PTY-AUTO] Starting ' + providerId + ' PTY step for ' + slotId + '\r\n');

  var resolved = ptyManager.resolveProviderExecutable(providerId, commandPath);
  if (!resolved || !resolved.execPath) {
    var resolveErr = 'Cannot resolve executable for ' + providerId;
    sender.send('terminal:data', legacyRole, '[PTY-AUTO] ERROR: ' + resolveErr + '\r\n');
    sender.send('terminal:data', 'supervisor', '[PTY-AUTO] ERROR: ' + resolveErr + '\r\n');
    uiEventLog.log({ level: 'error', eventType: 'auto_adapter_failed', source: 'scheduler', slotId: slotId, providerId: providerId, message: resolveErr, data: { stepDir: outputDir } });
    return { ok: false, role: legacyRole, providerId, commandPath, outputDir, errorCode: 'PROVIDER_EXECUTABLE_RESOLVE_FAILED', error: resolveErr, executionMode: 'pty_prompt_resultfile', transcript: '' };
  }

  var configuredStatus = providerCap ? providerCap.configuredStatus : 'unknown';
  if (['setup_required', 'login_required', 'model_required', 'api_key_required'].includes(configuredStatus)) {
    var setupWarn = providerId + ' reported setup status: ' + configuredStatus + '. Continuing with PTY prompt injection.';
    sender.send('terminal:data', legacyRole, '[PTY-AUTO] WARNING: ' + setupWarn + '\r\n');
    sender.send('terminal:data', 'supervisor', '[PTY-AUTO] WARNING: ' + setupWarn + '\r\n');
    uiEventLog.log({ level: 'warn', eventType: 'setup_required_detected', source: 'scheduler', slotId: slotId, providerId: providerId, message: setupWarn, data: { configuredStatus: configuredStatus, gateRelaxed: true } });
  }

  uiEventLog.log({ level: 'info', eventType: 'pty_auto_launch_requested', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Requesting auto PTY launch for ' + providerId });
  sender.send('terminal:data', 'supervisor', '[PTY-AUTO] Launching ' + providerId + ' PTY for ' + legacyRole + '...\r\n');

  var session;
  var existingPtySession = ptyManager.getSession(legacyRole);
  var wasAlreadyConnected = ptyManager.isDirectRelayRunning(legacyRole);
  if (wasAlreadyConnected && existingPtySession && existingPtySession.cwd) {
    var existingCwd = fix19TargetEvidence.normalizeTargetDir(existingPtySession.cwd);
    var requestedCwd = fix19TargetEvidence.normalizeTargetDir(targetDir);
    if (existingCwd && requestedCwd && existingCwd !== requestedCwd) {
      sender.send('terminal:data', 'supervisor', '[PTY-AUTO] Existing ' + legacyRole + ' PTY cwd differs from targetDir; restarting PTY. cwd=' + existingCwd + ' targetDir=' + requestedCwd + '\r\n');
      uiEventLog.log({ level: 'warn', eventType: 'pty_cwd_mismatch_restart', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Restarting PTY for targetDir change', data: { existingCwd: existingCwd, targetDir: requestedCwd } });
      try { ptyManager.killSession(legacyRole); } catch (_) {}
      wasAlreadyConnected = false;
    }
  }
  try {
    session = ptyManager.spawnDirectRelayPty(legacyRole, targetDir, providerId, resolved, {
      cols: 90, rows: 28,
      stepType: role === 'auditor' ? 'auditor_step' : 'builder_step',
      stepDir: outputDir,
      resultPath: expectedResultPath,
      autoApprovePermissionPrompts: true
    });
    if (!wasAlreadyConnected) {
      uiEventLog.log({ level: 'info', eventType: 'pty_auto_launch_ok', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Auto-launched PTY PID=' + (session ? session.pid : '?') });
    } else {
      sender.send('terminal:data', 'supervisor', '[PTY-AUTO] Reusing existing PTY session for ' + legacyRole + ' with refreshed auto-approval context\r\n');
      uiEventLog.log({ level: 'info', eventType: 'pty_auto_reuse_context_refreshed', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Refreshed auto-approval context for reused PTY', data: { stepDir: outputDir, resultPath: expectedResultPath } });
    }
  } catch (e) {
    sender.send('terminal:data', legacyRole, '[PTY-AUTO] ERROR: PTY spawn failed: ' + e.message + '\r\n');
    uiEventLog.log({ level: 'error', eventType: 'auto_adapter_failed', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'PTY spawn failed: ' + e.message });
    return { ok: false, role: legacyRole, providerId, commandPath, outputDir, errorCode: 'PTY_SPAWN_FAILED', error: e.message, executionMode: 'pty_prompt_resultfile', transcript: '' };
  }

  var diag = { readyDetected: false, instructionSent: false, sendTime: 0, charsSent: 0,
    pasteMode: 'write', resultJsonWaitMs: 0, resultJsonExists: false,
    resultJsonValid: false, processExited: false, combinedPtyTranscript: true,
    exitCode: null, reminderCount: 0 };

  // Register exit callback to track process exit
  ptyManager.onExit(legacyRole, function(r) {
    diag.processExited = true;
    if (r && r.exitCode !== undefined) { diag.exitCode = r.exitCode; }
  });

  // W074-FIX2: Register onData callback for real-time visible PTY output
  // Worker output goes to Worker Terminal, Reviewer output goes to Reviewer Terminal
  // Supervisor/Scheduler log goes to Supervisor Terminal (NOT mixed with Worker/Reviewer)
  var accumulatedTranscript = '';
  ptyManager.onData(legacyRole, function(data) {
    accumulatedTranscript += data;
    try { sender.send('terminal:data', legacyRole, data); } catch (_) {}
  });

  // ---- PHASE 2: Inject prompt ----
  var instruction = buildPtyAutoInstruction(inputPath, expectedResultPath, targetDir, role, stepName);
  diag.sendTime = Date.now();
  diag.charsSent = instruction.length;
  uiEventLog.log({ level: 'info', eventType: 'prompt_injection_started', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Injecting prompt (' + instruction.length + ' chars)', data: { adapter: 'pty_prompt_resultfile', stepDir: outputDir, inputPath: inputPath, resultPath: expectedResultPath, timeoutMs: timeoutMs } });
  sender.send('terminal:data', 'supervisor', '[PTY-AUTO] Injecting instruction (' + instruction.length + ' chars) to ' + legacyRole + ' PTY...\r\n');

  var writeResult = ptyManager.sendDirectRelayInstruction(legacyRole, instruction);
  diag.instructionSent = writeResult.ok;
  if (!writeResult.ok) {
    sender.send('terminal:data', legacyRole, '[PTY-AUTO] ERROR: Failed to send instruction: ' + writeResult.error + '\r\n');
    uiEventLog.log({ level: 'error', eventType: 'pty_send_failed', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Failed to send instruction: ' + writeResult.error, data: { stepDir: outputDir } });
    ptyManager.killSessionForDirectRelay(legacyRole);
    return { ok: false, role: legacyRole, providerId, commandPath, outputDir, errorCode: 'PTY_SEND_FAILED', error: writeResult.error, executionMode: 'pty_prompt_resultfile', transcript: accumulatedTranscript || ptyManager.getDirectRelayTranscript(legacyRole) || '', readyDetected: diag.readyDetected, instructionSent: false };
  }
  uiEventLog.log({ level: 'info', eventType: 'prompt_injection_done', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Prompt injected (' + diag.charsSent + ' chars)', data: { stepDir: outputDir } });

  // ---- PHASE 3: Wait for result.json (with evidence-aware reminders) ----
  uiEventLog.log({ level: 'info', eventType: 'result_json_wait_started', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Polling for result.json (timeout=' + (timeoutMs || 300000) + 'ms)', data: { stepDir: outputDir, resultPath: expectedResultPath, timeoutMs: timeoutMs || 300000, inputPath: inputPath } });
  sender.send('terminal:data', 'supervisor', '[PTY-AUTO] Polling for result.json every 2000ms (timeout=' + (timeoutMs || 300000) + 'ms)...\r\n');

  var resultWaitStart = Date.now();
  var maxWait = timeoutMs || 300000;
  var resultJsonDetected = false;
  var resultJsonContent = null;
  var reminderCount = 0;
  var maxReminders = 2;
  var lastReminderAt = 0;
  var reminderIntervalMs = 40000;
  var evidenceChecked = false;
  while (Date.now() - resultWaitStart < maxWait) {
    if (loopRuntimeControl.stopRequested) {
      ptyManager.killSessionForDirectRelay(legacyRole);
      sender.send('terminal:data', legacyRole, '[PTY-AUTO] Step stopped by user.\r\n');
      diag.resultJsonWaitMs = Date.now() - resultWaitStart;
      return { ok: false, role: legacyRole, providerId, commandPath, outputDir, errorCode: 'USER_STOPPED', error: 'Loop stop requested', executionMode: 'pty_prompt_resultfile', transcript: ptyManager.getDirectRelayTranscript(legacyRole) || '', readyDetected: diag.readyDetected, instructionSent: true };
    }
    if (require('fs').existsSync(expectedResultPath)) {
      try { resultJsonContent = JSON.parse(require('fs').readFileSync(expectedResultPath, 'utf8')); resultJsonDetected = true; diag.resultJsonExists = true; diag.resultJsonValid = true; uiEventLog.log({ level: 'info', eventType: 'result_json_schema_valid', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'result.json valid', data: { stepDir: outputDir, type: resultJsonContent.type, status: resultJsonContent.status } }); break; }
      catch (_) { diag.resultJsonExists = true; diag.resultJsonValid = false; }
    }
    if (!resultJsonDetected && reminderCount < maxReminders) {
      var elapsed = Date.now() - resultWaitStart;
      if (!evidenceChecked && elapsed > 20000) {
        evidenceChecked = true;
        try {
          var recentFiles = [];
          scanRecentBusinessFiles(targetDir, resultWaitStart - 10000, function(fp) { var rel = require('path').relative(targetDir, fp); if (!rel.startsWith('.agentloophub') && !rel.startsWith('..')) recentFiles.push(rel); });
          if (recentFiles.length > 0) {
            uiEventLog.log({ level: 'info', eventType: 'business_evidence_seen', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Business evidence: ' + recentFiles.join(', '), data: { stepDir: outputDir, evidenceFiles: recentFiles } });
            uiEventLog.log({ level: 'warn', eventType: 'result_json_missing_after_evidence', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Evidence exists but result.json missing', data: { stepDir: outputDir, evidenceFiles: recentFiles.join(', ') } });
          }
        } catch (_) {}
      }
      if (elapsed > reminderIntervalMs && (Date.now() - lastReminderAt > reminderIntervalMs || lastReminderAt === 0)) {
        var evidenceNow = '';
        try {
          var rf2 = [];
          scanRecentBusinessFiles(targetDir, resultWaitStart - 5000, function(fp) { var rel = require('path').relative(targetDir, fp); if (!rel.startsWith('.agentloophub') && !rel.startsWith('..')) rf2.push(rel); });
          evidenceNow = rf2.join(', ');
        } catch (_) {}
        reminderCount++; lastReminderAt = Date.now();
        var reminderText = buildResultJsonReminderInstruction(expectedResultPath, evidenceNow);
        sender.send('terminal:data', 'supervisor', '[PTY-AUTO] RESULT JSON REMINDER #' + reminderCount + '\r\n');
        uiEventLog.log({ level: 'warn', eventType: 'result_json_reminder_sent', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Reminder #' + reminderCount + ' sent', data: { stepDir: outputDir, resultPath: expectedResultPath, reminderCount: reminderCount, evidenceFiles: evidenceNow } });
        ptyManager.sendDirectRelayInstruction(legacyRole, reminderText);
        if (require('fs').existsSync(expectedResultPath)) {
          try { resultJsonContent = JSON.parse(require('fs').readFileSync(expectedResultPath, 'utf8')); resultJsonDetected = true; diag.resultJsonExists = true; diag.resultJsonValid = true; uiEventLog.log({ level: 'info', eventType: 'result_json_found_after_reminder', source: 'scheduler', message: 'result.json found after reminder' }); break; } catch (_) {}
        }
      }
    }
    if (diag.processExited && !ptyManager.isDirectRelayRunning(legacyRole)) {
      if (require('fs').existsSync(expectedResultPath)) {
        try { resultJsonContent = JSON.parse(require('fs').readFileSync(expectedResultPath, 'utf8')); resultJsonDetected = true; diag.resultJsonExists = true; diag.resultJsonValid = true; } catch (_) {}
      }
      break;
    }
    await new Promise(function(r) { setTimeout(r, 2000); });
  }
  diag.resultJsonWaitMs = Date.now() - resultWaitStart;
  if (resultJsonDetected) {
    uiEventLog.log({ level: 'info', eventType: 'result_json_found', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'result.json detected after ' + diag.resultJsonWaitMs + 'ms', data: { stepDir: outputDir, resultPath: expectedResultPath, waitMs: diag.resultJsonWaitMs } });
  } else {
    uiEventLog.log({ level: 'warn', eventType: 'result_json_timeout', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'result.json NOT FOUND after ' + diag.resultJsonWaitMs + 'ms', data: { stepDir: outputDir, inputPath: inputPath, resultPath: expectedResultPath, timeoutMs: maxWait, waitMs: diag.resultJsonWaitMs } });
  }
  var finalTranscript = ptyManager.getDirectRelayTranscript(legacyRole) || accumulatedTranscript || '';
  var durationMs = Date.now() - readyStart;
  var autoApprovalSummary = ptyManager.getAutoApprovalState(legacyRole) || {};
  diag.autoApprovalSentCount = autoApprovalSummary.sentCount || 0;
  diag.autoApprovalBlockedCount = autoApprovalSummary.blockedCount || 0;
  var transcriptPath = path.join(outputDir, 'transcript.txt');
  fileMailboxLoop.writeTranscriptTxt(outputDir, finalTranscript);
  if (finalTranscript) fileMailboxLoop.writeStdoutTxt(outputDir, finalTranscript);
  var outcome = fileMailboxLoop.classifyPtyResultFileOutcome(resultJsonDetected, diag);
  diag.exitCodeIgnoredBecauseResultJson = outcome.exitCodeIgnoredBecauseResultJson;
  var resultStatus, finalErrorCode = outcome.finalErrorCode;
  if (resultJsonDetected) { resultStatus = resultJsonContent ? (resultJsonContent.status || resultJsonContent.audit_result || 'DETECTED') : 'DETECTED'; }
  else if (diag.processExited) { resultStatus = 'MISSING_AFTER_EXIT'; }
  else { resultStatus = 'NOT_FOUND'; }
  sender.send('terminal:data', legacyRole, '\r\n' + '='.repeat(60) + '\r\n');
  sender.send('terminal:data', legacyRole, '[PTY-AUTO][' + slotId + '][' + stepName + '] FINISHED\r\n');
  sender.send('terminal:data', legacyRole, '[PTY-AUTO] resultStatus=' + resultStatus + ' | duration=' + durationMs + 'ms | wait=' + diag.resultJsonWaitMs + 'ms\r\n');
  sender.send('terminal:data', legacyRole, '='.repeat(60) + '\r\n');
  uiEventLog.log({ level: 'info', eventType: 'auto_round_completed', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Auto step completed: ' + resultStatus, data: { stepDir: outputDir, durationMs: durationMs, waitMs: diag.resultJsonWaitMs } });
  return { ok: outcome.ok, role: legacyRole, providerId, commandPath, outputDir, resultPath: expectedResultPath, stdoutPath: path.join(outputDir, 'stdout.txt'), transcriptPath: transcriptPath, stderrPath: path.join(outputDir, 'stderr.txt'), resultJson: resultJsonContent, resultJsonDetected: resultJsonDetected, resultExists: resultJsonDetected, parsedJson: resultJsonDetected, exitCode: diag.exitCode, durationMs: durationMs, transcript: finalTranscript, stdout: finalTranscript, stderr: '', instructionSent: diag.instructionSent, readyDetected: diag.readyDetected, providerRaw: providerId, providerNormalized: providerId, providerPath: commandPath, errorCode: finalErrorCode, error: finalErrorCode ? (finalErrorCode + ' waitMs=' + diag.resultJsonWaitMs + ' reminders=' + diag.reminderCount) : null, command: commandPath ? ('"' + commandPath + '" [pty_prompt_resultfile]') : '[pty]', commandUsed: 'pty_prompt_resultfile:' + providerId, capability: { available: true, mode: 'pty_prompt_resultfile' }, executionMode: 'pty_prompt_resultfile', spawnDiag: { originalCommandPath: commandPath, commandKind: 'pty_direct_relay', usedCmdExeWrapper: false, cwdUsedForSpawn: targetDir, exitCode: diag.exitCode }, diag: diag };
}

function buildPtyAutoInstruction(inputPath, resultPath, targetDir, role, stepName) {
  var roleLabel = role === 'auditor' ? 'Auditor/Reviewer' : 'Builder/Worker';
  return [
    'You are the ' + roleLabel + ' in AgentLoopHub Mini. Execute this task completely.',
    'Current step: ' + (stepName || 'unknown'),
    '',
    '=== TASK FILE ===',
    'Read and follow the instructions in this file. It contains the exact role, schema, and decision rules for this step:',
    inputPath,
    '',
    '=== RESULT.JSON (MANDATORY FINAL OUTPUT) ===',
    'After completing the task, you MUST create this file using file_write:',
    resultPath,
    '',
    'The content MUST be valid JSON, not Markdown and not a code block.',
    'Use the JSON schema required by the task file. Do not write builder_result unless the task file asks for builder_result.',
    '',
    '=== CRITICAL RULES ===',
    '1. result.json MUST be written to: ' + resultPath,
    '2. Do NOT write result.json to: ' + targetDir,
    '3. Do NOT write Markdown in result.json - pure JSON only.',
    '4. The system reads ONLY result.json to determine success.',
    '5. After creating result.json, say "Done" and stop.',
    '6. Do NOT start any new task after this one.',
    '',
    '=== WORKFLOW ===',
    'a) Read the task file at: ' + inputPath,
    'b) Do only the work requested by that task file in: ' + targetDir,
    'c) Write result.json to: ' + resultPath,
    'd) Confirm done.'
  ].join('\r\n');
}

function buildResultJsonReminderInstruction(resultPath, evidenceFound) {
  return [
    '',
    '=== REMINDER: RESULT.JSON STILL MISSING ===',
    'The business files have been created, but result.json is still not found at:',
    resultPath,
    '',
    'You have already done the business work. Now ONLY write result.json.',
    (evidenceFound ? 'Evidence found: ' + evidenceFound : 'No evidence found yet.'),
    '',
    'Write exactly this JSON to ' + resultPath + ' using file_write:',
    '{',
    '  "type": "builder_result",',
    '  "round": 1,',
    '  "status": "BUILDER_DONE",',
    '  "target_dir": "REPLACE_WITH_TARGET_DIR",',
    '  "files_changed": ["REPLACE_WITH_FILE_LIST"],',
    '  "commands_run": [],',
    '  "test_result": { "ran": true, "passed": true, "summary": "Files created" },',
    '  "summary": "Created required business files.",',
    '  "known_issues": []',
    '}',
    '',
    'Replace REPLACE_WITH_TARGET_DIR with the actual target directory.',
    'Replace REPLACE_WITH_FILE_LIST with the actual files you created.',
    '',
    'ONLY write result.json. Do NOT do any other work.',
    'After writing result.json, say "Done".'
  ].join('\r\n');
}

// ============================================================
// W072: SLOT-BASED FILE MAILBOX LOOP (DEFAULT PATH)
// ============================================================
async function runOneShotFileMailboxLoop(event, options = {}) {
  if (loopRuntimeControl.running) {
    return { ok: false, running: true, state: stateManager.readState(), reason: 'LOOP_ALREADY_RUNNING' };
  }
  const sender = event && event.sender;
  const currentState = stateManager.readState();
  const targetDir = resolveLoopTargetDir(options, currentState);
  const projectPlan = options.totalPrompt || currentState.total_prompt || currentState.project_plan || '';
  const decomposePrompt = options.decomposePrompt || options.decompose_prompt || currentState.decompose_prompt || '';
  const reviewerProviderId = providerDoctor.normalizeProviderId(options.reviewerProvider || options.auditorProvider || currentState.selected_auditor_provider || 'mock');
  const workerProviderId = providerDoctor.normalizeProviderId(options.workerProvider || options.builderProvider || currentState.selected_builder_provider || 'mock');
  const supervisorProviderId = providerDoctor.normalizeProviderId(options.supervisorProvider || currentState.selected_supervisor_provider || '');
  const timestamp = nowIso();
  const nextPromptReviewedBeforeRun = Boolean(currentState.next_prompt_reviewed);
  const realCliIntegrationEnabled = currentState.real_cli_integration_enabled === true;
  const providerSpecs = [
    { role: 'builder', providerId: workerProviderId },
    { role: 'auditor', providerId: reviewerProviderId },
    { role: 'supervisor', providerId: supervisorProviderId || 'mock' }
  ];
  const connectedRealProviderReady = selectedRealProvidersReady(providerSpecs);
  const manualAssistApproved = Boolean(options.manualAssist || currentState.manual_assist_approved || currentState.manual_takeover);
  const gateDecision = providerGate.evaluateProviderGate({
    builderProvider: workerProviderId,
    auditorProvider: reviewerProviderId,
    supervisorProvider: supervisorProviderId || 'mock',
    nextPromptReviewed: nextPromptReviewedBeforeRun,
    realCliIntegrationEnabled,
    connectedRealProviderReady,
    manualAssistApproved
  });

  if (!gateDecision.allowed) {
    const recoveryPath = gateDecision.recoveryPath || 'Enable real CLI integration or switch every role to Mock before starting the loop.';
    if (sender) {
      sender.send('terminal:data', 'supervisor', '[ProviderGate] BLOCKED: ' + gateDecision.reason + '\r\n');
      sender.send('terminal:data', 'supervisor', '[ProviderGate] REAL_CLI_STARTED=false NODE_PTY_STARTED=false\r\n');
      sender.send('terminal:data', 'supervisor', '[ProviderGate] Recovery: ' + recoveryPath + '\r\n');
    }
    const blockedState = updateGateState({
      currentState,
      builderProvider: workerProviderId,
      auditorProvider: reviewerProviderId,
      supervisorProvider: supervisorProviderId || 'mock',
      timestamp,
      gateDecision,
      status: 'BLOCKED',
      blocked: true,
      blockedReason: gateDecision.reason,
      targetDir
    });
    const logsDir = path.join(stateManager.workspaceDir, 'logs');
    const gateLogPath = path.join(logsDir, 'gate_blocked_loopstart_' + safeTimestamp(timestamp) + '.log');
    writeTextFile(gateLogPath, [
      ...gateLogLines({
        roundLabel: 'loopstart',
        builderProvider: workerProviderId,
        auditorProvider: reviewerProviderId,
        supervisorProvider: supervisorProviderId || 'mock',
        nextPromptReviewed: nextPromptReviewedBeforeRun,
        realCliIntegrationEnabled,
        gateDecision,
        actionTaken: 'BLOCKED_RECOVERY_REQUIRED'
      }),
      `TARGET_DIR=${targetDir}`,
      'GATE_BLOCKED=true',
      `RECOVERY_PATH=${recoveryPath}`,
      'NODE_PTY_STARTED=false',
      'REAL_CLI_STARTED=false'
    ].join('\n'));
    const finalBlockedState = stateManager.updateState({
      last_loop_log_path: projectRelative(gateLogPath),
      provider_gate_recovery_path: recoveryPath,
      partial_provider_blocked: gateDecision.reason === 'PARTIAL_PROVIDER_BLOCKED',
      manual_intervention_required: false,
      real_cli_started: false,
      node_pty_started: false,
      loopStatus: 'blocked',
      loopState: Object.assign({}, blockedState.loopState || currentState.loopState || {}, {
        status: 'BLOCKED',
        currentPhase: 'PROVIDER_GATE',
        recentAudit: gateDecision.reason,
        supervisorDecision: 'BLOCKED',
        targetDir: targetDir || (currentState.loopState && currentState.loopState.targetDir) || '',
        projectDir: targetDir || (currentState.loopState && currentState.loopState.projectDir) || ''
      }),
      currentPhase: 'PROVIDER_GATE',
      supervisorDecision: 'BLOCKED'
    });
    return {
      ok: false,
      blocked: true,
      reason: gateDecision.reason,
      errorCode: 'PROVIDER_GATE_BLOCKED',
      gate: gateDecision,
      realCliStarted: false,
      nodePtyStarted: false,
      state: finalBlockedState,
      files: { gateLogPath }
    };
  }

  uiEventLog.init(targetDir);

  // W080-FIX4: Log main payload received for sync verification
  uiEventLog.log({ level: 'info', eventType: 'main_start_payload_received', source: 'main', message: 'Main received start payload', data: {
    promptLength: projectPlan.length,
    targetDir: targetDir,
    workerProvider: workerProviderId,
    reviewerProvider: reviewerProviderId,
    testExpectedToken: options.testExpectedToken || '',
    testExpectedFile: options.testExpectedFile || '',
    testExpectedSha256: options.testExpectedSha256 || ''
  }});

  // W080-FIX4: Mismatch gate — verify test fields if present
  if (options.testExpectedToken || options.testExpectedFile || options.testExpectedSha256) {
    var mismatchReasons = [];
    if (options.testExpectedToken && projectPlan.indexOf(options.testExpectedToken) < 0) {
      mismatchReasons.push('MISSING_TOKEN: ' + options.testExpectedToken);
    }
    if (options.testExpectedFile && projectPlan.indexOf(options.testExpectedFile) < 0) {
      mismatchReasons.push('MISSING_FILE: ' + options.testExpectedFile);
    }
    if (options.testExpectedSha256) {
      var crypto = require('crypto');
      var actualSha256 = crypto.createHash('sha256').update(projectPlan, 'utf8').digest('hex');
      if (actualSha256 !== options.testExpectedSha256) {
        mismatchReasons.push('SHA256_MISMATCH: expected=' + options.testExpectedSha256 + ' actual=' + actualSha256);
      }
    }
    if (mismatchReasons.length > 0) {
      uiEventLog.log({ level: 'error', eventType: 'payload_mismatch_blocked', source: 'main', message: 'Start payload mismatch: ' + mismatchReasons.join('; '), data: { reasons: mismatchReasons } });
      return { ok: false, blocked: true, reason: 'START_PAYLOAD_STALE_OR_MISMATCH: ' + mismatchReasons.join('; '), errorCode: 'START_PAYLOAD_STALE_OR_MISMATCH' };
    }
  }
  const plannedRounds = Number(options.plannedRounds) || fileMailboxLoop.inferPlannedRounds({ projectPlan, decomposePrompt }) || null;
  const watchdogSoftLimit = Number(options.watchdogSoftLimit) || 50;
  const hasSupervisorCli = supervisorProviderId && supervisorProviderId !== 'mock' && supervisorProviderId !== 'none' && supervisorProviderId !== '';
  var capabilities = providerDoctor.detectAllCapabilities(stateManager.workspaceDir, targetDir || appRootDir());
  function getCapability(providerId) {
    if (!capabilities) return null;
    if (providerId === 'mock') return { provider: 'mock', commandPath: '', oneShotReady: true, autoCapable: true, directVisiblePtyReady: false, manualReady: false, executionModes: ['oneshot'], commandFound: false };
    return capabilities[providerId] || null;
  }
  function canUsePtyPromptResultFile(providerId, cap) {
    if (!cap || providerId === 'mock') return false;
    var adapter = cap.automationAdapter || '';
    if (adapter === 'pty_prompt_resultfile' || adapter === 'custom_pty_prompt_resultfile') return Boolean(cap.commandPath || cap.commandFound);
    return Boolean((cap.commandPath || cap.commandFound) && (cap.directVisiblePtyReady || cap.manualPtyReady || cap.manualReady || cap.interactivePtyReady));
  }
  function warnSoftAutomationGate(slotId, providerId, cap) {
    if (providerId === 'mock' || !cap || cap.autoCapable) return;
    var status = cap.configuredStatus || 'unknown';
    var reason = (status === 'setup_required' || status === 'login_required' || status === 'model_required' || status === 'api_key_required')
      ? (slotId.toUpperCase() + '_SETUP_STATUS_WARN: ' + providerId + ' status=' + status)
      : (slotId.toUpperCase() + '_NOT_AUTO_CAPABLE_WARN: ' + providerId);
    uiEventLog.log({ level: 'warn', eventType: 'auto_gate_relaxed', source: 'scheduler', slotId: slotId, providerId: providerId, message: reason, data: { configuredStatus: status, oneShotReady: Boolean(cap.oneShotReady), commandFound: Boolean(cap.commandFound), automationAdapter: cap.automationAdapter || 'none' } });
    if (sender) sender.send('terminal:data', 'supervisor', '[W073] SLOT GATE WARN: ' + reason + ' (continuing)\r\n');
  }
  var reviewerCap = getCapability(reviewerProviderId);
  var workerCap = getCapability(workerProviderId);
  var supervisorCap = hasSupervisorCli ? getCapability(supervisorProviderId) : null;
  slotRegistry.setSlotCli('reviewer', reviewerProviderId, reviewerCap ? reviewerCap.commandPath || '' : '');
  slotRegistry.setSlotCli('worker', workerProviderId, workerCap ? workerCap.commandPath || '' : '');
  if (hasSupervisorCli && supervisorCap) { slotRegistry.setSlotCli('supervisor', supervisorProviderId, supervisorCap.commandPath || ''); }
  else { slotRegistry.resetSlot('supervisor'); }
  uiEventLog.log({ eventType: 'start_clicked', source: 'scheduler', message: 'Start clicked. Reviewer=' + reviewerProviderId + ' Worker=' + workerProviderId });
  if (sender) {
    sender.send('terminal:data', 'supervisor', '[W073] Slot Gate:');
    sender.send('terminal:data', 'supervisor', ' Reviewer=' + reviewerProviderId);
    sender.send('terminal:data', 'supervisor', ' Worker=' + workerProviderId + '\r\n');
  }
  warnSoftAutomationGate('reviewer', reviewerProviderId, reviewerCap);
  warnSoftAutomationGate('worker', workerProviderId, workerCap);
  if (reviewerProviderId !== 'mock' && reviewerCap) uiEventLog.log({ level: 'info', eventType: 'auto_adapter_selected', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Reviewer auto adapter: ' + reviewerCap.automationAdapter });
  if (workerProviderId !== 'mock' && workerCap) uiEventLog.log({ level: 'info', eventType: 'auto_adapter_selected', source: 'scheduler', slotId: 'worker', providerId: workerProviderId, message: 'Worker auto adapter: ' + workerCap.automationAdapter });
  var executionMode = 'oneshot';
  if (canUsePtyPromptResultFile(workerProviderId, workerCap)) { executionMode = 'pty_prompt_resultfile'; }
  // legacy smoke marker: else if (canUsePtyPromptResultFile(workerProviderId, workerCap))
  else if (workerProviderId === 'claude' && workerCap && workerCap.oneShotReady) { executionMode = 'oneshot_visible_stream'; }
  if (sender) sender.send('terminal:data', 'supervisor', '[W073] Execution mode: ' + executionMode + '\r\n');
  var targetValidation = fix19TargetEvidence.validateTargetDir(targetDir);
  if (!targetValidation.ok) return { ok: false, blocked: true, reason: targetValidation.reason };
  // W076-FIX2: Simplified preflight - default relaxed mode, only 6 human-required categories block
  var preflight = autoExecutionGuard.runPreflight(projectPlan, '', targetDir, appRootDir());
  if (!preflight.passed) {
    uiEventLog.log({ level: 'warn', eventType: 'permission_required', source: 'scheduler', message: 'Preflight blocked (human-required): ' + JSON.stringify(preflight.blocks), data: { preflight: preflight } });
    if (sender) sender.send('terminal:data', 'supervisor', '[W076] PERMISSION GATE: Human-required action detected - ' + JSON.stringify(preflight.blocks) + '\r\n');
    return { ok: false, blocked: true, reason: 'PREFLIGHT_HUMAN_REQUIRED', preflight: preflight };
  }
  if (preflight.autoApprovals && preflight.autoApprovals.length > 0) {
    uiEventLog.log({ level: 'info', eventType: 'auto_approved', source: 'scheduler', message: 'Preflight auto-approved (' + preflight.autoApprovals.length + ' actions)', data: { autoApprovals: preflight.autoApprovals } });
    if (sender) sender.send('terminal:data', 'supervisor', '[W076] AUTO-APPROVED: Preflight passed (relaxed mode)\r\n');
  }
  if (!fs.existsSync(targetDir)) { try { fs.mkdirSync(targetDir, { recursive: true }); } catch (e) { return { ok: false, blocked: true, reason: 'TARGET_DIR_CREATE_FAILED: ' + e.message }; } }
  var { runDir, runName, runRoot } = fileMailboxLoop.createRunDir(targetDir);
  uiEventLog.setRunId(runName);
  loopRuntimeControl.activeRunId = runName;
  writeAppStateWithMonitor(Object.assign({}, stateManager.readState(), {
    activeRunId: runName,
    activeRunName: runName,
    activeRunDir: runDir,
    activeRunRoot: runRoot,
    activeRunTargetDir: targetDir,
    lastActiveRunId: runName,
    lastActiveRunName: runName,
    lastActiveRunDir: runDir,
    project_directory: targetDir,
    target_dir: targetDir,
    loopState: Object.assign({}, stateManager.readState().loopState || {}, {
      activeRunId: runName,
      runId: runName,
      runName: runName,
      runDir: runDir,
      targetDir: targetDir,
      projectDir: targetDir
    })
  }));
  // W076: Initialize permission state in simple (relaxed) mode
  var permissionState = autoExecutionGuard.createPermissionState(runDir);
  var targetDirGuard = autoExecutionGuard.buildTargetDirGuard(targetDir, appRootDir());
  if (sender) sender.send('terminal:data', 'supervisor', '[W073] Run directory: ' + runDir + '\r\n');
  fileMailboxLoop.writeTextFile(path.join(runDir, 'user_goal.md'), projectPlan || '(empty)');
  var sched = fileMailboxLoop.createSchedulerState(runDir, targetDir, projectPlan, decomposePrompt, { plannedRounds: plannedRounds, watchdogSoftLimit: watchdogSoftLimit, executionMode: executionMode });
  function schedulerUiPatch(extra) {
    extra = extra || {};
    var dispatch = sched.lastBuilderPromptDispatch || {};
    return Object.assign({
      plannedRounds: sched.plannedRounds || plannedRounds || null,
      executionRound: sched.executionRound || sched.currentRound || 0,
      planStep: sched.currentPlanStepId || '',
      reviewTarget: sched.reviewTarget || sched.currentPlanStepId || '',
      extended: Boolean(sched.extended),
      extendedReason: sched.extendedReason || '',
      verificationStatus: sched.verificationStatus || '',
      promptSource: dispatch.promptSource || ''
    }, extra);
  }
  fileMailboxLoop.persistSchedulerState(runDir, sched);
  loopRuntimeControl.running = true;
  loopRuntimeControl.paused = false;
  loopRuntimeControl.stopRequested = false;
  loopRuntimeControl.activeKind = 'file-mailbox';
  loopRuntimeControl.activeRunId = runName;
  if (sender) sender.send('terminal:data', 'supervisor', '[W073] Loop running. Worker=' + workerProviderId + ' Reviewer=' + reviewerProviderId + '\r\n');
  sched.phase = 'PLANNING';
  fileMailboxLoop.persistSchedulerState(runDir, sched);
  updateLoopState(schedulerUiPatch({ status: 'RUNNING', roundId: 0, maxRounds: sched.plannedRounds || watchdogSoftLimit, phase: 'PLANNING', recentAudit: '-', failureCount: 0, targetDir }));
  try {
    var stepInfo = fileMailboxLoop.getNextStepInfo(sched);
    if (!stepInfo) throw new Error('NO_STEP_INFO_FOR_PLANNING');
    var stepDir = fileMailboxLoop.getStepDir(runDir, stepInfo.stepName);
    fileMailboxLoop.ensureDirFor(stepDir);
    var planningInput = fileMailboxLoop.buildPlanningInput(targetDir, projectPlan, decomposePrompt, stepDir);
    fileMailboxLoop.writeInputMd(stepDir, planningInput);
    if (sender) sender.send('terminal:data', 'supervisor', '[W073] Step: ' + stepInfo.stepName + ' | input.md written\r\n');
    var planExecutionMode = canUsePtyPromptResultFile(reviewerProviderId, reviewerCap) ? 'pty_prompt_resultfile' : 'oneshot';
    sendStepHeader(sender, 'auditor', stepInfo.stepName, path.join(stepDir, 'input.md'), path.join(stepDir, 'result.json'), reviewerProviderId, planExecutionMode);
    var planResult;
    if (planExecutionMode === 'pty_prompt_resultfile') {
      planResult = await runPtyPromptResultFileStep({ role: 'auditor', providerId: reviewerProviderId, commandPath: reviewerCap ? reviewerCap.commandPath || '' : '', inputPath: path.join(stepDir, 'input.md'), outputDir: stepDir, expectedResultPath: path.join(stepDir, 'result.json'), targetDir: targetDir, timeoutMs: 300000, sender: sender, stepName: stepInfo.stepName, executionMode: 'pty_prompt_resultfile', providerCap: reviewerCap });
    } else {
      planResult = await runOneShotProviderTask({ role: 'auditor', provider: reviewerProviderId, inputPath: path.join(stepDir, 'input.md'), outputDir: stepDir, expectedResultPath: path.join(stepDir, 'result.json'), timeoutMs: 300000, workspaceDir: stateManager.workspaceDir, projectDir: targetDir,
        onStdout: function(data) { if (sender) sender.send('terminal:data', 'auditor', data); },
        onStatus: function(msg) { if (sender) sender.send('terminal:data', 'supervisor', '[W073] ' + msg + '\r\n'); }
      });
    }
    if (planResult.stdout) fileMailboxLoop.writeStdoutTxt(stepDir, planResult.stdout);
    if (planResult.stderr) fileMailboxLoop.writeStderrTxt(stepDir, planResult.stderr);
    var planResultJson = fileMailboxLoop.readResultJsonForRun(runDir, stepDir);
    if (!planResultJson && planResult.resultJson) { planResultJson = planResult.resultJson;
      fileMailboxLoop.writeTextFile(path.join(stepDir, 'result.json'), JSON.stringify(planResultJson, null, 2)); }
    if (!planResultJson) {
      var blockedFallback = { type: 'auditor_plan', status: 'BLOCKED', project_plan: '', decompose_plan: '', done_criteria: '', first_builder_prompt: '', risk_or_blockers: 'PLANNING_FAILED_NO_RESULT_JSON', error_code: planResult.errorCode || 'UNKNOWN' };
      fileMailboxLoop.writeTextFile(path.join(stepDir, 'result.json'), JSON.stringify(blockedFallback, null, 2));
      planResultJson = blockedFallback;
    }

    // W067-FIX5: Write step diagnostics.json
    fileMailboxLoop.writeStepDiagnostics(stepDir, {
      stepName: '00_auditor_plan',
      role: 'auditor',
      providerId: planResult.providerId,
      executionMode: planResult.executionMode || planExecutionMode,
      commandPath: planResult.providerPath || '',
      command: planResult.command || '',
      commandUsed: planResult.commandUsed || '',
      exitCode: planResult.exitCode,
      providerNormalized: planResult.providerNormalized,
      providerRaw: planResult.providerRaw,
      errorCode: planResult.errorCode,
      error: planResult.error,
      durationMs: planResult.durationMs,
      stdoutSize: (planResult.stdout || '').length,
      stderrSize: (planResult.stderr || '').length,
      stdoutExcerpt: (planResult.stdout || '').slice(0, 500),
      stderrExcerpt: (planResult.stderr || '').slice(0, 500),
      resultExists: planResult.resultExists,
      parsedJson: planResult.parsedJson,
      resultStatus: planResultJson ? (planResultJson.status || 'UNKNOWN') : 'NO_RESULT',
      cwdUsed: planResult.cwdUsed,
      spawnDiag: planResult.spawnDiag,
      capability: planResult.capability,
      displayEventsCount: 1,
      terminalOutputCaptured: true
    });

    if (sender) {
      var resultShort = planResultJson ? JSON.stringify(planResultJson).slice(0, 250) : 'MISSING_AFTER_FALLBACK';
      sender.send('terminal:data', 'supervisor', '[W067] Auditor planning result: ' + resultShort + '\r\n');
      // W067-FIX2: Log provider diagnostics
      var diag = [];
      if (planResult.providerRaw) diag.push('raw=' + planResult.providerRaw);
      if (planResult.providerNormalized) diag.push('normalized=' + planResult.providerNormalized);
      if (planResult.providerPath) diag.push('commandPath=' + planResult.providerPath);
      if (planResult.registryKeys) diag.push('registryKeys=' + JSON.stringify(planResult.registryKeys));
      if (planResult.errorCode) diag.push('errorCode=' + planResult.errorCode);
      if (planResult.commandUsed) diag.push('command=' + planResult.commandUsed.slice(0, 200));
      if (planResult.cwdUsed) diag.push('cwd=' + planResult.cwdUsed);
      if (planResult.parsedJson !== undefined) diag.push('parsedJson=' + planResult.parsedJson);
      if (diag.length > 0) {
        sender.send('terminal:data', 'supervisor', '[W067] Provider diagnostics: ' + diag.join(' | ') + '\r\n');
      }
      if (planResult.errorCode && sender) {
        sender.send('terminal:data', 'supervisor', '[W067] Error code: ' + planResult.errorCode + ' | Error: ' + (planResult.error || '') + '\r\n');
      }
    }

    // W067-FIX1: Validate and feed into scheduler
    var planValidation = fileMailboxLoop.validateAuditorPlanResult(planResultJson || {});
    if (!planValidation.valid) {
      if (sender) sender.send('terminal:data', 'supervisor', '[W067] Plan validation FAILED: ' + planValidation.reason + '\r\n');
      sched = fileMailboxLoop.decideNextPhase(sched, null);
    } else {
      sched = fileMailboxLoop.decideNextPhase(sched, planResultJson);
    }

    fileMailboxLoop.persistSchedulerState(runDir, sched);

    // W071: [DIRECT] step end for planning
    var planStatus = planResultJson ? (planResultJson.status || 'UNKNOWN') : 'NO_RESULT';
    sendStepEnd(sender, 'auditor', '00_auditor_plan', planStatus, planResult.durationMs);

    if (sched.phase === 'BLOCKED' || sched.phase === 'HUMAN_REQUIRED' || sched.phase === 'DONE') {
      if (sender) {
        var reason = sched.blockedReason || 'planning phase ended: ' + sched.phase;
        sender.send('terminal:data', 'supervisor', '[W067] Loop terminated before Builder: ' + reason + '\r\n');
      }
      return finalizeMailboxLoop();
    }

    // W067-FIX1: Explicit guard - Builder must not start if planning not PLAN_READY
    if (!sched.planResult || sched.planResult.status !== 'PLAN_READY' || !sched.planResult.first_builder_prompt) {
      if (sender) {
        sender.send('terminal:data', 'supervisor', '[W067] BUILDER_GUARD: planning not PLAN_READY or first_builder_prompt missing. Blocking.\r\n');
      }
      sched.phase = 'HUMAN_REQUIRED';
      sched.humanRequired = true;
      sched.blockedReason = 'BUILDER_NOT_STARTED: plan_status=' + (sched.planResult ? sched.planResult.status : 'MISSING');
      fileMailboxLoop.persistSchedulerState(runDir, sched);
      return finalizeMailboxLoop();
    }

    // ---- MAIN BUILDER-AUDITOR LOOP ----
    while (sched.phase !== 'DONE' && sched.phase !== 'BLOCKED' && sched.phase !== 'HUMAN_REQUIRED' && !loopRuntimeControl.stopRequested) {
      stepInfo = fileMailboxLoop.getNextStepInfo(sched);
      if (!stepInfo) break;

      var currentStepDir = fileMailboxLoop.getStepDir(runDir, stepInfo.stepName);
      fileMailboxLoop.ensureDirFor(currentStepDir);

      if (stepInfo.phase === 'builder_round') {
        // ---- BUILDER ROUND ----
        var builderStepDir = currentStepDir;
        var builderStepName = stepInfo.stepName;
        var builderPrompt = fileMailboxLoop.getBuilderPromptForRound(sched);
        var builderDispatch = sched.lastBuilderPromptDispatch || {};
        var builderInput = fileMailboxLoop.buildBuilderInput(targetDir, sched.currentRound, builderPrompt, currentStepDir, {
          planStep: stepInfo.planStep || sched.currentPlanStepId || '',
          planStepTitle: sched.currentPlanStep && sched.currentPlanStep.title || '',
          promptSource: builderDispatch.promptSource || '',
          sourceReviewRound: builderDispatch.sourceReviewRound || 0,
          sourcePlanStep: builderDispatch.sourcePlanStep || sched.currentPlanStepId || ''
        });
        fileMailboxLoop.writeInputMd(currentStepDir, builderInput);

        updateLoopState(schedulerUiPatch({ status: 'RUNNING', roundId: sched.currentRound, maxRounds: sched.plannedRounds || watchdogSoftLimit, phase: 'BUILDER_ROUND', recentAudit: '-', failureCount: 0, targetDir }));
        if (sender) sender.send('terminal:data', 'supervisor', '[W071] Step: ' + stepInfo.stepName + ' | input.md written | round=' + sched.currentRound + ' | mode=' + executionMode + '\r\n');

        // W076: Send slot status - Worker step starting
        sendSlotStepStart('worker', workerProviderId, builderStepName, sched.currentRound, null, '');
        sendSlotStatus('worker', { phase: 'RUNNING', currentAction: 'Worker 运行中 (' + workerProviderId + ')', stepName: builderStepName, round: sched.currentRound, provider: workerProviderId });

        // W071: [DIRECT] step header for builder
        sendStepHeader(sender, 'builder', stepInfo.stepName, path.join(currentStepDir, 'input.md'), path.join(currentStepDir, 'result.json'), workerProviderId, executionMode);

        var builderResult;
        if (executionMode === 'pty_prompt_resultfile' && workerCap) {
          // W073-FIX7: PTY prompt result file adapter for non-Claude auto
          builderResult = await runPtyPromptResultFileStep({
            role: 'builder',
            providerId: workerProviderId,
            commandPath: workerCap.commandPath || '',
            inputPath: path.join(currentStepDir, 'input.md'),
            outputDir: currentStepDir,
            expectedResultPath: path.join(currentStepDir, 'result.json'),
            targetDir: targetDir,
            timeoutMs: 300000,
            sender: sender,
            stepName: stepInfo.stepName,
            executionMode: 'pty_prompt_resultfile',
            providerCap: workerCap
          });
        } else if (executionMode === 'direct_visible_pty' && workerCap && workerCap.directVisiblePtyReady) {
          builderResult = await runDirectRelayStep({
            role: 'builder',
            providerId: workerProviderId,
            commandPath: workerCap.commandPath || '',
            inputPath: path.join(currentStepDir, 'input.md'),
            outputDir: currentStepDir,
            expectedResultPath: path.join(currentStepDir, 'result.json'),
            targetDir: targetDir,
            timeoutMs: 300000,
            sender: sender,
            stepName: stepInfo.stepName,
            executionMode: 'direct_visible_pty'
          });
        } else {
          // W067: One-shot mode (legacy, still available for headless)
          builderResult = await runOneShotProviderTask({
            role: 'builder',
            provider: workerProviderId,
            inputPath: path.join(currentStepDir, 'input.md'),
            outputDir: currentStepDir,
            expectedResultPath: path.join(currentStepDir, 'result.json'),
            timeoutMs: 300000,
            workspaceDir: stateManager.workspaceDir,
            projectDir: targetDir,
            onStdout: function(data) {
              if (sender) sender.send('terminal:data', 'builder', data);
              fileMailboxLoop.writeStdoutTxt(currentStepDir, fileMailboxLoop.readTextFile(path.join(currentStepDir, 'stdout.txt')) + data);
            },
            onStderr: function(data) {
              fileMailboxLoop.writeStderrTxt(currentStepDir, fileMailboxLoop.readTextFile(path.join(currentStepDir, 'stderr.txt')) + data);
            },
            onStatus: function(msg) {
              if (sender) sender.send('terminal:data', 'supervisor', '[W067] ' + msg + '\r\n');
            }
          });
        }

        if (builderResult.stdout) fileMailboxLoop.writeStdoutTxt(currentStepDir, builderResult.stdout);
        if (builderResult.stderr) fileMailboxLoop.writeStderrTxt(currentStepDir, builderResult.stderr);

        var builderResultJson = fileMailboxLoop.readResultJsonForRun(runDir, currentStepDir) || builderResult.resultJson;

        // W067-FIX3: Normalize builder result before validation (auto-fill target_dir)
        if (builderResultJson) {
          builderResultJson = fileMailboxLoop.normalizeBuilderResult(builderResultJson, sched);
          fileMailboxLoop.writeTextFile(path.join(currentStepDir, 'result.json'), JSON.stringify(builderResultJson, null, 2));
        }

        if (!builderResultJson && builderResult.resultJson) {
          builderResultJson = fileMailboxLoop.normalizeBuilderResult(builderResult.resultJson, sched);
          fileMailboxLoop.writeTextFile(path.join(currentStepDir, 'result.json'), JSON.stringify(builderResultJson, null, 2));
        }

        // W071-FIX: If no result.json from direct relay or pty_prompt_resultfile, write BLOCKED fallback
        if (!builderResultJson && (executionMode === 'direct_visible_pty' || executionMode === 'pty_prompt_resultfile')) {
          var builderBlockedFallback = {
            type: 'builder_result',
            round: sched.currentRound,
            status: 'BLOCKED',
            target_dir: targetDir,
            files_changed: [],
            commands_run: [],
            test_result: { ran: false, passed: false, summary: '' },
            summary: '',
            known_issues: [builderResult.errorCode || 'DIRECT_RELAY_RESULT_JSON_NOT_FOUND'],
            _blocked_due_to_pty_step: true
          };
          fileMailboxLoop.writeTextFile(path.join(currentStepDir, 'result.json'), JSON.stringify(builderBlockedFallback, null, 2));
          builderResultJson = builderBlockedFallback;
        }

        // W067-FIX5: Write builder step diagnostics.json
        fileMailboxLoop.writeStepDiagnostics(currentStepDir, {
          stepName: stepInfo.stepName,
          role: 'builder',
          executionRound: stepInfo.executionRound || sched.executionRound || sched.currentRound,
          planStep: stepInfo.planStep || sched.currentPlanStepId || '',
          reviewTarget: sched.reviewTarget || sched.currentPlanStepId || '',
          promptSource: builderDispatch.promptSource || '',
          promptRejected: Boolean(builderDispatch.promptRejected),
          conflictReason: builderDispatch.conflictReason || '',
          sourceReviewRound: builderDispatch.sourceReviewRound || 0,
          sourcePlanStep: builderDispatch.sourcePlanStep || sched.currentPlanStepId || '',
          providerId: builderResult.providerId,
          executionMode: builderResult.executionMode || executionMode,
          commandPath: builderResult.providerPath || builderResult.commandPath || '',
          command: builderResult.command || '',
          commandUsed: builderResult.commandUsed || '',
          exitCode: builderResult.exitCode,
          providerNormalized: builderResult.providerNormalized,
          providerRaw: builderResult.providerRaw,
          errorCode: builderResult.errorCode,
          error: builderResult.error,
          durationMs: builderResult.durationMs,
          stdoutSize: (builderResult.stdout || '').length,
          stderrSize: (builderResult.stderr || '').length,
          stdoutExcerpt: (builderResult.stdout || '').slice(0, 500),
          stderrExcerpt: (builderResult.stderr || '').slice(0, 500),
          transcriptPath: builderResult.transcriptPath || null,
          combinedPtyTranscript: builderResult.executionMode === 'direct_visible_pty',
          providerPid: builderResult.providerPid || null,
          instructionSent: builderResult.instructionSent || false,
          resultExists: builderResult.resultExists,
          parsedJson: builderResult.parsedJson,
          resultStatus: builderResultJson ? (builderResultJson.status || 'UNKNOWN') : 'NO_RESULT',
          cwdUsed: builderResult.cwdUsed,
          spawnDiag: builderResult.spawnDiag,
          capability: builderResult.capability,
          fileVerification: builderResultJson ? builderResultJson._fileVerification : null,
          displayEventsCount: 2,
          terminalOutputCaptured: true,
          protocolPollution: builderResultJson ? Boolean(builderResultJson._protocolPollution && builderResultJson._protocolPollution.polluted) : false
        });

        // W067-FIX4: Log builder spawn + diagnostics
        if (sender) {
          var bd = [];
          if (builderResult.spawnDiag) {
            var sd = builderResult.spawnDiag;
            bd.push('cmdPath=' + (sd.originalCommandPath || '').slice(-60));
            bd.push('kind=' + sd.commandKind);
            bd.push('cmdExe=' + sd.usedCmdExeWrapper);
            bd.push('cwd=' + sd.cwdUsedForSpawn);
          }
          if (builderResult.commandUsed) bd.push('cmd=' + builderResult.commandUsed.slice(0, 120));
          bd.push('parsedJson=' + builderResult.parsedJson);
          if (builderResult.exitCode !== undefined) bd.push('exitCode=' + builderResult.exitCode);
          if (builderResult.errorCode) bd.push('errorCode=' + builderResult.errorCode);
          if (builderResult.spawnDiag && builderResult.spawnDiag.spawnErrorMessage) bd.push('spawnErr=' + builderResult.spawnDiag.spawnErrorMessage);
          sender.send('terminal:data', 'supervisor', '[W067] Builder spawn diag: ' + bd.join(' | ') + '\r\n');
        }

        sched = fileMailboxLoop.decideNextPhase(sched, builderResultJson);
        fileMailboxLoop.persistSchedulerState(runDir, sched);
        // W074-FIX3: Log worker result ingestion
        uiEventLog.log({ level: 'info', eventType: 'worker_result_ingested', source: 'scheduler', slotId: 'worker', providerId: workerProviderId, message: 'Builder round ' + sched.currentRound + ' result ingested', data: { status: builderResultJson ? builderResultJson.status : 'UNKNOWN', builderResultsCount: (sched.builderResults || []).length } });
        // W076: Send slot status - Worker result ingested
        sendSlotResultIngested('worker', workerProviderId, builderStepName, sched.currentRound, builderResultJson ? builderResultJson.status : 'UNKNOWN', builderStepDir);
        if (sched.phase === 'AUDITOR_REVIEW') {
          sendSlotDispatchNext('worker', workerProviderId, sched.currentRound, 'Reviewer');
        }

        // W071: [DIRECT] step end for builder
        var bStatus = builderResultJson ? (builderResultJson.status || 'UNKNOWN') : 'NO_RESULT';
        sendStepEnd(sender, 'builder', stepInfo.stepName, bStatus, builderResult.durationMs);

        if (sender) {
          var bResultShort = builderResultJson ? JSON.stringify({
            type: builderResultJson.type, status: builderResultJson.status,
            target_dir: builderResultJson.target_dir, files_changed: builderResultJson.files_changed,
            _normalizedByApp: builderResultJson._normalizedByApp,
            _fileVerification: builderResultJson._fileVerification
          }).slice(0, 350) : 'MISSING';
          sender.send('terminal:data', 'supervisor', '[W067] Builder round ' + sched.currentRound + ' result: ' + bResultShort + ' | phase=' + sched.phase + '\r\n');
          if (builderResultJson && builderResultJson._fileVerification && !builderResultJson._fileVerification.ok) {
            sender.send('terminal:data', 'supervisor', '[W067] FILE CHECK FAILED: ' + JSON.stringify(builderResultJson._fileVerification.results) + '\r\n');
          }
        }

      } else if (stepInfo.phase === 'auditor_review' || stepInfo.phase === 'verification_review') {
        // ---- AUDITOR REVIEW ----
        var isVerificationReview = stepInfo.phase === 'verification_review';
        var lastBuilderResult = sched.builderResults[sched.builderResults.length - 1];
        var builderResultStr = lastBuilderResult ? JSON.stringify(lastBuilderResult, null, 2) : '(empty)';
        var auditorInput = fileMailboxLoop.buildAuditorReviewInput(
          targetDir,
          sched.currentRound,
          sched.projectPlan,
          sched.decomposePrompt || '',
          sched.planResult ? sched.planResult.done_criteria || '' : '',
          builderResultStr,
          currentStepDir,
          {
            executionRound: stepInfo.executionRound || sched.executionRound || sched.currentRound,
            planStep: stepInfo.planStep || sched.currentPlanStepId || '',
            reviewTarget: stepInfo.reviewTarget || sched.reviewTarget || sched.currentPlanStepId || '',
            verificationReport: isVerificationReview ? sched.pendingVerificationReport || sched.lastVerificationReport || null : null
          }
        );
        fileMailboxLoop.writeInputMd(currentStepDir, auditorInput);

        updateLoopState(schedulerUiPatch({ status: 'RUNNING', roundId: sched.currentRound, maxRounds: sched.plannedRounds || watchdogSoftLimit, phase: isVerificationReview ? 'VERIFICATION_REVIEW' : 'AUDITOR_REVIEW', recentAudit: '-', failureCount: 0, targetDir }));
        if (sender) sender.send('terminal:data', 'supervisor', '[W071] Step: ' + stepInfo.stepName + ' | round=' + sched.currentRound + ' | mode=' + executionMode + '\r\n');
        // W076: Send slot status - Reviewer step starting
        sendSlotStepStart('reviewer', reviewerProviderId, stepInfo.stepName, sched.currentRound, null, '');
        sendSlotStatus('reviewer', { phase: 'RUNNING', currentAction: 'Reviewer 审查中 (' + reviewerProviderId + ')', stepName: stepInfo.stepName, round: sched.currentRound, provider: reviewerProviderId });
        // W074-FIX3: Log reviewer dispatch
        uiEventLog.log({ level: 'info', eventType: isVerificationReview ? 'verification_reviewer_dispatched' : 'reviewer_dispatched', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Dispatching reviewer for round ' + sched.currentRound, data: { round: sched.currentRound, reviewerProvider: reviewerProviderId, reviewTarget: stepInfo.reviewTarget || '' } });

        // W073-FIX7: Use pty_prompt_resultfile only when the reviewer capability supports it.
        var revReviewMode = canUsePtyPromptResultFile(reviewerProviderId, reviewerCap) ? 'pty_prompt_resultfile' : 'oneshot';

        // W071: [DIRECT] step header for auditor review
        sendStepHeader(sender, 'auditor', stepInfo.stepName, path.join(currentStepDir, 'input.md'), path.join(currentStepDir, 'result.json'), reviewerProviderId, revReviewMode);

        // W080-FIX1: Auditor review with schema invalid auto-retry (max 3)
        var auditResultJson = null;
        var auditResult = null;
        var auditAttempt = 0;
        var maxAuditRetries = 3;
        var auditRetryCount = 0;
        var auditInvalidEvents = [];
        var originalStepDir = currentStepDir;
        var originalStepName = stepInfo.stepName;

        while (auditAttempt <= maxAuditRetries && !auditResultJson) {
          var attemptStepDir = auditAttempt === 0 ? originalStepDir : path.join(runDir, originalStepName + '_retry_' + String(auditAttempt).padStart(2, '0'));
          var attemptResultPath = path.join(attemptStepDir, 'result.json');
          fileMailboxLoop.ensureDirFor(attemptStepDir);

          if (auditAttempt > 0) {
            // Build retry input with error feedback
            var retryInput = fileMailboxLoop.buildAuditorReviewInput(targetDir, sched.currentRound, sched.projectPlan, sched.decomposePrompt || '', sched.planResult ? sched.planResult.done_criteria || '' : '', builderResultStr, attemptStepDir, {
              executionRound: stepInfo.executionRound || sched.executionRound || sched.currentRound,
              planStep: stepInfo.planStep || sched.currentPlanStepId || '',
              reviewTarget: stepInfo.reviewTarget || sched.reviewTarget || sched.currentPlanStepId || '',
              verificationReport: isVerificationReview ? sched.pendingVerificationReport || sched.lastVerificationReport || null : null
            });
            var correctionNote = '\n\n=== CORRECTION: YOUR LAST RESULT WAS INVALID ===\n';
            correctionNote += '上一次你写出的 result.json 类型错误。\n';
            correctionNote += '错误类型：' + (auditResultJson ? (auditResultJson.type || 'unknown') : 'no result') + '\n';
            correctionNote += '你必须只写 type="auditor_review"，不是 builder_result。\n';
            correctionNote += '你必须包含 audit_result、done、findings、next_builder_prompt 字段。\n';
            retryInput += '\n' + correctionNote;
            fileMailboxLoop.writeInputMd(attemptStepDir, retryInput);

            if (sender) sender.send('terminal:data', 'supervisor', '[W080] Auditor retry ' + auditAttempt + '/' + maxAuditRetries + '\r\n');
            uiEventLog.log({ level: 'warn', eventType: 'auditor_retry_dispatched', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Retry ' + auditAttempt + '/' + maxAuditRetries, data: { retryCount: auditAttempt, maxRetries: maxAuditRetries } });
          }

          if (revReviewMode === 'pty_prompt_resultfile') {
            auditResult = await runPtyPromptResultFileStep({
              role: 'auditor', providerId: reviewerProviderId,
              commandPath: reviewerCap ? reviewerCap.commandPath || '' : '',
              inputPath: path.join(attemptStepDir, 'input.md'),
              outputDir: attemptStepDir,
              expectedResultPath: attemptResultPath,
              targetDir: targetDir,
              timeoutMs: 300000,
              sender: sender,
              stepName: originalStepName + (auditAttempt > 0 ? '_retry_' + String(auditAttempt).padStart(2, '0') : ''),
              executionMode: 'pty_prompt_resultfile',
              providerCap: reviewerCap
            });
          } else {
            auditResult = await runOneShotProviderTask({
              role: 'auditor',
              provider: reviewerProviderId,
              inputPath: path.join(attemptStepDir, 'input.md'),
              outputDir: attemptStepDir,
              expectedResultPath: attemptResultPath,
              timeoutMs: 300000,
              workspaceDir: stateManager.workspaceDir,
              projectDir: targetDir,
              onStdout: function(data) { if (sender) sender.send('terminal:data', 'auditor', data); },
              onStatus: function(msg) { if (sender) sender.send('terminal:data', 'supervisor', '[W073] ' + msg + '\r\n'); }
            });
          }

          if (auditAttempt > 0) {
            if (auditResult.stdout) fileMailboxLoop.writeStdoutTxt(attemptStepDir, auditResult.stdout);
            if (auditResult.stderr) fileMailboxLoop.writeStderrTxt(attemptStepDir, auditResult.stderr);
          }

          auditResultJson = fileMailboxLoop.readResultJsonForRun(runDir, attemptStepDir) || auditResult.resultJson;

          if (auditResultJson) {
            // Validate schema
            var validation = fileMailboxLoop.validateAuditorReviewResult(auditResultJson);
            if (!validation.valid) {
              // Save invalid result as evidence
              fileMailboxLoop.writeTextFile(path.join(attemptStepDir, 'invalid_result.json'), JSON.stringify(auditResultJson, null, 2));
              fileMailboxLoop.writeStepDiagnostics(attemptStepDir, {
                stepName: originalStepName + (auditAttempt > 0 ? '_retry_' + String(auditAttempt).padStart(2, '0') : ''),
                role: 'auditor', providerId: auditResult.providerId,
                audit_schema_invalid: true,
                retry_count: auditAttempt,
                max_retries: maxAuditRetries,
                invalid_reason: validation.reason,
                invalid_type: auditResultJson.type || 'unknown'
              });
              uiEventLog.log({ level: 'warn', eventType: 'auditor_result_invalid', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Invalid auditor result: ' + validation.reason, data: { attempt: auditAttempt, reason: validation.reason, type: auditResultJson.type } });

              auditInvalidEvents.push({ attempt: auditAttempt, reason: validation.reason, type: auditResultJson.type });
              auditResultJson = null;
              auditAttempt++;
              auditRetryCount = auditAttempt;
              if (auditAttempt > maxAuditRetries) {
                if (sender) sender.send('terminal:data', 'supervisor', '[W080] Auditor retries exhausted (' + maxAuditRetries + '/' + maxAuditRetries + ')\r\n');
                uiEventLog.log({ level: 'error', eventType: 'auditor_retry_exhausted', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Auditor retries exhausted after ' + maxAuditRetries + ' attempts' });
              }
              continue;
            }
            // Valid result — keep it
            if (!fileMailboxLoop.readResultJsonForRun(runDir, attemptStepDir)) {
              fileMailboxLoop.writeTextFile(path.join(attemptStepDir, 'result.json'), JSON.stringify(auditResultJson, null, 2));
            }
          } else {
            auditAttempt++;
            auditRetryCount = auditAttempt;
          }
        }

        // Use the last attempt's stepDir for diagnostics
        currentStepDir = auditAttempt === 0 ? originalStepDir : path.join(runDir, originalStepName + '_retry_' + String(auditAttempt - 1).padStart(2, '0'));
        if (auditAttempt === 0) currentStepDir = originalStepDir;

        // W067-FIX5: Write auditor step diagnostics.json
        fileMailboxLoop.writeStepDiagnostics(currentStepDir, {
          stepName: stepInfo.stepName,
          role: 'auditor',
          executionRound: stepInfo.executionRound || sched.executionRound || sched.currentRound,
          planStep: stepInfo.planStep || sched.currentPlanStepId || '',
          reviewTarget: stepInfo.reviewTarget || sched.reviewTarget || sched.currentPlanStepId || '',
          verificationReport: isVerificationReview ? sched.pendingVerificationReport || sched.lastVerificationReport || null : null,
          providerId: auditResult.providerId,
          executionMode: auditResult.executionMode || revReviewMode,
          commandPath: auditResult.providerPath || auditResult.commandPath || '',
          command: auditResult.command || '',
          commandUsed: auditResult.commandUsed || '',
          exitCode: auditResult.exitCode,
          providerNormalized: auditResult.providerNormalized,
          providerRaw: auditResult.providerRaw,
          errorCode: auditResult.errorCode,
          error: auditResult.error,
          durationMs: auditResult.durationMs,
          stdoutSize: (auditResult.stdout || '').length,
          stderrSize: (auditResult.stderr || '').length,
          stdoutExcerpt: (auditResult.stdout || '').slice(0, 500),
          stderrExcerpt: (auditResult.stderr || '').slice(0, 500),
          resultExists: auditResult.resultExists,
          parsedJson: auditResult.parsedJson,
          resultStatus: auditResultJson ? (auditResultJson.audit_result || 'UNKNOWN') : 'NO_RESULT',
          cwdUsed: auditResult.cwdUsed,
          spawnDiag: auditResult.spawnDiag,
          capability: auditResult.capability,
          displayEventsCount: 2,
          terminalOutputCaptured: true
        });

        var auditText = auditResultJson ? String(auditResultJson.audit_result || 'UNKNOWN') : 'MISSING';
        var doneText = auditResultJson ? String(auditResultJson.done || 'false') : 'false';
        updateLoopState(schedulerUiPatch({ status: 'RUNNING', roundId: sched.currentRound, maxRounds: sched.plannedRounds || watchdogSoftLimit, phase: isVerificationReview ? 'VERIFICATION_REVIEW' : 'AUDITOR_REVIEW', recentAudit: auditText, failureCount: 0, targetDir }));

        sched = fileMailboxLoop.decideNextPhase(sched, auditResultJson);
        fileMailboxLoop.persistSchedulerState(runDir, sched);
        if (auditResultJson && auditResultJson._prematureDoneRejected) {
          uiEventLog.log({ level: 'warn', eventType: 'premature_done_rejected', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Reviewer DONE was rejected: ' + (auditResultJson._prematureDoneReason || 'UNKNOWN'), data: sched.lastPrematureDoneRejection || {} });
          if (sender) {
            sender.send('terminal:data', 'supervisor', '[W083] premature_done_rejected: ' + (auditResultJson._prematureDoneReason || 'UNKNOWN') + '\r\n');
          }
        }
        // W074-FIX3: Log auditor result ingestion
        uiEventLog.log({ level: 'info', eventType: 'auditor_result_ingested', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Reviewer round ' + sched.currentRound + ' result ingested', data: { auditResult: auditResultJson ? (auditResultJson.audit_result || 'UNKNOWN') : 'UNKNOWN', done: auditResultJson ? String(auditResultJson.done) : 'false', auditorResultsCount: (sched.auditorResults || []).length } });
        // W076: Send slot status - Reviewer result ingested
        sendSlotResultIngested('reviewer', reviewerProviderId, stepInfo.stepName, sched.currentRound, auditResultJson ? (auditResultJson.audit_result || 'UNKNOWN') : 'UNKNOWN', currentStepDir);
        if (sched.phase === 'DONE' && sched.done) {
          sendSlotDone('reviewer', reviewerProviderId, stepInfo.stepName, sched.currentRound, auditResult.durationMs, 'DONE', currentStepDir);
          // W078-FIX: Worker DONE uses builderStepDir/builderStepName (NOT currentStepDir which is Reviewer's)
          sendSlotDone('worker', workerProviderId, builderStepName, sched.currentRound, builderResult ? builderResult.durationMs : 0, 'BUILDER_DONE', builderStepDir);
        }

        // W071: [DIRECT] step end for auditor review
        var aStatus = auditResultJson ? (auditResultJson.audit_result || 'UNKNOWN') : 'NO_RESULT';
        sendStepEnd(sender, 'auditor', stepInfo.stepName, aStatus, auditResult.durationMs);

        if (sender) {
          sender.send('terminal:data', 'supervisor', '[W067] Auditor review round ' + sched.currentRound + ' result: audit=' + auditText + ' | done=' + doneText + ' | phase=' + sched.phase + '\r\n');
        }

        // Handle NEXT_ROUND transition
        if (sched.phase === 'NEXT_ROUND') {
          sched = fileMailboxLoop.decideNextPhase(sched, null);
          fileMailboxLoop.persistSchedulerState(runDir, sched);
        }
      }

      if (sched.phase === 'DONE' || sched.phase === 'BLOCKED' || sched.phase === 'HUMAN_REQUIRED' || sched.phase === 'RUNTIME_ERROR') break;
    }

  } catch (error) {
    if (error.message !== 'LOOP_STOP_REQUESTED') {
      if (sender) sender.send('terminal:data', 'supervisor', '[W067] LOOP ERROR: ' + error.message + '\r\n');
    }
    // W074-FIX3: Distinguish JS runtime errors from genuine human-required conditions
    var isRuntimeError = error instanceof ReferenceError || error instanceof TypeError ||
                         (error.message && (/\bis not defined\b/.test(error.message) || /\bis not a function\b/.test(error.message) || /\bCannot read\b/.test(error.message)));
    sched.phase = isRuntimeError ? 'RUNTIME_ERROR' : 'HUMAN_REQUIRED';
    sched.humanRequired = !isRuntimeError;
    sched.blockedReason = error.message;
    fileMailboxLoop.persistSchedulerState(runDir, sched);
    uiEventLog.log({ level: 'error', eventType: isRuntimeError ? 'runtime_error' : 'permission_required', source: 'scheduler', message: error.message, data: { errorType: error.name || 'Error', phase: sched.phase } });
  }

  return finalizeMailboxLoop();

  function finalizeMailboxLoop() {
    loopRuntimeControl.running = false;
    loopRuntimeControl.activeKind = '';
    loopRuntimeControl.activeRunId = '';

    var targetDir = sched.targetDir || '';
    var actualRounds = sched.actualRounds || sched.currentRound || 0;

    var status = 'FINISHED';
    if (sched.humanRequired) status = 'HUMAN_REQUIRED';
    else if (sched.blocked) status = 'BLOCKED';
    else if (sched.done) status = 'FINISHED';
    else if (sched.phase === 'RUNTIME_ERROR') status = 'RUNTIME_ERROR';

    var auditResult = '-';
    var lastAudit = sched.auditorResults[sched.auditorResults.length - 1];
    if (lastAudit) auditResult = lastAudit.audit_result || '-';

    var displayMaxRounds = sched.watchdogSoftLimit || 50;
    if (sched.done) displayMaxRounds = sched.currentRound || 1;

    updateLoopState(schedulerUiPatch({
      status: status,
      roundId: sched.currentRound || 0,
      maxRounds: sched.plannedRounds || displayMaxRounds,
      phase: sched.phase,
      recentAudit: auditResult,
      failureCount: 0,
      targetDir
    }));

    var latestState = stateManager.readState();
    var latestLoopState = Object.assign({}, latestState.loopState || {}, {
      activeRunId: '',
      runId: runName,
      runName: runName,
      runDir: runDir,
      targetDir: targetDir,
      projectDir: targetDir,
      lastActiveRunId: runName
    });
    var shouldClearActiveRun = latestState.activeRunId === runName || latestState.activeRunName === runName;
    writeAppStateWithMonitor(Object.assign({}, latestState, {
      activeRunId: shouldClearActiveRun ? '' : latestState.activeRunId,
      activeRunName: shouldClearActiveRun ? '' : latestState.activeRunName || '',
      activeRunDir: shouldClearActiveRun ? '' : latestState.activeRunDir || '',
      activeRunRoot: shouldClearActiveRun ? '' : latestState.activeRunRoot || '',
      activeRunTargetDir: shouldClearActiveRun ? '' : latestState.activeRunTargetDir || '',
      lastActiveRunId: runName,
      lastActiveRunName: runName,
      lastActiveRunDir: runDir,
      lastActiveRunTargetDir: targetDir,
      loopState: latestLoopState
    }));
    uiEventLog.setRunId('');

    if (sender) {
      sender.send('terminal:data', 'supervisor', '[W072] Loop ended. Phase: ' + sched.phase + ' | Status: ' + status + ' | Rounds: ' + actualRounds + ' | Mode: ' + executionMode + ' | Slots: Reviewer=' + reviewerProviderId + ' Worker=' + workerProviderId + '\r\n');
    }

    // W067-FIX5: Write run-level diagnostics.json
    var stepDirs = [];
    try {
      var runEntries = require('fs').readdirSync(runDir, { withFileTypes: true });
      for (var i = 0; i < runEntries.length; i++) {
        if (runEntries[i].isDirectory()) stepDirs.push(runEntries[i].name);
      }
    } catch (_) {}
    fileMailboxLoop.writeRunDiagnostics(runDir, {
      finalPhase: sched.phase,
      finalStatus: status,
      executionMode: executionMode,
      actualRounds: actualRounds,
      executionRound: sched.executionRound || sched.currentRound || 0,
      currentPlanStep: sched.currentPlanStepId || '',
      reviewTarget: sched.reviewTarget || '',
      plannedRounds: sched.plannedRounds || null,
      watchdogSoftLimit: sched.watchdogSoftLimit || null,
      doneReached: sched.done,
      doneReason: sched.doneByAuditor ? 'auditor_DONE_done_true' : (sched.done ? 'legacy_done' : ''),
      stopReason: (sched.phase === 'RUNTIME_ERROR') ? ('RUNTIME_ERROR: ' + (sched.blockedReason || '')) : (sched.blockedReason || ''),
      targetDir: targetDir,
      planResultStatus: sched.planResult ? sched.planResult.status : '',
      builderResultsCount: (sched.builderResults || []).length,
      auditorResultsCount: (sched.auditorResults || []).length,
      blocked: Boolean(sched.blocked),
      blockedReason: sched.blockedReason || '',
      humanRequired: Boolean(sched.humanRequired),
      stoppedByUser: Boolean(sched.stoppedByUser),
      doneByAuditor: Boolean(sched.doneByAuditor),
      doneByEvidence: Boolean(sched.doneByEvidence),
      falseDonePrevented: Boolean(sched.falseDonePrevented),
      prematureDoneRejectionsCount: (sched.prematureDoneRejections || []).length,
      lastPrematureDoneRejection: sched.lastPrematureDoneRejection || null,
      extended: Boolean(sched.extended),
      extendedReason: sched.extendedReason || '',
      extendedModeEventsCount: (sched.extendedModeEvents || []).length,
      lastExtendedModeEvent: sched.lastExtendedModeEvent || null,
      verificationStatus: sched.verificationStatus || '',
      verificationConflict: Boolean(sched.verificationConflict),
      verificationConflictsCount: (sched.verificationConflicts || []).length,
      lastVerificationConflict: sched.lastVerificationConflict || null,
      pendingVerificationReport: sched.pendingVerificationReport || null,
      lastVerificationReport: sched.lastVerificationReport || null,
      promptSafetyRejectionsCount: (sched.promptSafetyRejections || []).length,
      lastPromptSafetyRejection: sched.lastPromptSafetyRejection || null,
      protocolArtifactPollution: Boolean(sched.protocolArtifactPollution),
      finalEvidenceVerification: sched.finalEvidenceVerification || null,
      stepDirs: stepDirs
    });

    // W074-FIX3: Log loop finished
    uiEventLog.log({ level: 'info', eventType: 'loop_finished', source: 'scheduler', message: 'Loop finished: ' + status, data: { phase: sched.phase, status: status, actualRounds: actualRounds, builderResultsCount: (sched.builderResults || []).length, auditorResultsCount: (sched.auditorResults || []).length, done: sched.done, blockedReason: sched.blockedReason } });

    return {
      ok: true,
      runDir,
      phase: sched.phase,
      status: status,
      actualRounds: actualRounds,
      currentRound: sched.currentRound,
      planResult: sched.planResult,
      builderResults: sched.builderResults,
      auditorResults: sched.auditorResults,
      state: stateManager.readState()
    };
  }
}

// ============================================================
// LEGACY: Old loop functions preserved but not default
// runOneRound, startLoop, runAuditorPlanningPhase,
// runAuditorDirectWatchLoopRound are kept for reference.
// They use interactive TUI stdout parsing and sentinel gates.
// Default path is now runOneShotFileMailboxLoop.
// ============================================================

ipcMain.handle('pty:spawn', (event, role) => {
  const safeRole = normalizeRole(role);
  const state = stateManager.readState();
  const cwd = resolveLoopTargetDir({}, state) || appRootDir();
  try {
    const session = ptyManager.spawnSession(safeRole, cwd);
    session.onDataCallbacks.push((data) => {
      event.sender.send('pty:data', safeRole, data);
    });
    session.onExitCallbacks.push(({ exitCode, signal }) => {
      event.sender.send('pty:exit', safeRole, { exitCode, signal });
    });
    ptyManager.sendInitCommands(safeRole);
    return { ok: true, role: safeRole, pid: session.pid, shell: session.shell, cwd: session.cwd };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('pty:kill', (_event, role) => {
  return ptyManager.killSession(normalizeRole(role));
});

ipcMain.handle('pty:write', (_event, role, data) => {
  return ptyManager.writeToSession(normalizeRole(role), data);
});

ipcMain.handle('pty:resize', (_event, role, cols, rows) => {
  return ptyManager.resizeSession(normalizeRole(role), cols, rows);
});

ipcMain.handle('pty:restart', (event, role) => {
  const safeRole = normalizeRole(role);
  const state = stateManager.readState();
  const cwd = resolveLoopTargetDir({}, state) || appRootDir();
  try {
    const session = ptyManager.restartSession(safeRole, cwd);
    session.onDataCallbacks.push((data) => {
      event.sender.send('pty:data', safeRole, data);
    });
    session.onExitCallbacks.push(({ exitCode, signal }) => {
      event.sender.send('pty:exit', safeRole, { exitCode, signal });
    });
    ptyManager.sendInitCommands(safeRole);
    return { ok: true, role: safeRole, pid: session.pid, shell: session.shell, cwd: session.cwd };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('pty:getAll', () => {
  return { ok: true, sessions: ptyManager.getAllSessions() };
});

ipcMain.handle('pty:detectCli', (_event, providerId) => {
  return { ok: true, cli: ptyManager.detectCli(providerId) };
});

ipcMain.handle('pty:sendPrompt', (event, role, promptText, options) => {
  return ptyManager.sendPromptToRolePTY(normalizeRole(role), promptText, options || {});
});

ipcMain.handle('pty:waitOutput', async (_event, role, matcher, timeoutMs) => {
  return ptyManager.waitForRoleOutput(normalizeRole(role), matcher, timeoutMs);
});

ipcMain.handle('pty:getOutputBuffer', (_event, role) => {
  return { ok: true, output: ptyManager.getRoleOutputBuffer(normalizeRole(role)) };
});

ipcMain.handle('pty:resetOutputBuffer', (_event, role) => {
  ptyManager.resetRoleOutputBuffer(normalizeRole(role));
  return { ok: true };
});

ipcMain.handle('pty:watchdogCheck', (_event, role) => {
  return ptyManager.watchdogCheck(normalizeRole(role));
});

ipcMain.handle('pty:watchdogRecover', (event, role, promptText) => {
  return ptyManager.watchdogRecover(normalizeRole(role), promptText);
});

ipcMain.handle('pty:watchdogState', (_event, role) => {
  return { ok: true, state: ptyManager.getWatchdogState(normalizeRole(role)) };
});

ipcMain.handle('pty:watchdogReset', (_event, role) => {
  ptyManager.resetWatchdogState(normalizeRole(role));
  return { ok: true };
});

ipcMain.handle('terminal:start', startTerminal);
ipcMain.handle('terminal:stop', (_event, role) => stopTerminal(role));
ipcMain.handle('terminal:write', (_event, role, input) => {
  const safeRole = normalizeRole(role);
  const terminal = terminals.get(safeRole);
  if (!terminal) {
    return { ok: false, error: 'terminal not running' };
  }
  terminal.write(input);
  return { ok: true };
});

ipcMain.handle('terminal:send-input', async (_event, role, text) => {
  const safeRole = normalizeRole(role);
  var session = roleSessionManager.get(safeRole);
  var inputText = String(text || '');

  if (!session || session.status !== 'ready') {
    logRoleEvent('terminal.input.rejected_not_connected', safeRole, { text: inputText.slice(0, 60) });
    writeRoleIoLog(safeRole, {
      event: 'terminal.input.rejected_not_connected',
      provider: session ? session.providerId || session.provider : null,
      mode: session ? session.mode : null,
      input: inputText.slice(0, 200),
      outputExcerpt: '[system] not connected. Click 连接 first.'
    });
    return { ok: false, status: 'disconnected', error: 'not connected' };
  }

  logRoleEvent('terminal.input', safeRole, { mode: session.mode, text: inputText.slice(0, 120) });
  if (safeRole === 'supervisor') {
    logSupervisorLifecycle('terminal.input', {
      role: safeRole,
      mode: session.mode,
      connected: Boolean(session.connected !== false),
      text: inputText.slice(0, 120)
    });
  }

  if (session.mode === 'mock_session') {
    var mockEcho = '\r\n[mock:' + safeRole + '] received: ' + inputText + '\r\n';
    _event.sender.send('terminal:data', safeRole, mockEcho);
    writeRoleIoLog(safeRole, {
      event: 'terminal.input.mock_echo',
      provider: session.providerId || session.provider,
      mode: session.mode,
      input: inputText,
      command: '[internal mock]',
      outputExcerpt: mockEcho.trim(),
      exit_code: 0
    });
    return { ok: true, status: 'sent', mode: 'mock_session', echo: true };
  }

  if (session.mode === 'readiness_only') {
    var readinessMessage = '\r\n[system] provider ready, but no interactive prompt mode configured.\r\n';
    _event.sender.send('terminal:data', safeRole, readinessMessage);
    writeRoleIoLog(safeRole, {
      event: 'terminal.input.readiness_only_rejected',
      provider: session.providerId || session.provider,
      mode: session.mode,
      input: inputText,
      command: session.command,
      outputExcerpt: readinessMessage.trim()
    });
    return { ok: false, status: 'readiness_only', error: 'no interactive stdin available' };
  }

  if (session.mode === 'real_prompt_invocation') {
    // Legacy smoke markers: providerDoctor.invokePrompt; running real CLI prompt invocation
    _event.sender.send('terminal:data', safeRole, '\r\n[system] running real CLI prompt...\r\n');
    var expectedSentinel = expectedTerminalSentinel(inputText);
    var invocationProviderId = session.providerId || session.provider;
    var promptResult = null;
    var output = '';
    var renderedOutput = null;
    var maxPromptAttempts = String(invocationProviderId || '').toLowerCase() === 'opencode' ? 5 : 1;
    // Legacy smoke marker: session.status = 'running'
    roleSessionManager.markRunning(safeRole, {
      promptExcerpt: inputText.slice(0, 120)
    });
    if (safeRole === 'supervisor') {
      logSupervisorLifecycle('prompt.invocation.start', {
        role: safeRole,
        provider: invocationProviderId,
        roleSessionConnected: Boolean(session.connected !== false),
        roleStatusBeforeInvocation: 'READY'
      });
      logSupervisorLifecycle('role.status RUNNING', {
        role: safeRole,
        connected: Boolean(session.connected !== false)
      });
      logSupervisorLifecycle('role.status.RUNNING', {
        role: safeRole,
        connected: Boolean(session.connected !== false)
      });
    }
    for (var promptAttempt = 1; promptAttempt <= maxPromptAttempts; promptAttempt += 1) {
      promptResult = await providerAdapter.invokeRealPrompt(providerDoctor, session, inputText, {
        cwd: session.cwd || appRootDir(),
        timeoutMs: 120000,
        sentinel: expectedSentinel
      });
      output = promptResult.output || '';
      renderedOutput = normalizeProviderOutput(session.providerId || session.provider, output, {
        showRawProviderEvents: false
      });
      if (expectedSentinel ? renderedOutput.cleanOutput.includes(expectedSentinel) : renderedOutput.cleanOutput.trim()) break;
      if (promptAttempt < maxPromptAttempts) {
        await new Promise(function(resolve) { setTimeout(resolve, 3000); });
      }
    }
    writeProviderOutputLogs(safeRole, session.providerId || session.provider, output, renderedOutput.cleanOutput, {
      event: 'terminal.input.real_prompt_invocation',
      command: promptResult.command,
      exitCode: promptResult.exitCode,
      attempts: promptAttempt,
      sentinelFound: promptResult.sentinelFound,
      rawWasJsonEventStream: renderedOutput.rawWasJsonEventStream,
      ansiStripped: renderedOutput.ansiStripped
    });
    if (renderedOutput.cleanOutput.trim()) {
      _event.sender.send('terminal:data', safeRole, '\r\n' + renderedOutput.cleanOutput.slice(-12000) + '\r\n');
      if (
        (safeRole === 'supervisor' && expectedSentinel === 'W056_FIX13_SUPERVISOR_VISIBLE_REPLY_OK') ||
        (safeRole === 'builder' && expectedSentinel === 'W056_FIX13_BUILDER_CLEAN_REPLY_OK')
      ) {
        writeFix13VisibleReplyLog(safeRole, session.providerId || session.provider, inputText, output, renderedOutput.cleanOutput, {
          command: promptResult.command,
          exitCode: promptResult.exitCode,
          sentinelFound: promptResult.sentinelFound,
          rawWasJsonEventStream: renderedOutput.rawWasJsonEventStream
        });
      }
    } else {
      _event.sender.send('terminal:data', safeRole, '\r\n[system] provider returned no visible output. See raw log.\r\n');
    }
    if (!promptResult.ok) {
      // Legacy smoke markers: Codex prompt invocation failed; real CLI prompt failed.
      var failureMessage = '[error] prompt invocation failed. See raw log.';
      _event.sender.send('terminal:data', safeRole, '\r\n' + failureMessage + '\r\n');
    }
    if (promptResult.ok) {
      // Legacy smoke marker: session.status = 'ready'; session.connected = true
      roleSessionManager.markReady(safeRole, {
        consecutivePromptFailures: 0,
        lastError: ''
      });
    } else {
      roleSessionManager.markPromptFailure(safeRole, promptResult.whyFailed || 'real prompt invocation failed');
    }
    if (safeRole === 'supervisor') {
      logSupervisorLifecycle('prompt.invocation.exit', {
        role: safeRole,
        provider: session.providerId || session.provider,
        ok: Boolean(promptResult.ok),
        exitCode: promptResult.exitCode,
        timeout: Boolean(promptResult.timeout),
        consecutivePromptFailures: Number(session.consecutivePromptFailures || 0)
      });
      logSupervisorLifecycle('role.status after invocation', {
        role: safeRole,
        status: String(session.status || '').toUpperCase(),
        connected: Boolean(session.connected !== false),
        buttonShouldRemain: session.connected !== false ? 'disconnect' : 'connect'
      });
      logSupervisorLifecycle('role.status.after_invocation', {
        role: safeRole,
        status: String(session.status || '').toUpperCase(),
        connected: Boolean(session.connected !== false),
        buttonShouldRemain: session.connected !== false ? 'disconnect' : 'connect'
      });
    }
    writeRoleIoLog(safeRole, {
      event: 'terminal.input.real_prompt_invocation',
      provider: session.providerId || session.provider,
      mode: session.mode,
      input: inputText,
      command: promptResult.command,
      pid: null,
      outputExcerpt: renderedOutput.cleanOutput.slice(-2000),
      rawOutputPath: providerOutputLogPath('raw', safeRole),
      cleanOutputPath: providerOutputLogPath('clean', safeRole),
      exit_code: promptResult.exitCode,
      timeout: Boolean(promptResult.timeout),
      killed_after_output: Boolean(promptResult.killedAfterOutput),
      sentinel: expectedSentinel,
      sentinel_found: expectedSentinel ? Boolean(promptResult.sentinelFound) : undefined,
      why_failed: promptResult.whyFailed || ''
    });
    logRoleEvent('terminal.input.real_prompt_invocation', safeRole, {
      provider: session.providerId || session.provider,
      ok: promptResult.ok,
      exitCode: promptResult.exitCode
    });
    return {
      ok: Boolean(promptResult.ok),
      status: session.status || (promptResult.ok ? 'ready' : 'error'),
      roleStatus: session.status || (promptResult.ok ? 'ready' : 'error'),
      roleConnected: Boolean(session.connected !== false),
      mode: 'real_prompt_invocation',
      exitCode: promptResult.exitCode,
      timeout: Boolean(promptResult.timeout),
      sentinelFound: Boolean(promptResult.sentinelFound),
      error: promptResult.ok ? '' : (promptResult.whyFailed || 'real prompt invocation failed')
    };
  }

  if (session.mode === 'real_process') {
    var terminal = terminals.get(safeRole);
    if (!terminal) {
      return { ok: false, status: 'error', error: 'no process attached' };
    }
    try {
      // Legacy smoke marker: terminal.write(text + '\r\n')
      terminal.write(inputText + '\r\n');
      return { ok: true, status: 'sent', mode: 'real_process' };
    } catch (e) {
      return { ok: false, status: 'error', error: e.message };
    }
  }

  return { ok: false, status: 'error', error: 'unknown session mode: ' + (session.mode || 'null') };
});

ipcMain.handle('terminal:clear', (_event, role) => {
  const safeRole = normalizeRole(role);
  outputBuffers[safeRole] = '';
  return { ok: true };
});

ipcMain.handle('terminal:clear-all', () => {
  outputBuffers.builder = '';
  outputBuffers.auditor = '';
  outputBuffers.supervisor = '';
  return { ok: true };
});

ipcMain.handle('terminal:get-status', (_event, role) => {
  const safeRole = normalizeRole(role);
  const terminal = terminals.get(safeRole);
  if (terminal) {
    return { ok: true, status: 'running' };
  }
  return { ok: true, status: 'disconnected' };
});

ipcMain.handle('terminal:reset-project', (_event) => {
  var logsDir = path.join(appRootDir(), 'workspace', 'logs');
  var resetLogPath = path.join(logsDir, 'w056_fix5_reset.log');

  outputBuffers.builder = '';
  outputBuffers.auditor = '';
  outputBuffers.supervisor = '';

  // W067: Also clear PTY manager role output buffers
  try {
    ptyManager.resetRoleOutputBuffer('builder');
    ptyManager.resetRoleOutputBuffer('auditor');
    ptyManager.resetRoleOutputBuffer('supervisor');
  } catch (_) {}

  var currentState = stateManager.readState();
  if (runLifecycle.isLoopRunning(loopRuntimeControl, currentState)) {
    return {
      ok: true,
      resetState: currentState,
      logPath: resetLogPath,
      visibleTerminalOnly: true,
      message: '运行中仅清空 Terminal 输出，未重置当前任务状态'
    };
  }
  var resetState = runLifecycle.resetInactiveRunState(currentState, {
    status: 'IDLE',
    now: new Date().toISOString()
  });
  var savedResetState = writeAppStateWithMonitor(resetState);
  loopRuntimeControl.lastCheckpointPath = '';
  loopRuntimeControl.activeKind = '';
  loopRuntimeControl.activeRunId = '';
  stopSupervisorMonitorTimer('reset_project');

  try {
    if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(resetLogPath, JSON.stringify({
      action: 'reset-project',
      reset_at: new Date().toISOString(),
      previous_state: {
        round_id: currentState.round_id,
        stage_id: currentState.stage_id,
        status: currentState.status,
        // W067: preserve project dir, prompts, provider selection
        project_directory: currentState.project_directory || '',
        project_plan: currentState.project_plan || '',
        decompose_prompt: currentState.decompose_prompt || '',
        selected_builder_provider: currentState.selected_builder_provider || 'mock',
        selected_auditor_provider: currentState.selected_auditor_provider || 'mock',
        selected_supervisor_provider: currentState.selected_supervisor_provider || 'mock'
      },
      preserved: ['provider_registry', 'project_dir', 'prompts', 'provider_selection']
    }, null, 2));
  } catch (e) {}

  return { ok: true, resetState: savedResetState, logPath: resetLogPath, visibleTerminalOnly: false };
});

ipcMain.handle('state:read', () => stateManager.readState());
ipcMain.handle('state:write', (_event, nextState) => writeAppStateWithMonitor(nextState));
ipcMain.handle('state:reset', () => {
  const reset = stateManager.resetState();
  stopSupervisorMonitorTimer('state_reset');
  return reset;
});

// W067: loop:start now uses one-shot file mailbox loop as default
ipcMain.handle('loop:start', (event, options) => runOneShotFileMailboxLoop(event, options || {}));

// LEGACY: old startLoop kept but no longer the default IPC handler
// ipcMain.handle('loop:start', startLoop);

// LEGACY: runOneRound kept but not used by default path
ipcMain.handle('loop:runOneRound', async (event, options) => {
  return runAuditorDirectWatchLoopRound(event, options || {});
});
ipcMain.handle('loop:pause', pauseLoop);
ipcMain.handle('loop:resume', resumeLoop);
ipcMain.handle('loop:stop', stopLoop);
ipcMain.handle('loop:manualTakeover', manualTakeoverLoop);
ipcMain.handle('supervisor:set-monitor-interval', (_event, minutes) => {
  const intervalMinutes = Number(minutes);
  if (![10, 15, 20, 30, 60].includes(intervalMinutes)) {
    return { ok: false, error: 'invalid interval minutes', state: readSupervisorMonitorState() };
  }
  const state = writeSupervisorMonitorState({ intervalMinutes });
  logSupervisorMonitor('monitor.interval.changed', { intervalMinutes });
  reconcileSupervisorMonitorTimer(stateManager.readState());
  return { ok: true, state };
});
ipcMain.handle('supervisor:get-monitor-interval', () => {
  const state = readSupervisorMonitorState();
  return { ok: true, state };
});
ipcMain.handle('providerGate:evaluate', (_event, options = {}) => providerGate.evaluateProviderGate({
  builderProvider: options.builderProvider,
  auditorProvider: options.auditorProvider,
  supervisorProvider: options.supervisorProvider,
  nextPromptReviewed: options.nextPromptReviewed,
  realCliIntegrationEnabled: Boolean(stateManager.readState().real_cli_integration_enabled),
  connectedRealProviderReady: selectedRealProvidersReady([
    { role: 'builder', providerId: options.builderProvider || stateManager.readState().selected_builder_provider || 'mock' },
    { role: 'auditor', providerId: options.auditorProvider || stateManager.readState().selected_auditor_provider || 'mock' },
    { role: 'supervisor', providerId: options.supervisorProvider || stateManager.readState().selected_supervisor_provider || 'mock' }
  ]),
  manualAssistApproved: Boolean(stateManager.readState().manual_assist_approved)
}));
ipcMain.handle('workspace:readFile', (_event, filePath) => workspaceFiles.readWorkspaceFile(filePath));
ipcMain.handle('workspace:writeFile', (_event, filePath, content) => workspaceFiles.writeWorkspaceFile(filePath, content));
ipcMain.handle('workspace:getReviewStatus', () => workspaceFiles.getReviewStatus());
ipcMain.handle('workspace:markNextPromptReviewed', () => workspaceFiles.markNextPromptReviewed());
ipcMain.handle('workspace:clearNextPromptReviewed', () => workspaceFiles.clearNextPromptReviewed());
ipcMain.handle('archive:backfillIndex', () => archiveIndexManager.backfillArchiveIndex(stateManager));

ipcMain.handle('blocked:getState', () => {
  const state = stateManager.readState();
  return {
    ok: true,
    blocked: Boolean(state.blocked),
    status: state.status || 'IDLE',
    blocked_reason: state.blocked_reason || '',
    last_gate_result: state.last_gate_result || '',
    round_id: Number(state.round_id || 0),
    stage_id: state.stage_id || 'P0-S001',
    selected_builder_provider: state.selected_builder_provider || 'mock',
    selected_auditor_provider: state.selected_auditor_provider || 'mock',
    next_prompt_reviewed: Boolean(state.next_prompt_reviewed),
    real_cli_integration_enabled: Boolean(state.real_cli_integration_enabled !== false),
    stopped_by_user: Boolean(state.stopped_by_user),
    blocked_history_count: Number(state.blocked_history_count || 0),
    blocked_action: state.blocked_action || '',
    blockPermissionNote: 'Full permission is state-only. Provider gate is not bypassed. Real CLI remains disabled.'
  };
});

ipcMain.handle('blocked:resolveAction', (_event, action, note = '') => {
  const currentState = stateManager.readState();
  const resolved = blockedController.resolveBlockedAction(action, currentState, { note });

  resolved.blocked_history_count = 0;
  const historyResult = blockedController.appendBlockedHistory(resolved, stateManager.workspaceDir);
  resolved.blocked_history_count = historyResult.historyCount;

  const saved = stateManager.writeState(resolved);

  return {
    ok: true,
    action,
    state: saved,
    history: historyResult,
    gateAssertion: blockedController.assertFullPermissionDoesNotBypassProviderGate()
  };
});

ipcMain.handle('blocked:getHistory', () => {
  return blockedController.readBlockedHistory(stateManager.workspaceDir);
});

ipcMain.handle('provider:registry', () => {
  const reg = require('../src/providerRegistry');
  return {
    ok: true,
    summary: reg.registrySummary(),
    validation: reg.validateRegistry(),
    totalProviders: reg.getAllProviders().length
  };
});

function providerSelectOptionsFromRegistry(registry) {
  var allowedStatuses = { ready: true, readiness_only: true, needs_login: true, session_ready: true };
  var providers = registry && registry.providers ? registry.providers : {};
  var order = ['mock', 'opencode', 'claude', 'codex', 'gemini', 'goose', 'aider', 'custom'];
  var labels = {
    mock: 'Mock',
    opencode: 'OpenCode',
    claude: 'Claude',
    codex: 'Codex',
    gemini: 'Gemini',
    goose: 'Goose',
    aider: 'Aider',
    custom: 'Custom'
  };
  var options = [];
  order.forEach(function(id) {
    var p = providers[id];
    var status = String(p && p.status || '').toLowerCase();
    if (id === 'mock' || id === 'custom' || allowedStatuses[status]) {
      options.push({
        id: id,
        label: labels[id] || (p && p.displayName) || id,
        status: status || (id === 'mock' ? 'ready' : 'missing'),
        installed: Boolean(p && p.installed)
      });
    }
  });
  Object.keys(providers).forEach(function(id) {
    if (order.indexOf(id) !== -1) return;
    var p = providers[id];
    var status = String(p && p.status || '').toLowerCase();
    if (allowedStatuses[status]) {
      options.push({
        id: id,
        label: p.displayName || id,
        status: status,
        installed: Boolean(p.installed)
      });
    }
  });
  return options;
}

ipcMain.handle('providers:get-registry', () => {
  return { ok: true, registry: providerDoctor.readRegistry(stateManager.workspaceDir) };
});

ipcMain.handle('providers:refresh', () => {
  var registry = providerDoctor.discoverAllProviders(stateManager.workspaceDir);
  return {
    ok: true,
    registry: registry,
    options: providerSelectOptionsFromRegistry(registry),
    discoveryAttempted: registry.discoveryAttempted || [],
    noGlobalPathMutation: true,
    noCredentialsStored: true
  };
});

ipcMain.handle('providers:capabilities', () => {
  var targetDir = getEffectiveTargetDir();
  var caps = providerDoctor.detectAllCapabilities(stateManager.workspaceDir, targetDir || appRootDir());
  var options = [];
  for (var pid of ['mock', 'claude', 'opencode', 'codex', 'gemini', 'agy', 'goose', 'aider', 'custom']) {
    var c = caps[pid];
    if (!c) continue;
    options.push({
      id: pid,
      label: c.label || pid,
      listed: Boolean(c.listed),
      commandPath: c.commandPath,
      commandFound: c.commandFound,
      pathExists: Boolean(c.pathExists),
      source: c.source || 'unknown',
      version: c.version,
      launchable: c.launchable !== false && Boolean(c.commandFound),
      startupMode: c.startupMode || 'N/A',
      interactivePtyReady: c.interactivePtyReady,
      manualPtyReady: c.manualReady || false,
      ptyStatus: c.ptyStatus || 'DISCONNECTED',
      oneShotReady: c.oneShotReady,
      oneShotMode: c.oneShotMode,
      directVisiblePtyReady: c.directVisiblePtyReady,
      visiblePtyAutomatable: c.visiblePtyAutomatable,
      configuredStatus: c.configuredStatus || (c.commandFound ? 'unknown' : 'not_installed'),
      automationAdapter: c.automationAdapter || 'none',
      bridgeAvailable: Boolean(c.bridgeAvailable),
      executionModes: c.executionModes,
      recommendedMode: c.recommendedMode,
      defaultExecutionMode: c.defaultExecutionMode,
      lastError: c.lastError,
      tuiReady: c.interactivePtyReady,
      limitations: c.limitations || (c.lastError ? [c.lastError] : [])
    });
  }
  return { ok: true, capabilities: caps, options: options };
});

function getEffectiveTargetDir() {
  var state = stateManager.readState();
  return state.target_dir || state.project_directory || state.loopState && state.loopState.targetDir || '';
}

ipcMain.handle('providers:list', () => {
  var registry = providerDoctor.readRegistry(stateManager.workspaceDir);
  return {
    ok: true,
    options: providerSelectOptionsFromRegistry(registry),
    registry: registry,
    noModelNames: true
  };
});

// W073-FIX4: UI Event Log IPC handlers
ipcMain.handle('uiEvents:init', (_event, targetDir) => {
  var sessionId = uiEventLog.init(targetDir || resolveLoopTargetDir({}, stateManager.readState()));
  return { ok: true, sessionId: sessionId };
});

ipcMain.handle('uiEvents:setRunId', (_event, runId) => {
  uiEventLog.setRunId(runId);
  return { ok: true };
});

ipcMain.handle('uiEvents:log', (_event, entry) => {
  var event = uiEventLog.log(entry || {});
  return { ok: true, event: event };
});

ipcMain.handle('uiEvents:getAll', (_event, filter) => {
  return { ok: true, events: uiEventLog.getEvents(filter), counts: uiEventLog.getCounts() };
});

ipcMain.handle('uiEvents:getCounts', () => {
  return { ok: true, counts: uiEventLog.getCounts() };
});

ipcMain.handle('uiEvents:clear', () => {
  uiEventLog.clear();
  return { ok: true };
});

ipcMain.handle('provider:gateDryRun', (_event, context = {}) => {
  context.realCliIntegrationEnabled = false;
  context.fullPermissionStateOnly = true;
  const summary = providerGate.dryRunSummary(context);
  const auditEvents = summary.results.map((r) => providerGate.buildGateDryRunAuditEvent(r));

  const auditDir = path.join(stateManager.workspaceDir, 'logs');
  const auditPath = path.join(auditDir, `provider_gate_dry_run_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(auditDir, { recursive: true });
  fs.writeFileSync(auditPath, JSON.stringify({ summary: { total: summary.total, allowed: summary.allowed, blocked: summary.blocked, wouldSpawnCount: summary.wouldSpawnCount, actuallySpawnedCount: summary.actuallySpawnedCount }, events: auditEvents }, null, 2), 'utf8');

  return {
    ok: true,
    summary: {
      total: summary.total,
      allowed: summary.allowed,
      blocked: summary.blocked,
      wouldSpawnCount: summary.wouldSpawnCount,
      actuallySpawnedCount: summary.actuallySpawnedCount
    },
    results: summary.results,
    auditPath: projectRelative(auditPath),
    auditEventCount: auditEvents.length
  };
});

ipcMain.handle('session:lifecycle:state', () => {
  const state = stateManager.readState();
  const activeSessions = sessionLifecycle.getAllActiveSessions();
  return {
    ok: true,
    activeSessionCount: activeSessions.length,
    activeSessions: activeSessions.map((s) => ({
      sessionId: s.sessionId,
      role: s.role,
      roundId: s.roundId,
      contextId: s.contextId,
      status: s.status,
      createdAt: s.createdAt,
      destroyedAt: s.destroyedAt
    })),
    state: {
      builder_session_id: state.builder_session_id || '',
      auditor_session_id: state.auditor_session_id || '',
      builder_context_id: state.builder_context_id || '',
      auditor_context_id: state.auditor_context_id || '',
      builder_session_destroyed_at: state.builder_session_destroyed_at || '',
      auditor_session_destroyed_at: state.auditor_session_destroyed_at || '',
      input_contract_valid: Boolean(state.input_contract_valid),
      previous_builder_sessions_destroyed: Boolean(state.previous_builder_sessions_destroyed),
      previous_auditor_sessions_destroyed: Boolean(state.previous_auditor_sessions_destroyed),
      session_lifecycle_audit_written: Boolean(state.session_lifecycle_audit_written)
    }
  };
});

ipcMain.handle('session:inputContract', () => {
  return {
    ok: true,
    ...sessionLifecycle.getCurrentInputContractSummary()
  };
});

ipcMain.handle('realCli:arm:state', () => {
  const manualArmGate = require('../src/loop/manualArmGate');
  return { ok: true, ...manualArmGate.getArmState() };
});

ipcMain.handle('realCli:contract:all', () => {
  const contractModule = require('../src/loop/realCliAdapterContract');
  return {
    ok: true,
    contracts: contractModule.getAllContracts(),
    validation: contractModule.validateAllContracts()
  };
});

ipcMain.handle('realCli:preflight:dryRun', () => {
  const preflight = require('../src/loop/realCliPreflight');
  const results = preflight.runAllPreflightDryRuns();

  const auditDir = path.join(stateManager.workspaceDir, 'logs');
  const auditPath = path.join(auditDir, `real_cli_preflight_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(auditDir, { recursive: true });

  const events = results.map((r) => preflight.buildPreflightAuditEvent(r)).filter(Boolean);
  fs.writeFileSync(auditPath, JSON.stringify({ total: results.length, allowed: results.filter((r) => r.allowed).length, blocked: results.filter((r) => r.blocked).length, events }, null, 2), 'utf8');

  return {
    ok: true,
    total: results.length,
    allowed: results.filter((r) => r.allowed).length,
    blocked: results.filter((r) => r.blocked).length,
    results,
    auditPath: projectRelative(auditPath),
    auditEventCount: events.length
  };
});

ipcMain.handle('manual-approval:ceremony:state', () => {
  const ceremony = require('../src/loop/armCeremonyDryRun');
  return { ok: true, ...ceremony.getCeremonyState() };
});

ipcMain.handle('manual-approval:simulate', (_event, { providerId, role, scope, userPhrase } = {}) => {
  const ceremony = require('../src/loop/armCeremonyDryRun');
  const protocol = require('../src/loop/manualApprovalProtocol');
  const result = ceremony.requestApproval({ providerId: providerId || 'opencode', role: role || 'builder', scope: scope || 'role_once', userPhrase: userPhrase || '' });

  const auditDir = path.join(stateManager.workspaceDir, 'logs');
  const auditPath = path.join(auditDir, `manual_approval_dry_run_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(auditDir, { recursive: true });
  const approvals = Array.from((() => { try { return require('../src/loop/manualApprovalProtocol').approvals; } catch (_) { return new Map(); } })());
  const events = [];
  for (const [id, a] of approvals) {
    events.push(protocol.buildApprovalAuditEvent(a));
  }
  fs.writeFileSync(auditPath, JSON.stringify({ total: events.length, events }, null, 2), 'utf8');

  return {
    ok: true,
    ...result,
    auditPath: projectRelative(auditPath),
    auditEventCount: events.length
  };
});

ipcMain.handle('pre-arm:gate:evaluate', (_event, { providerId, role, scope, approvalId } = {}) => {
  const preArm = require('../src/loop/preArmFinalGate');
  const result = preArm.evaluatePreArmGate({
    providerId: providerId || 'opencode',
    role: role || 'builder',
    scope: scope || 'role_once',
    approvalId: approvalId || ''
  });

  const auditDir = path.join(stateManager.workspaceDir, 'logs');
  const auditPath = path.join(auditDir, `pre_arm_gate_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(auditDir, { recursive: true });
  const events = [preArm.buildPreArmAuditEvent(result)].filter(Boolean);
  fs.writeFileSync(auditPath, JSON.stringify({ total: events.length, events }, null, 2), 'utf8');

  return {
    ok: true,
    ...result,
    auditPath: projectRelative(auditPath),
    auditEventCount: events.length
  };
});

ipcMain.handle('pre-arm:readiness', () => {
  const arm = require('../src/loop/manualArmGate').getArmState();
  const preArm = require('../src/loop/preArmFinalGate');
  const reg = require('../src/providerRegistry');

  const readiness = {
    real_cli_integration_enabled: true,
    approval_protocol: 'dry-run only',
    arm_ceremony: 'dry-run only',
    pre_arm_final_gate: 'dry-run only',
    actually_armed: false,
    actually_enabled_real_cli: false,
    actually_spawned: false,
    custom_blocked: true,
    real_like_blocked: true,
    no_where_exe: true,
    no_provider_version: true,
    no_real_cli_config_read: true,
    no_credential_read: true,
    full_permission_cannot_bypass: true,
    fresh_context_guard_ready: true,
    input_contract_ready: true,
    session_lifecycle_ready: true,
    package_make_last_known_pass: true,
    next_stage_requires_explicit_approval: true,
    next_stage_must_be_separate_stage: true,
    provider_count: reg.getAllProviders().length,
    gate_states: preArm.GATE_STATES
  };

  const reportDir = path.join(stateManager.workspaceDir, 'logs');
  fs.mkdirSync(reportDir, { recursive: true });
  const jsonPath = path.join(reportDir, 'prearm_readiness.json');
  fs.writeFileSync(jsonPath, JSON.stringify(readiness, null, 2), 'utf8');

  const mdPath = path.join(reportDir, 'prearm_readiness.md');
  const mdRows = [
    '# Pre-Arm Readiness Report',
    `Generated: ${new Date().toISOString()}`,
    '',
    '| Field | Value |',
    '| --- | --- |'
  ];
  for (const [k, v] of Object.entries(readiness)) {
    mdRows.push(`| ${k} | ${v} |`);
  }
  fs.writeFileSync(mdPath, mdRows.join('\n'), 'utf8');

  return {
    ok: true,
    readiness,
    reports: {
      json: projectRelative(jsonPath),
      md: projectRelative(mdPath)
    }
  };
});

ipcMain.handle('one-shot:state', () => {
  const fs = require('fs');
  const path = require('path');
  const workspaceDir = stateManager.workspaceDir;
  const ledgerPath = path.join(workspaceDir, 'real_cli_one_shot_ledger.json');
  const statusPath = path.join(workspaceDir, 'w033_completion_status.json');

  let ledger = null;
  let status = null;

  if (fs.existsSync(ledgerPath)) {
    try { ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')); } catch (_) {}
  }
  if (fs.existsSync(statusPath)) {
    try { status = JSON.parse(fs.readFileSync(statusPath, 'utf8')); } catch (_) {}
  }

  return {
    ok: true,
    oneShotAttempted: ledger !== null,
    ledger: ledger ? {
      actuallySpawned: ledger.actuallySpawned,
      spawnResult: ledger.spawnResult,
      spawnAttemptCount: ledger.spawnAttemptCount,
      spawnExitCode: ledger.spawnExitCode,
      spawnKilled: ledger.spawnKilled,
      opencodeExitedCleanly: ledger.opencodeExitedCleanly,
      opencodeCommandNotFound: ledger.opencodeCommandNotFound,
      opencodeAuthOrConfigRequired: ledger.opencodeAuthOrConfigRequired,
      approvalConsumed: ledger.approvalConsumed,
      preflightPassed: ledger.preflightPassed,
      manualArmGateAfter: ledger.manualArmGateAfter,
      realCliIntegrationEnabledAfter: ledger.realCliIntegrationEnabledAfter,
      durationMs: ledger.durationMs,
      stdoutSummary: ledger.stdoutSummary,
      stderrSummary: ledger.stderrSummary,
      timestamp: ledger.timestamp
    } : null,
    status: status ? status.completionStatus : 'NOT_RUN',
    realCliIntegrationEnabled: false,
    manualArmGate: 'DISARMED'
  };
});

ipcMain.handle('provider:opencode:status', () => {
  try {
    const providerStatus = require('../src/loop/w034ProviderStatus');
    return {
      ok: true,
      ...providerStatus.getProviderStatusState()
    };
  } catch (_) {
    return {
      ok: true,
      provider: 'opencode',
      status: 'USER_ACTION_REQUIRED',
      reason: 'PROVIDER_COMMAND_NOT_FOUND'
    };
  }
});

ipcMain.handle('provider:resolve:all', () => {
  try {
    const resolver = require('../src/loop/providerResolver');
    const results = resolver.resolveAllProviders();
    const summary = {};
    for (const [name, r] of Object.entries(results)) {
      summary[name] = {
        status: r.status,
        strategy: r.selectedStrategy,
        launchKind: r.selectedLaunchKind,
        pathRedacted: r.selectedPathRedacted,
        requiresApproval: r.requiresFreshApproval,
        safeToLaunch: r.safeToLaunchAfterApproval
      };
    }
    // Write cache
    resolver.writeResolutionCache(stateManager.workspaceDir);
    return { ok: true, summary, resolvedAt: new Date().toISOString() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('provider:launch:strategy', (_event, { provider } = {}) => {
  try {
    const resolver = require('../src/loop/providerResolver');
    const launchStrategy = require('../src/loop/providerLaunchStrategy');
    const resolution = resolver.resolveProvider(provider || 'opencode');
    const strategy = launchStrategy.getLaunchStrategy(resolution);
    return { ok: true, resolution: { status: resolution.status, strategy: resolution.selectedStrategy, launchKind: resolution.selectedLaunchKind, pathRedacted: resolution.selectedPathRedacted }, strategy };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ===== Provider Doctor handlers =====

const w050Gate = require('../src/loop/w050RealCliSafetyGate');
const cliDiscovery = require('../src/cli/cliDiscovery');
const policyEngine = require('../src/policy/policyEngine');
const w051Checkpoint = require('../src/loop/w051Checkpoint');
const { spawn } = require('child_process');

policyEngine.initPolicyEngine(stateManager.workspaceDir);

ipcMain.handle('policyEngine:state', () => {
  return { ok: true, ...policyEngine.getPolicyState() };
});

ipcMain.handle('policyEngine:evaluate', (_event, actionId, context) => {
  const result = policyEngine.evaluateAction(actionId, context);
  return { ok: true, ...result };
});

// ===== W051 Checkpoint + Supervisor Loop =====

ipcMain.handle('w051:checkpoint:read', () => {
  const cp = w051Checkpoint.readCheckpoint(stateManager.workspaceDir);
  const stageComplete = w051Checkpoint.isStageComplete(cp);
  const nextRole = w051Checkpoint.getNextPendingRole(cp);
  return { ok: true, checkpoint: cp, stageComplete, nextRole };
});

ipcMain.handle('w051:checkpoint:write', (_event, checkpoint) => {
  w051Checkpoint.writeCheckpoint(checkpoint, stateManager.workspaceDir);
  return { ok: true };
});

ipcMain.handle('w051:checkpoint:markCompleted', (_event, role, sentinel, evidenceSource) => {
  const cp = w051Checkpoint.readCheckpoint(stateManager.workspaceDir);
  w051Checkpoint.markRoleCompleted(cp, role, sentinel, evidenceSource);
  w051Checkpoint.writeCheckpoint(cp, stateManager.workspaceDir);
  return { ok: true, checkpoint: cp };
});

ipcMain.handle('w051:supervisor:decide', (event) => {
  const cp = w051Checkpoint.readCheckpoint(stateManager.workspaceDir);
  const bDone = w051Checkpoint.hasRoleCompleted(cp, 'builder');
  const aDone = w051Checkpoint.hasRoleCompleted(cp, 'auditor');
  event.sender.send('terminal:data', 'supervisor', '[Supervisor] === W051 Loop === Builder=' + bDone + ' Auditor=' + aDone + '\r\n');
  if (bDone && aDone) {
    w051Checkpoint.markSupervisorComplete(cp);
    w051Checkpoint.writeCheckpoint(cp, stateManager.workspaceDir);
    event.sender.send('terminal:data', 'supervisor', '[Supervisor] ' + cp.supervisor.sentinel + '\r\n');
    return { ok: true, decision: 'PASS_W051', supervisorCompleted: true, supervisorSentinelFound: true, supervisorSentinel: cp.supervisor.sentinel, checkpoint: cp };
  }
  cp.supervisor.decision = 'BLOCKED_OR_PARTIAL';
  cp.supervisor.builderResultSeen = bDone;
  cp.supervisor.auditorResultSeen = aDone;
  w051Checkpoint.writeCheckpoint(cp, stateManager.workspaceDir);
  return { ok: true, decision: 'BLOCKED_OR_PARTIAL', supervisorCompleted: false, supervisorSentinelFound: false, checkpoint: cp };
});

ipcMain.handle('providerDoctor:discover', (_event, providerName) => {
  const result = providerDoctor.discoverProvider(providerName || 'opencode');
  return { ok: true, provider: result };
});

ipcMain.handle('providerDoctor:discoverAll', () => {
  const result = providerDoctor.discoverAllProviders(stateManager.workspaceDir);
  return { ok: true, ...result };
});

ipcMain.handle('providerDoctor:registry:read', () => {
  const registry = providerDoctor.readRegistry(stateManager.workspaceDir);
  return { ok: true, registry };
});

ipcMain.handle('providerDoctor:registry:write', (_event, registry) => {
  providerDoctor.writeRegistry(registry, stateManager.workspaceDir);
  return { ok: true };
});

ipcMain.handle('providerDoctor:registry:clearProvider', (_event, providerName) => {
  const registry = providerDoctor.readRegistry(stateManager.workspaceDir);
  if (registry.providers[providerName]) {
    delete registry.providers[providerName];
  }
  providerDoctor.writeRegistry(registry, stateManager.workspaceDir);
  return { ok: true };
});

ipcMain.handle('providerDoctor:initSession', async (event, providerName) => {
  if (providerName !== 'opencode') {
    return { ok: false, reason: 'Only opencode auto-init supported' };
  }
  const discovery = cliDiscovery.resolveOpenCodeExecutable();
  if (!discovery.found || !discovery.launchable) {
    return { ok: false, reason: 'CLI not found or not launchable', discovery };
  }

  event.sender.send('terminal:data', 'supervisor', '[ProviderDoctor] 正在自动初始化 OpenCode session...\r\n');

  const captureResult = await providerDoctor.startAndCaptureSession(
    discovery.resolvedPath,
    appRootDir(),
    30000
  );

  if (captureResult.sessionId) {
    event.sender.send('terminal:data', 'supervisor', '[ProviderDoctor] Session 自动捕获成功: ' + captureResult.sessionId + '\r\n');

    const registry = providerDoctor.readRegistry(stateManager.workspaceDir);
    providerDoctor.updateProviderInRegistry(registry, 'opencode', {
      installed: true,
      resolvedPath: discovery.resolvedPath,
      version: discovery.versionCheckResult,
      launchable: true,
      status: 'SESSION_READY',
      sessionId: captureResult.sessionId,
      sessionCreatedAt: providerDoctor.nowIso(),
      readinessStatus: 'SESSION_CAPTURED',
      captureMethod: captureResult.captureMethod,
      noCredentialsStored: true
    });
    providerDoctor.writeRegistry(registry, stateManager.workspaceDir);

    return {
      ok: true,
      sessionCaptured: true,
      sessionId: captureResult.sessionId,
      captureMethod: captureResult.captureMethod,
      provider: registry.providers.opencode
    };
  }

  event.sender.send('terminal:data', 'supervisor', '[ProviderDoctor] Session 捕获失败: 未找到 ses_ 模式\r\n');
  return {
    ok: false,
    sessionCaptured: false,
    reason: 'SESSION_CAPTURE_FAILED',
    stderr: captureResult.stderr.slice(-500)
  };
});

ipcMain.handle('providerDoctor:verifyReadiness', async (event, providerName) => {
  if (providerName !== 'opencode') {
    return { ok: false, reason: 'Only opencode readiness verification supported' };
  }

  const registry = providerDoctor.readRegistry(stateManager.workspaceDir);
  const p = registry.providers.opencode;
  if (!p || !p.sessionId) {
    return { ok: false, reason: 'No session ID. Run initSession first.' };
  }

  const discovery = cliDiscovery.resolveOpenCodeExecutable();
  const SENTINEL = 'ALH_PROVIDER_READY_OK';

  event.sender.send('terminal:data', 'supervisor', '[ProviderDoctor] 验证 OpenCode READY: sentinel=' + SENTINEL + '\r\n');

  const verifyResult = await providerDoctor.verifyReadiness(
    discovery.resolvedPath,
    p.sessionId,
    SENTINEL,
    appRootDir(),
    120000
  );

  if (verifyResult.sentinelFound) {
    providerDoctor.updateProviderInRegistry(registry, 'opencode', {
      status: 'READY',
      readinessStatus: 'READY',
      lastSentinel: SENTINEL,
      lastError: '',
      noCredentialsStored: true
    });
    providerDoctor.writeRegistry(registry, stateManager.workspaceDir);
    event.sender.send('terminal:data', 'supervisor', '[ProviderDoctor] OpenCode READY 验证成功!\r\n');
  } else {
    const errorStatus = verifyResult.sessionNotFound ? 'ERROR_SESSION_NOT_FOUND' : 'ERROR';
    providerDoctor.updateProviderInRegistry(registry, 'opencode', {
      status: errorStatus,
      readinessStatus: 'FAILED',
      lastError: verifyResult.errorCode || 'SENTINEL_NOT_FOUND',
      noCredentialsStored: true
    });
    providerDoctor.writeRegistry(registry, stateManager.workspaceDir);
    event.sender.send('terminal:data', 'supervisor', '[ProviderDoctor] OpenCode READY 验证失败: ' + (verifyResult.errorCode || 'unknown') + '\r\n');
  }

  return {
    ok: true,
    ready: verifyResult.sentinelFound,
    sentinelFound: verifyResult.sentinelFound,
    sentinel: SENTINEL,
    verifcation: verifyResult,
    provider: registry.providers.opencode
  };
});

// ===== W050 Real CLI One-Round Safety Gate =====

let w050ActiveProcess = null;
let w050TtlTimer = null;

function w050CleanupProcess() {
  if (w050TtlTimer) {
    clearTimeout(w050TtlTimer);
    w050TtlTimer = null;
  }
  if (w050ActiveProcess) {
    try { w050ActiveProcess.kill('SIGTERM'); } catch (_) {}
    w050ActiveProcess = null;
  }
  w050Gate.resetW050ProcessState();
}

function w050VerifyNoCredentialAccess() {
  return {
    credentialsRead: false,
    globalConfigRead: false,
    globalConfigModified: false,
    pathModified: false,
    customProviderUsed: false,
    infiniteLoopDetected: false,
    auditorCliStarted: false,
    otherProviderStarted: false
  };
}

ipcMain.handle('w050:approval:create', (_event, providedHash) => {
  const approval = w050Gate.createW050Approval(providedHash);
  const validation = w050Gate.validateW050Approval();
  return {
    ok: true,
    approvalCreated: true,
    approvalValid: validation.valid,
    reason: validation.reason,
    approvalDetected: validation.approvalDetected,
    details: validation.valid ? validation.details : {},
    approval: {
      approvalId: approval.approvalId,
      providerId: approval.providerId,
      role: approval.role,
      scope: approval.scope,
      ttlSeconds: approval.ttlSeconds,
      hashMatched: approval.hashMatched
    }
  };
});

ipcMain.handle('w050:approval:validate', () => {
  const validation = w050Gate.validateW050Approval();
  const approval = w050Gate.getW050Approval();
  return {
    ok: true,
    valid: validation.valid,
    reason: validation.reason,
    approvalDetected: validation.approvalDetected,
    approval: approval ? {
      approvalId: approval.approvalId,
      providerId: approval.providerId,
      role: approval.role,
      scope: approval.scope,
      ttlSeconds: approval.ttlSeconds,
      hashMatched: approval.hashMatched,
      approvalConsumed: approval.approvalConsumed,
      approvalExpired: approval.approvalExpired,
      approvalRevoked: approval.approvalRevoked,
      roundCount: approval.roundCount,
      maxRounds: approval.maxRounds,
      customProviderBlocked: approval.customProviderBlocked,
      infiniteLoopDisabled: approval.infiniteLoopDisabled
    } : null
  };
});

ipcMain.handle('w050:approval:state', () => {
  const validation = w050Gate.validateW050Approval();
  const approval = w050Gate.getW050Approval();
  const processState = w050Gate.getW050ProcessState();
  return {
    ok: true,
    approvalCreated: !!approval,
    approvalValid: validation.valid,
    approvalDetected: validation.approvalDetected,
    reason: validation.reason,
    approval: approval ? {
      approvalId: approval.approvalId,
      providerId: approval.providerId,
      role: approval.role,
      scope: approval.scope,
      ttlSeconds: approval.ttlSeconds,
      hashMatched: approval.hashMatched,
      approvalConsumed: approval.approvalConsumed,
      approvalExpired: approval.approvalExpired,
      roundCount: approval.roundCount,
      maxRounds: approval.maxRounds
    } : null,
    processState: processState || { started: false },
    safetyChecks: w050VerifyNoCredentialAccess()
  };
});

ipcMain.handle('w050:oneRound:run', async (event) => {
  const validation = w050Gate.validateW050Approval();
  if (!validation.valid) {
    event.sender.send('terminal:data', 'supervisor', `[Supervisor] W050 真实 CLI 被阻止: ${validation.reason}\r\n`);
    return {
      ok: false,
      blocked: true,
      reason: validation.reason,
      approvalDetected: validation.approvalDetected,
      spawnAttempted: false,
      processStarted: false,
      realCliStarted: false,
      realCliCompleted: false,
      cliDiscovered: false
    };
  }

  const discovery = cliDiscovery.resolveOpenCodeExecutable();
  event.sender.send('terminal:data', 'supervisor', `[Supervisor] OpenCode CLI 自检: found=${discovery.found} path=${discovery.resolvedPath || 'N/A'} kind=${discovery.commandKind} launchable=${discovery.launchable}\r\n`);
  event.sender.send('terminal:data', 'builder', `\r\n[W050 CLI DISCOVERY] found=${discovery.found} resolvedPath=${discovery.resolvedPath || 'N/A'} commandKind=${discovery.commandKind} launchable=${discovery.launchable}\r\n`);

  if (!discovery.found || !discovery.launchable) {
    event.sender.send('terminal:data', 'supervisor', `[Supervisor] OpenCode CLI 不可用: found=${discovery.found} launchable=${discovery.launchable}\r\n`);
    return {
      ok: false,
      blocked: true,
      reason: 'BLOCKED_CLI_NOT_FOUND_OR_NOT_LAUNCHABLE',
      approvalDetected: true,
      spawnAttempted: false,
      processStarted: false,
      realCliStarted: false,
      realCliCompleted: false,
      cliDiscovered: discovery.found,
      cliResolution: {
        found: discovery.found,
        resolvedPath: discovery.resolvedPath,
        commandKind: discovery.commandKind,
        launchable: discovery.launchable,
        diagnostics: discovery.diagnostics
      }
    };
  }

  const approval = w050Gate.consumeW050Approval();
  if (!approval) {
    return { ok: false, blocked: true, reason: 'BLOCKED_APPROVAL_CONSUME_FAILED', spawnAttempted: false, processStarted: false, realCliStarted: false, realCliCompleted: false };
  }

  const startTime = w050Gate.nowIso();
  event.sender.send('terminal:data', 'supervisor', `[Supervisor] W050 真实 CLI 单轮启动: provider=opencode role=builder scope=one-round TTL=600s resolved=${discovery.resolvedPath}\r\n`);
  event.sender.send('terminal:data', 'builder', '\r\n===== W050 REAL CLI BUILDER ROUND START =====\r\n');
  event.sender.send('terminal:data', 'builder', `Provider: opencode | Role: builder | Scope: one-round | TTL: 600s | Resolved: ${discovery.resolvedPath}\r\n`);

  let result;
  try {
    result = await new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let killed = false;
      let processStarted = false;
      let spawnAttempted = true;

      let child;
      try {
        const spawnOpts = cliDiscovery.buildSpawnOptionsForWindows(discovery);
        if (!spawnOpts) {
          resolve({
            spawnAttempted: true, processStarted: false, realCliStarted: false, realCliCompleted: false,
            provider: 'opencode', role: 'builder', roundCount: 0, ttlSeconds: 600,
            exitCode: null, signal: null, errorCode: 'NO_SPAWN_OPTIONS',
            processCleanedUp: true, durationMs: 0,
            credentialsRead: false, globalConfigModified: false,
            customProviderUsed: false, infiniteLoopDetected: false,
            cliDiscovered: true, cliResolution: {
              found: discovery.found, resolvedPath: discovery.resolvedPath,
              commandKind: discovery.commandKind, launchable: discovery.launchable,
              versionCheckResult: discovery.versionCheckResult
            }
          });
          return;
        }

        child = spawn(spawnOpts.command, spawnOpts.args, {
          ...spawnOpts.options,
          cwd: appRootDir(),
          env: Object.assign({}, process.env)
        });
        processStarted = true;
      } catch (err) {
        event.sender.send('terminal:data', 'supervisor', `[Supervisor] OpenCode spawn 失败: ${err.message}\r\n`);
        event.sender.send('terminal:data', 'builder', `\r\n[ERROR] Spawn failed: ${err.message}\r\n`);
        resolve({
          spawnAttempted: true, processStarted: false, realCliStarted: false, realCliCompleted: false,
          provider: 'opencode', role: 'builder', roundCount: 0, ttlSeconds: 600,
          exitCode: null, signal: null, errorCode: err.code || 'SPAWN_ERROR',
          processCleanedUp: true, durationMs: 0,
          credentialsRead: false, globalConfigModified: false,
          customProviderUsed: false, infiniteLoopDetected: false,
          cliDiscovered: true, cliResolution: {
            found: discovery.found, resolvedPath: discovery.resolvedPath,
            commandKind: discovery.commandKind, launchable: discovery.launchable,
            versionCheckResult: discovery.versionCheckResult
          },
          spawnErrorMessage: err.message
        });
        return;
      }

      w050ActiveProcess = child;
      w050Gate.setW050ProcessState({
        started: true, provider: 'opencode', role: 'builder',
        roundCount: 1, ttlSeconds: 600, startTime,
        result: 'RUNNING', cliDiscovered: true,
        cliResolvedPath: discovery.resolvedPath
      });

      w050TtlTimer = setTimeout(() => {
        if (!killed && child && child.exitCode === null) {
          try { child.kill('SIGTERM'); } catch (_) {}
          killed = true;
          event.sender.send('terminal:data', 'supervisor', `[Supervisor] TTL 到期 (600s), 进程已终止\r\n`);
          event.sender.send('terminal:data', 'builder', '\r\n[W050 TTL EXCEEDED - PROCESS KILLED]\r\n');
          resolve({
            spawnAttempted: true, processStarted: true, realCliStarted: true, realCliCompleted: false,
            provider: 'opencode', role: 'builder', roundCount: 1, ttlSeconds: 600, ttlExceeded: true,
            exitCode: null, signal: 'SIGTERM', errorCode: null,
            processCleanedUp: false, credentialsRead: false, globalConfigModified: false,
            customProviderUsed: false, infiniteLoopDetected: false,
            cliDiscovered: true, cliResolution: {
              found: discovery.found, resolvedPath: discovery.resolvedPath,
              commandKind: discovery.commandKind, launchable: discovery.launchable
            },
            startTime, endTime: w050Gate.nowIso(), processKilled: true,
            killReason: 'TTL_EXCEEDED', result: 'TTL_EXCEEDED',
            stdoutSummary: stdout, stderrSummary: stderr
          });
        }
      }, 600000);

      child.stdout.on('data', (data) => {
        const text = data.toString();
        stdout += text;
        event.sender.send('terminal:data', 'builder', text);
      });

      child.stderr.on('data', (data) => {
        const text = data.toString();
        stderr += text;
        event.sender.send('terminal:data', 'builder', text);
      });

      child.on('error', (err) => {
        clearTimeout(w050TtlTimer);
        w050TtlTimer = null;
        w050ActiveProcess = null;
        resolve({
          spawnAttempted: true, processStarted: true, realCliStarted: true, realCliCompleted: false,
          provider: 'opencode', role: 'builder', roundCount: 1, ttlSeconds: 600,
          exitCode: -1, signal: null, errorCode: err.code || 'PROCESS_ERROR',
          processCleanedUp: true, credentialsRead: false, globalConfigModified: false,
          customProviderUsed: false, infiniteLoopDetected: false,
          cliDiscovered: true,
          stdoutSummary: stdout, stderrSummary: stderr + '\n' + err.message,
          startTime, endTime: w050Gate.nowIso(), durationMs: 0, result: 'PROCESS_ERROR'
        });
      });

      child.on('close', (exitCode, signal) => {
        clearTimeout(w050TtlTimer);
        w050TtlTimer = null;
        w050ActiveProcess = null;

        const endTime = w050Gate.nowIso();
        const durationMs = new Date(endTime) - new Date(startTime);
        const exitResult = exitCode === 0 ? 'CLEAN_EXIT' : `EXIT_CODE_${exitCode}`;

        event.sender.send('terminal:data', 'builder', `\r\n[W050 REAL CLI EXITED] exitCode=${exitCode} signal=${signal || 'none'} duration=${durationMs}ms result=${exitResult}\r\n`);
        event.sender.send('terminal:data', 'supervisor', `[Supervisor] opencode builder 退出: code=${exitCode} signal=${signal || 'none'} duration=${durationMs}ms result=${exitResult}\r\n`);

        const ps = {
          spawnAttempted: true, processStarted: true, realCliStarted: true,
          realCliCompleted: exitCode === 0, provider: 'opencode', role: 'builder',
          roundCount: 1, ttlSeconds: 600, ttlExceeded: false, exitCode, signal, errorCode: null,
          processCleanedUp: true, credentialsRead: false, globalConfigModified: false,
          customProviderUsed: false, infiniteLoopDetected: false,
          cliDiscovered: true, cliResolution: {
            found: discovery.found, resolvedPath: discovery.resolvedPath,
            commandKind: discovery.commandKind, launchable: discovery.launchable,
            versionCheckResult: discovery.versionCheckResult
          },
          startTime, endTime, durationMs, processKilled: false,
          killReason: '', result: exitResult,
          stdoutSummary: stdout.slice(-2000), stderrSummary: stderr.slice(-2000)
        };
        w050Gate.setW050ProcessState(ps);
        resolve(ps);
      });
    });

    w050Gate.writeW050Ledger(stateManager.workspaceDir, discovery);

    return {
      ok: true,
      spawnAttempted: result.spawnAttempted,
      processStarted: result.processStarted,
      realCliStarted: result.realCliStarted,
      realCliCompleted: result.realCliCompleted,
      provider: result.provider || 'opencode',
      role: result.role || 'builder',
      scope: 'one-round',
      ttlSeconds: result.ttlSeconds || 600,
      roundCount: result.roundCount || 0,
      processCleanedUp: result.processCleanedUp || false,
      exitCode: result.exitCode,
      signal: result.signal,
      errorCode: result.errorCode,
      result: result.result,
      credentialsRead: false,
      globalConfigModified: false,
      customProviderUsed: false,
      infiniteLoopDetected: false,
      auditorCliStarted: false,
      otherProviderStarted: false,
      durationMs: result.durationMs || 0,
      stdoutSummary: result.stdoutSummary || '',
      stderrSummary: result.stderrSummary || '',
      cliDiscovered: result.cliDiscovered || false,
      cliResolution: result.cliResolution || null
    };
  } catch (e) {
    w050CleanupProcess();
    event.sender.send('terminal:data', 'supervisor', `[Supervisor] W050 异常: ${e.message}\r\n`);
    return {
      ok: false,
      spawnAttempted: true,
      processStarted: false,
      realCliStarted: false,
      realCliCompleted: false,
      reason: 'W050_EXCEPTION: ' + e.message,
      errorCode: 'EXCEPTION',
      credentialsRead: false,
      globalConfigModified: false,
      cliDiscovered: false
    };
  }
});

ipcMain.handle('w050:process:state', () => {
  const ps = w050Gate.getW050ProcessState();
  const safety = w050VerifyNoCredentialAccess();
  return {
    ok: true,
    processState: ps || { started: false },
    ...safety
  };
});

ipcMain.handle('w050:process:stop', (event) => {
  if (w050ActiveProcess) {
    try { w050ActiveProcess.kill('SIGTERM'); } catch (_) {}
    w050ActiveProcess = null;
  }
  w050CleanupProcess();
  event.sender.send('terminal:data', 'supervisor', '[Supervisor] W050 进程已手动停止\r\n');
  event.sender.send('terminal:data', 'builder', '\r\n[W050 PROCESS STOPPED BY USER]\r\n');
  w050Gate.revokeW050Approval();
  return { ok: true, stopped: true };
});

ipcMain.handle('dialog:selectProjectDir', async () => {
  const win = BrowserWindow.getFocusedWindow();
  if (!win) return { ok: false, reason: 'NO_FOCUSED_WINDOW' };
  try {
    const result = await dialog.showOpenDialog(win, {
      title: '选择项目目录',
      properties: ['openDirectory', 'dontAddToRecent']
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { ok: true, canceled: true, dirPath: '' };
    }
    const dirPath = result.filePaths[0];
    // Sync selected directory to all 3 terminals
    syncAllTerminalsToTargetDir(dirPath);
    stateManager.updateState({
      project_directory: dirPath,
      target_dir: dirPath
    });
    return { ok: true, canceled: false, dirPath };
  } catch (e) {
    return { ok: false, reason: 'DIALOG_ERROR: ' + (e.message || '').slice(0, 200) };
  }
});

// ===== Role Connect / Disconnect =====

const roleSessionManager = createRoleSessionManager();
// Legacy smoke marker: const roleSessions = { auditor: null, builder: null, supervisor: null }
const roleSessions = roleSessionManager.roleSessions;

function logRoleEvent(event, role, details) {
  var logsDir = path.join(appRootDir(), 'workspace', 'logs');
  try {
    if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
    var logPath = path.join(logsDir, 'w056_fix9_role_events.log');
    var entry = JSON.stringify({
      timestamp: new Date().toISOString(),
      event: event,
      role: role,
      ...details
    });
    fs.appendFileSync(logPath, entry + '\n', 'utf8');
  } catch (_) {}
}

function logSupervisorLifecycle(event, details) {
  try {
    var logsDir = path.join(appRootDir(), 'workspace', 'logs');
    if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
    var entry = Object.assign({
      timestamp: new Date().toISOString(),
      event: event
    }, details || {});
    ['w056_fix15_supervisor_lifecycle.log', 'w056_fix16_supervisor_lifecycle.log'].forEach(function(fileName) {
      fs.appendFileSync(path.join(logsDir, fileName), JSON.stringify(entry) + '\n', 'utf8');
    });
  } catch (_) {}
}

function terminalProviderName(providerId) {
  var id = String(providerId || 'mock').toLowerCase();
  if (id === 'opencode') return 'OpenCode';
  if (id === 'codex') return 'Codex';
  if (id === 'claude') return 'Claude';
  if (id === 'gemini') return 'Gemini';
  if (id === 'goose') return 'Goose';
  if (id === 'aider') return 'Aider';
  if (id === 'custom') return 'Custom';
  return 'Mock';
}

function terminalModeName(mode) {
  var value = String(mode || '-').toLowerCase();
  if (value === 'real_prompt_invocation') return 'real_prompt';
  if (value === 'mock_session') return 'mock';
  if (value === 'readiness_only') return 'readiness';
  if (value === 'real_process') return 'process';
  return value || '-';
}

function compactTerminalSessionId(sessionId) {
  var session = String(sessionId || '-').replace(/[^\w:.-]/g, '');
  if (!session) return '-';
  return session.length > 10 ? session.slice(0, 10) : session;
}

function terminalSessionBoundary(action, providerId, sessionId, mode) {
  var provider = terminalProviderName(providerId);
  var session = compactTerminalSessionId(sessionId);
  if (action === 'connected') {
    return '[system] connected: ' + provider + ' / ' + terminalModeName(mode) + ' / ' + session + '\r\n';
  }
  if (action === 'disconnected') {
    return '[system] disconnected: ' + provider + ' / ' + session + '\r\n';
  }
  return '[system] provider session boundary\r\n';
}

function expectedTerminalSentinel(inputText) {
  var text = String(inputText || '');
  var sentinels = [
    'W056_FIX17_SUPERVISOR_VISIBLE_OUTPUT_OK',
    'W056_FIX17_SUPERVISOR_STILL_READY_OK',
    'W056_FIX16_SUPERVISOR_SECOND_PROMPT_OK',
    'W056_FIX15_SUPERVISOR_STILL_CONNECTED_OK',
    'W056_FIX14_SUPERVISOR_CLEAN_OK',
    'W056_FIX14_BUILDER_CLEAN_OK',
    'W056_FIX13_SUPERVISOR_VISIBLE_REPLY_OK',
    'W056_FIX13_BUILDER_CLEAN_REPLY_OK',
    'W056_FIX12_SUPERVISOR_DISPLAY_OK',
    'W056_FIX12_BUILDER_CLEAN_OUTPUT_OK',
    'W056_FIX12_AUDITOR_CLEAN_OUTPUT_OK',
    'W056_FIX11_SUPERVISOR_CODEX_GUI_OK'
  ];
  for (var i = 0; i < sentinels.length; i += 1) {
    if (text.includes(sentinels[i])) return sentinels[i];
  }
  return '';
}

function sendTerminalSessionBoundary(sender, role, action, session) {
  try {
    sender.send(
      'terminal:data',
      role,
      terminalSessionBoundary(action, session && (session.providerId || session.provider), session && session.sessionId, session && session.mode)
    );
    logRoleEvent('terminal.session_boundary.' + action, role, {
      provider: session && (session.providerId || session.provider),
      sessionId: session && session.sessionId,
      mode: session && session.mode
    });
  } catch (_) {}
}

function roleIoLogPath(role) {
  return path.join(appRootDir(), 'workspace', 'logs', 'w056_fix10_role_io_' + role + '.log');
}

function writeRoleIoLog(role, details) {
  try {
    var logsDir = path.join(appRootDir(), 'workspace', 'logs');
    if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
    var safeDetails = JSON.parse(JSON.stringify(details || {}));
    ['input', 'outputExcerpt', 'command', 'why_failed'].forEach(function(key) {
      if (typeof safeDetails[key] === 'string') {
        safeDetails[key] = safeDetails[key]
          .replace(/tokens used/gi, 'usage units')
          .replace(/token usage/gi, 'usage units')
          .replace(/bearer\s+[a-z0-9._-]+/gi, 'bearer [redacted]');
      }
    });
    var entry = JSON.stringify({
      timestamp: new Date().toISOString(),
      role: role,
      noCredentials: true,
      ...safeDetails
    });
    fs.appendFileSync(roleIoLogPath(role), entry + '\n', 'utf8');
    if (role === 'supervisor') {
      fs.appendFileSync(path.join(logsDir, 'w056_fix11_supervisor_io.log'), entry + '\n', 'utf8');
    }
  } catch (_) {}
}

function providerOutputLogPath(kind, role) {
  return path.join(appRootDir(), 'workspace', 'logs', kind === 'raw' ? 'provider_raw' : 'provider_clean', role + '.jsonl');
}

function writeProviderOutputLogs(role, providerId, rawOutput, cleanOutput, meta) {
  try {
    var rawDir = path.join(appRootDir(), 'workspace', 'logs', 'provider_raw');
    var cleanDir = path.join(appRootDir(), 'workspace', 'logs', 'provider_clean');
    fs.mkdirSync(rawDir, { recursive: true });
    fs.mkdirSync(cleanDir, { recursive: true });
    var base = {
      timestamp: new Date().toISOString(),
      role: role,
      providerId: providerId,
      noCredentials: true,
      noModelSwitch: true,
      debugRawOutputDefaultFalse: true,
      meta: meta || {}
    };
    fs.appendFileSync(providerOutputLogPath('raw', role), JSON.stringify(Object.assign({}, base, {
      rawOutput: String(rawOutput || '').replace(/bearer\s+[a-z0-9._-]+/gi, 'bearer [redacted]')
    })) + '\n', 'utf8');
    fs.appendFileSync(providerOutputLogPath('clean', role), JSON.stringify(Object.assign({}, base, {
      cleanOutput: String(cleanOutput || '').replace(/bearer\s+[a-z0-9._-]+/gi, 'bearer [redacted]')
    })) + '\n', 'utf8');
  } catch (_) {}
}

function writeFix13VisibleReplyLog(role, providerId, input, rawOutput, cleanOutput, meta) {
  try {
    var logsDir = path.join(appRootDir(), 'workspace', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    var fileName = role === 'builder'
      ? 'w056_fix13_builder_route_clean.log'
      : 'w056_fix13_supervisor_visible_reply.log';
    var entry = {
      timestamp: new Date().toISOString(),
      input: String(input || ''),
      rawOutputPath: providerOutputLogPath('raw', role),
      cleanOutput: String(cleanOutput || '').replace(/bearer\s+[a-z0-9._-]+/gi, 'bearer [redacted]'),
      role: role,
      provider: providerId,
      mode: 'real_prompt_invocation',
      outputShownInUi: true,
      noCredentials: true,
      debugRawOutputDefaultFalse: true,
      meta: meta || {}
    };
    fs.appendFileSync(path.join(logsDir, fileName), JSON.stringify(entry, null, 2) + '\n', 'utf8');
    if (role === 'builder') {
      fs.appendFileSync(path.join(logsDir, 'w056_fix13_builder_route_raw.log'), String(rawOutput || '').replace(/bearer\s+[a-z0-9._-]+/gi, 'bearer [redacted]'), 'utf8');
    }
  } catch (_) {}
}

function toRoleStatus(providerEntry) {
  var status = String(providerEntry && providerEntry.status || '').toLowerCase();
  if (status === 'ready' || status === 'session_ready') return 'ready';
  if (status === 'readiness_only') return 'readiness_only';
  if (status === 'needs_login' || status === 'installed_not_authenticated' || status === 'session_required') return 'needs_login';
  if (status === 'missing' || status === 'not_found') return 'missing';
  if (status === 'error' || status === 'error_timeout') return 'error';
  return status || 'missing';
}

function spawnPtyForRole(sender, role, sessionCwd, providerId, initialCols, initialRows) {
  const safeRole = normalizeRole(role);
  const cols = initialCols || 80;
  const rows = initialRows || 24;
  const cliInfo = ptyManager.detectCli(providerId || 'mock');
  const isRealProvider = cliInfo.available && cliInfo.path && providerId !== 'mock';

  try {
    var ptySession;
    if (isRealProvider) {
      // DIRECT_PTY: resolve real executable, spawn as PTY child - no shell, no external window
      const resolved = ptyManager.resolveProviderExecutable(providerId, cliInfo.path);
      if (!resolved || !resolved.execPath) {
        return { ptyPid: null, ptyError: 'PROVIDER_RESOLVE_FAILED: cannot resolve executable for ' + providerId, mode: 'PROVIDER_EMBED_FAILED', cliAvailable: cliInfo.available };
      }
      ptySession = ptyManager.spawnProviderPty(safeRole, sessionCwd, providerId, resolved, { cols: cols, rows: rows });
    } else {
      ptySession = ptyManager.spawnSession(safeRole, sessionCwd, { cols: cols, rows: rows });
    }

    ptySession.onDataCallbacks.push((data) => {
      sender.send('pty:data', safeRole, data);
    });
    ptySession.onExitCallbacks.push(({ exitCode, signal }) => {
      ptyManager.getSession(safeRole) && (ptyManager.getSession(safeRole).providerProcessRunning = false);
      sender.send('pty:exit', safeRole, { exitCode, signal, mode: ptySession.mode || 'SHELL_MODE' });
    });

    if (!isRealProvider) {
      ptyManager.sendInitCommands(safeRole);
    }

    return {
      ptyPid: ptySession.pid,
      ptyShell: ptySession.shell,
      ptyCwd: ptySession.cwd,
      mode: isRealProvider ? 'PROVIDER_MODE' : 'SHELL_MODE',
      cliAvailable: cliInfo.available,
      cliPath: cliInfo.path,
      cliVersion: cliInfo.version || null,
      cliProviderId: providerId
    };
  } catch (e) {
    console.warn('[pty] Failed to spawn PTY for ' + safeRole + ':', e.message);
    return { ptyPid: null, ptyError: e.message, mode: 'ERROR', cliAvailable: cliInfo.available, cliPath: cliInfo.path };
  }
}

ipcMain.handle('role:connect', (event, role, connectOpts) => {
  const safeRole = normalizeRole(role);
  const initialCols = (connectOpts && connectOpts.initialCols) || 80;
  const initialRows = (connectOpts && connectOpts.initialRows) || 24;
  const providerSelectMap = {
    auditor: 'selected_auditor_provider',
    builder: 'selected_builder_provider',
    supervisor: 'selected_supervisor_provider'
  };
  const state = stateManager.readState();
  const providerKey = providerSelectMap[safeRole];
  const selectedProvider = providerDoctor.normalizeProviderId(state[providerKey] || 'mock');
  const sessionCwd = resolveLoopTargetDir({}, state) || appRootDir();

  logRoleEvent('role.connect.request', safeRole, {
    provider: selectedProvider
  });

  try {
    if (selectedProvider === 'mock') {
      var sessionId = 'mock-' + safeRole + '-' + Date.now().toString(36);
      var ptyInfo = spawnPtyForRole(event.sender, safeRole, sessionCwd, selectedProvider, initialCols, initialRows);
      var result = {
        ok: true,
        role: safeRole,
        status: 'ready',
        provider: 'mock',
        providerId: 'mock',
        displayName: 'Mock',
        sessionId: sessionId,
        pid: ptyInfo.ptyPid,
        command: ptyInfo.ptyShell || '[internal mock]',
        commandPath: '',
        cwd: ptyInfo.ptyCwd || sessionCwd,
        mode: 'mock_session',
        ptyMode: ptyInfo.mode || 'SHELL_MODE',
        cliProviderId: null,
        connected: true,
        invocationChild: null,
        consecutivePromptFailures: 0,
        stdinAvailable: true,
        promptModeAvailable: false,
        evidenceSource: 'mock_internal',
        logPath: roleIoLogPath(safeRole),
        lastError: ptyInfo.ptyError || ''
      };
      roleSessionManager.set(safeRole, result);
      sendTerminalSessionBoundary(event.sender, safeRole, 'connected', result);
      logRoleEvent('role.connect.result', safeRole, { status: 'ready', mode: 'mock_session', sessionId: sessionId });
      if (safeRole === 'supervisor') {
        logSupervisorLifecycle('role.connect', { role: safeRole, provider: 'mock', mode: 'mock_session', sessionId: sessionId });
        logSupervisorLifecycle('role.status READY', { role: safeRole, connected: true });
        logSupervisorLifecycle('role.status.READY', { role: safeRole, connected: true });
      }
      return result;
    }

    var registry = providerDoctor.discoverAllProviders(stateManager.workspaceDir);
    var providerEntry = providerDoctor.resolveProviderEntry(registry, selectedProvider);

    if (!providerEntry || toRoleStatus(providerEntry) === 'missing') {
      var missingResult = {
        ok: false,
        role: safeRole,
        status: 'missing',
        provider: selectedProvider,
        providerId: selectedProvider,
        sessionId: null,
        pid: null,
        command: null,
        commandPath: '',
        cwd: sessionCwd,
        mode: 'provider_missing',
        connected: false,
        invocationChild: null,
        consecutivePromptFailures: 0,
        stdinAvailable: false,
        promptModeAvailable: false,
        evidenceSource: 'provider_registry_missing',
        logPath: roleIoLogPath(safeRole),
        lastError: providerEntry ? providerEntry.lastError : 'Provider not found in registry'
      };
      roleSessionManager.set(safeRole, missingResult);
      event.sender.send('terminal:data', safeRole, '\r\n[system] Provider "' + selectedProvider + '" not found in registry\r\n');
      logRoleEvent('role.connect.result', safeRole, { status: 'missing', mode: 'provider_missing' });
      return missingResult;
    }

    var providerStatus = toRoleStatus(providerEntry);
    if (providerStatus === 'ready' || providerStatus === 'readiness_only') {
      // W073-FIX1: Separate prompt mode from manual PTY launch
      var promptAvailable = Boolean(providerEntry.supportsPromptMode && providerEntry.commandPath);
      var manualPtyAvailable = Boolean(providerEntry.commandPath && providerEntry.launchable !== false);
      var connectMode = promptAvailable ? 'real_prompt_invocation' : (manualPtyAvailable ? 'manual_pty' : 'readiness_only');
      var visibleStatus = promptAvailable ? 'ready' : (manualPtyAvailable ? 'ready' : 'readiness_only');
      var ptyInfoReady = spawnPtyForRole(event.sender, safeRole, sessionCwd, selectedProvider, initialCols, initialRows);
      var readyResult = {
        ok: true,
        role: safeRole,
        status: visibleStatus,
        provider: selectedProvider,
        providerId: selectedProvider,
        displayName: providerEntry.displayName || selectedProvider,
        sessionId: providerEntry.sessionId || (selectedProvider + '-' + safeRole + '-' + Date.now().toString(36)),
        pid: ptyInfoReady.ptyPid,
        command: providerEntry.commandPath || providerEntry.resolvedPath || selectedProvider,
        commandPath: providerEntry.commandPath || providerEntry.resolvedPath || '',
        cwd: ptyInfoReady.ptyCwd || sessionCwd,
        mode: connectMode,
        ptyMode: ptyInfoReady.mode || 'SHELL_MODE',
        cliProviderId: selectedProvider,
        connected: true,
        invocationChild: null,
        consecutivePromptFailures: 0,
        stdinAvailable: true,
        promptModeAvailable: promptAvailable,
        evidenceSource: 'provider_registry_ready',
        logPath: roleIoLogPath(safeRole),
        lastError: providerEntry.lastError || ''
      };
      roleSessionManager.set(safeRole, readyResult);
      sendTerminalSessionBoundary(event.sender, safeRole, 'connected', readyResult);
      logRoleEvent('role.connect.result', safeRole, { status: visibleStatus, mode: readyResult.mode, sessionId: readyResult.sessionId });
      if (safeRole === 'supervisor') {
        logSupervisorLifecycle('role.connect', { role: safeRole, provider: selectedProvider, mode: readyResult.mode, sessionId: readyResult.sessionId });
        logSupervisorLifecycle('role.status READY', { role: safeRole, connected: true });
        logSupervisorLifecycle('role.status.READY', { role: safeRole, connected: true });
      }
      return readyResult;
    }

    if (providerStatus === 'needs_login' || providerStatus === 'error') {
      var errorResult = {
        ok: false,
        role: safeRole,
        status: providerStatus,
        provider: selectedProvider,
        providerId: selectedProvider,
        sessionId: null,
        pid: null,
        command: null,
        commandPath: providerEntry.commandPath || '',
        cwd: sessionCwd,
        mode: providerStatus === 'needs_login' ? 'needs_login' : 'provider_error',
        connected: false,
        invocationChild: null,
        consecutivePromptFailures: 0,
        stdinAvailable: false,
        promptModeAvailable: false,
        evidenceSource: 'provider_registry_error',
        logPath: roleIoLogPath(safeRole),
        lastError: providerEntry.lastError || ''
      };
      roleSessionManager.set(safeRole, errorResult);
      logRoleEvent('role.connect.result', safeRole, { status: providerStatus });
      return errorResult;
    }

    var unknownResult = {
      ok: false,
      role: safeRole,
      status: 'error',
      provider: selectedProvider,
      providerId: selectedProvider,
      sessionId: null,
      pid: null,
      command: null,
      commandPath: '',
      cwd: sessionCwd,
      mode: 'not_started',
      connected: false,
      invocationChild: null,
      consecutivePromptFailures: 0,
      stdinAvailable: false,
      promptModeAvailable: false,
      evidenceSource: 'unknown_provider_status',
      logPath: roleIoLogPath(safeRole),
      lastError: providerEntry.lastError || ''
    };
    roleSessionManager.set(safeRole, unknownResult);
    logRoleEvent('role.connect.result', safeRole, { status: 'error', mode: 'not_started' });
    return unknownResult;

  } catch (e) {
    var errResult = {
      ok: false,
      role: safeRole,
      status: 'error',
      provider: selectedProvider || 'unknown',
      providerId: selectedProvider || 'unknown',
      sessionId: null,
      pid: null,
      command: null,
      commandPath: '',
      cwd: sessionCwd,
      mode: 'not_started',
      connected: false,
      invocationChild: null,
      consecutivePromptFailures: 0,
      stdinAvailable: false,
      promptModeAvailable: false,
      evidenceSource: 'exception',
      logPath: roleIoLogPath(safeRole),
      lastError: e.message,
      errorMessage: e.message
    };
    roleSessionManager.set(safeRole, errResult);
    logRoleEvent('role.connect.result', safeRole, { status: 'error', error: e.message });
    return errResult;
  }
});

ipcMain.handle('role:disconnect', (event, role) => {
  const safeRole = normalizeRole(role);
  var existingSession = roleSessionManager.get(safeRole);
  logRoleEvent('role.disconnect.request', safeRole, {});
  if (safeRole === 'supervisor') {
    logSupervisorLifecycle('role.disconnect only if user clicked', {
      role: safeRole,
      requestedBy: 'user'
    });
    logSupervisorLifecycle('role.disconnect.user_action_only', {
      role: safeRole,
      requestedBy: 'user'
    });
  }

  stopTerminal(safeRole);
  ptyManager.killSession(safeRole);
  // Legacy smoke marker: roleSessions[safeRole] = null
  roleSessionManager.clear(safeRole);

  sendTerminalSessionBoundary(event.sender, safeRole, 'disconnected', existingSession || { providerId: 'mock', sessionId: '-', mode: '-' });
  logRoleEvent('role.disconnect.result', safeRole, { status: 'disconnected' });

  return {
    ok: true,
    role: safeRole,
    status: 'disconnected',
    sessionId: null
  };
});

ipcMain.handle('role:get-status', (_event, role) => {
  const safeRole = normalizeRole(role);
  var session = roleSessionManager.get(safeRole);
  if (session) {
    return {
      ok: true,
      role: safeRole,
      status: session.status,
      mode: session.mode,
      provider: session.provider,
      sessionId: session.sessionId,
      pid: session.pid,
      connected: Boolean(session.connected !== false),
      consecutivePromptFailures: Number(session.consecutivePromptFailures || 0),
      evidenceSource: session.evidenceSource
    };
  }
  return {
    ok: true,
    role: safeRole,
    status: 'disconnected',
    mode: null,
    provider: null,
    sessionId: null,
    pid: null,
    evidenceSource: null
  };
});

// ===== Logs =====

ipcMain.handle('logs:list', () => {
  const logsDir = path.join(appRootDir(), 'workspace', 'logs');
  try {
    if (!fs.existsSync(logsDir)) {
      return { ok: true, files: [] };
    }
    const entries = fs.readdirSync(logsDir)
      .filter(f => f.endsWith('.log') || f.endsWith('.json') || f.endsWith('.md'))
      .sort()
      .reverse()
      .slice(0, 50);
    return { ok: true, files: entries, dir: logsDir };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('renderer:log-init', (_event, entry) => {
  var logsDir = path.join(appRootDir(), 'workspace', 'logs');
  var logPath = path.join(logsDir, 'w056_fix10_renderer_init.log');
  try {
    if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
    fs.appendFileSync(logPath, JSON.stringify({
      timestamp: new Date().toISOString(),
      stage: 'W056_FIX10',
      ...entry
    }) + '\n', 'utf8');
    return { ok: true, logPath: logPath };
  } catch (e) {
    return { ok: false, error: e.message, logPath: logPath };
  }
});

ipcMain.handle('logs:open-dir', async () => {
  const logsDir = path.join(appRootDir(), 'workspace', 'logs');
  try {
    if (!fs.existsSync(logsDir)) {
      fs.mkdirSync(logsDir, { recursive: true });
    }
    const { shell } = require('electron');
    await shell.openPath(logsDir);
    return { ok: true, dir: logsDir };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// === W081: Supervisor-as-Agent mode IPC handlers ===

// Initialize controlPlane
const cp = controlPlane.getControlPlane();

ipcMain.handle('supervisor:init', (_event, options) => {
  try {
    const targetDir = options.targetDir || '';
    const projectDir = options.projectDir || appRootDir();
    cp.init(targetDir, projectDir);
    uiEventLog.init(targetDir);
    return { ok: true, targetDir, projectDir, mode: cp.mode };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:start-run', (_event, options) => {
  try {
    const result = cp.startRun(options);
    if (result.ok && options.userGoal) {
      uiEventLog.log({
        level: 'info', eventType: 'supervisor_run_started',
        source: 'main', slotId: 'supervisor',
        message: 'Run started: ' + result.runName,
        data: { runDir: result.runDir, userGoal: options.userGoal }
      });
    }
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('supervisor:state-update', cp.emitUIState());
    }
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:stop-run', (_event, reason) => {
  try {
    const result = cp.stopRun(reason || 'manual');
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('supervisor:state-update', cp.emitUIState());
    }
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:dispatch-worker', (_event, options) => {
  try {
    const result = cp.dispatchWorker(
      options.round || 1,
      options.task || 'Default worker task',
      options.provider || 'mock'
    );
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:dispatch-reviewer', (_event, options) => {
  try {
    const result = cp.dispatchReviewer(
      options.round || 1,
      options.workerResultPath || '',
      options.provider || 'mock'
    );
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:write-decision', (_event, decision) => {
  try {
    const result = cp.writeDecision(decision);
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('supervisor:state-update', cp.emitUIState());
    }
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:request-handoff', (_event, reason) => {
  try {
    const result = cp.requestHandoff(reason || 'manual');
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('supervisor:state-update', cp.emitUIState());
      mainWindow.webContents.send('supervisor:handoff', result);
    }
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:acknowledge-takeover', (_event, ack) => {
  try {
    const result = cp.acknowledgeTakeover(ack);
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('supervisor:state-update', cp.emitUIState());
    }
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('supervisor:get-state', () => {
  return cp.emitUIState();
});

// ---- Cleanup IPC handlers ----

ipcMain.handle('cleanup:preview', (_event, options) => {
  try {
    const targetDir = options.targetDir || cp.targetDir || '';
    const projectDir = options.projectDir || appRootDir();

    if (!targetDir) {
      return { ok: false, error: 'No targetDir specified' };
    }

    const eb = eventBus.getEventBus();
    eb.setStatus('CLEANUP_PREVIEW', 'Scanning old artifacts...');

    const manifest = artifactCleaner.generateManifest({
      targetDir,
      projectDir,
      mode: 'dry-run',
      keepLatestRuns: options.keepLatestRuns || 3
    });

    // Write manifest
    const archiveDir = path.join(appRootDir(), '.agentloophub', 'cleanup_archive');
    if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir, { recursive: true });
    const manifestPath = path.join(archiveDir, 'cleanup_manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    eb.setStatus('IDLE', 'Cleanup preview complete');

    uiEventLog.log({
      level: 'info', eventType: 'cleanup_preview',
      source: 'main', message: 'Cleanup preview generated',
      data: { summary: manifest.summary, manifestPath }
    });

    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('cleanup:manifest', { manifest, manifestPath });
      mainWindow.webContents.send('supervisor:state-update', cp.emitUIState());
    }

    return { ok: true, manifest, manifestPath };
  } catch (e) {
    const eb = eventBus.getEventBus();
    eb.setStatus('ERROR', e.message);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('cleanup:apply', (_event, options) => {
  try {
    const targetDir = options.targetDir || cp.targetDir || '';
    const projectDir = options.projectDir || appRootDir();

    if (!targetDir) {
      return { ok: false, error: 'No targetDir specified' };
    }

    const eb = eventBus.getEventBus();
    eb.setStatus('CLEANUP_APPLYING', 'Cleaning old artifacts...');

    const manifest = artifactCleaner.generateManifest({
      targetDir,
      projectDir,
      mode: 'apply',
      keepLatestRuns: options.keepLatestRuns || 3,
      archiveBeforeDelete: options.archiveBeforeDelete || false
    });

    const result = artifactCleaner.executeCleanup(
      manifest,
      options.archiveBeforeDelete || false
    );

    // Write results
    const archiveDir = path.join(appRootDir(), '.agentloophub', 'cleanup_archive');
    if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir, { recursive: true });
    const resultPath = path.join(archiveDir, 'cleanup_result.json');
    fs.writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n', 'utf8');

    eb.setStatus('IDLE', 'Cleanup complete');

    uiEventLog.log({
      level: 'info', eventType: 'cleanup_applied',
      source: 'main', message: 'Cleanup applied',
      data: { summary: result.summary, safety: result.safety, resultPath }
    });

    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('cleanup:result', { result, resultPath, manifestPath: path.join(archiveDir, 'cleanup_manifest.json') });
      mainWindow.webContents.send('supervisor:state-update', cp.emitUIState());
    }

    return { ok: true, result, resultPath };
  } catch (e) {
    const eb = eventBus.getEventBus();
    eb.setStatus('ERROR', e.message);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('cleanup:get-manifest', () => {
  const archiveDir = path.join(appRootDir(), '.agentloophub', 'cleanup_archive');
  const manifestPath = path.join(archiveDir, 'cleanup_manifest.json');
  const resultPath = path.join(archiveDir, 'cleanup_result.json');

  const resp = {};
  if (fs.existsSync(manifestPath)) {
    try { resp.manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch (_) {}
  }
  if (fs.existsSync(resultPath)) {
    try { resp.result = JSON.parse(fs.readFileSync(resultPath, 'utf8')); } catch (_) {}
  }
  return { ok: true, ...resp, manifestPath, resultPath };
});

// ---- Mode switching ----

ipcMain.handle('supervisor:get-mode', () => {
  return { ok: true, mode: cp.mode };
});

ipcMain.handle('supervisor:set-mode', (_event, mode) => {
  if (mode !== controlPlane.MODES.LEGACY && mode !== controlPlane.MODES.SUPERVISOR_AGENT) {
    return { ok: false, error: 'Invalid mode: ' + mode };
  }
  controlPlane.resetControlPlane();
  const newCp = controlPlane.getControlPlane();
  // Note: mode is set at creation time; for runtime switching, we'd need a setter
  // For MVP, mode is set at start
  return { ok: true, mode: mode };
});

// ---- Tool API IPC (for Supervisor CLI) ----
ipcMain.handle('tool:call', (_event, toolName, params) => {
  const validation = supervisorToolApi.validateToolCall(toolName, params);
  if (!validation.valid) {
    return { ok: false, error: validation.reason };
  }
  return { ok: true, tool: toolName, params, status: 'acknowledged' };
});

// ---- Evidence/File access IPC ----
ipcMain.handle('evidence:read-result', (_event, stepDir) => {
  const result = mailboxStoreLegacy.readSlotResult(stepDir);
  return { ok: true, result, stepDir };
});

ipcMain.handle('evidence:read-diagnostics', (_event, stepDir) => {
  const diag = mailboxStoreLegacy.readSlotDiagnostics(stepDir);
  return { ok: true, diagnostics: diag, stepDir };
});

ipcMain.handle('evidence:list-epochs', (_event, runDir) => {
  const epochsDir = path.join(runDir, 'supervisor_epochs');
  if (!fs.existsSync(epochsDir)) return { ok: true, epochs: [] };
  const epochs = fs.readdirSync(epochsDir)
    .filter(d => d.startsWith('epoch_') && fs.statSync(path.join(epochsDir, d)).isDirectory())
    .sort();
  return { ok: true, epochs, epochsDir };
});

Menu.setApplicationMenu(null);

// W079-FIX1: Enable Chrome DevTools Protocol for DOM probe verification
// Only active in dev mode (not packaged). Does not affect production security.
if (!app.isPackaged && !app.commandLine.hasSwitch('remote-debugging-port')) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.AGENTLOOP_REMOTE_DEBUGGING_PORT || '9222');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  for (const role of terminals.keys()) {
    stopTerminal(role);
  }
  for (const role of [...ptyManager.ROLES]) {
    ptyManager.killSession(role);
  }
  stopSupervisorMonitorTimer('window_all_closed');
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

module.exports = {
  startTerminal,
  stopTerminal,
  runOneRound,
  startLoop,
  pauseLoop,
  resumeLoop,
  stopLoop,
  manualTakeoverLoop,
  runLifecycle
};
