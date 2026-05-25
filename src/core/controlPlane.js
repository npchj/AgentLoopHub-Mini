// W081: Control Plane - Main orchestration for supervisor_agent_mode
// Replaces legacy fileMailboxLoop as primary controller
// Coordinates: slotRuntime, supervisorToolApi, mailboxStore, supervisorEpochManager
// NOT for model intelligence decisions - that's the Supervisor CLI's job

const path = require('path');
const fs = require('fs');
const mailboxStore = require('./mailboxStore');
const slotRuntime = require('./slotRuntime');
const supervisorToolApi = require('./supervisorToolApi');
const supervisorEpochManager = require('./supervisorEpochManager');
const permissionGuard = require('./permissionGuard');
const eventBus = require('./eventBus');
const uiEventLog = require('../loop/uiEventLog');

function nowIso() { return new Date().toISOString(); }

// ---- Mode constants ----
const MODES = {
  LEGACY: 'legacy_scheduler',
  SUPERVISOR_AGENT: 'supervisor_agent_mode'
};

function createControlPlane(options = {}) {
  const state = {
    mode: options.mode || MODES.LEGACY,
    targetDir: options.targetDir || '',
    projectDir: options.projectDir || '',
    activeRunDir: null,
    activeRunId: null,
    currentRound: 0,
    currentPhase: 'IDLE',
    maxRounds: options.maxRounds || 3,
    maxEpochs: options.maxEpochs || 3,
    ttlMinutes: options.ttlMinutes || 10,
    epochManager: null,
    permissionCtx: null,
    eb: eventBus.getEventBus(),
    workerResult: null,
    reviewerResult: null,
    supervisorDecision: null,
    startTime: null,
    running: false,
    stopRequested: false
  };

  // ---- Init ----
  function init(targetDir, projectDir) {
    state.targetDir = targetDir;
    state.projectDir = projectDir;
    state.permissionCtx = permissionGuard.createGuardContext(
      mailboxStore.shortId(), targetDir, projectDir
    );
    uiEventLog.init(targetDir);
    return state;
  }

  // ---- Start run ----
  function startRun(options = {}) {
    if (state.running) return { ok: false, reason: 'Already running' };

    const targetDir = options.targetDir || state.targetDir;
    const projectDir = options.projectDir || state.projectDir;

    if (!targetDir) return { ok: false, reason: 'No targetDir specified' };

    // Ensure targetDir exists
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    // Create runDir
    const { runDir, runName, runRoot } = mailboxStore.createRunDir(targetDir);
    state.activeRunDir = runDir;
    state.activeRunId = runName;
    state.currentRound = 0;
    state.currentPhase = 'INIT';
    state.startTime = nowIso();
    state.stopRequested = false;
    state.running = true;

    // Init uiEventLog
    uiEventLog.init(targetDir);
    uiEventLog.setRunId(runName);

    // Write user goal
    const userGoal = options.userGoal || 'Default task for supervisor_agent_mode MVP';
    mailboxStore.writeUserGoal(runDir, userGoal);

    // Write state
    mailboxStore.writeStateJson(runDir, {
      targetDir, projectDir, runName, runDir,
      mode: state.mode,
      maxRounds: options.maxRounds || state.maxRounds,
      maxEpochs: options.maxEpochs || state.maxEpochs,
      startedAt: state.startTime
    });

    // Create epoch manager
    state.epochManager = supervisorEpochManager.createEpochManager(runDir, {
      startEpoch: 1,
      triggers: { maxRounds: options.maxRounds || state.maxRounds }
    });

    // Log event
    state.eb.emit('run:started', {
      runDir, runName, targetDir, mode: state.mode,
      message: 'Run started in ' + state.mode + ' mode'
    });

    uiEventLog.log({
      level: 'info', eventType: 'run_started',
      source: 'controlPlane', slotId: 'supervisor',
      message: 'Run started: ' + runName, data: { runDir, targetDir }
    });

    return { ok: true, runDir, runName, targetDir };
  }

  // ---- Stop run ----
  function stopRun(reason = 'manual') {
    state.stopRequested = true;
    state.running = false;

    // Stop all active sessions
    for (const slotId of ['worker', 'reviewer', 'supervisor']) {
      slotRuntime.removeSession(slotId);
    }

    state.eb.emit('run:stopped', { reason, message: 'Run stopped: ' + reason });
    uiEventLog.log({
      level: 'info', eventType: 'run_stopped',
      source: 'controlPlane', message: 'Run stopped: ' + reason
    });

    return { ok: true, reason };
  }

  // ---- Check TTL ----
  function checkTTL() {
    if (!state.startTime) return false;
    const elapsed = (Date.now() - new Date(state.startTime).getTime()) / 60000;
    return elapsed >= state.ttlMinutes;
  }

  // ---- Dispatch Worker ----
  function dispatchWorker(round, task, provider = 'mock') {
    const stepName = '01_builder_round_' + String(round).padStart(3, '0');
    const stepDir = mailboxStore.ensureStepDir(state.activeRunDir, stepName);

    // Write input
    mailboxStore.writeSlotInput(stepDir, task);

    // Log tool call
    supervisorToolApi.logToolCall(state.activeRunDir, 'tool_worker_' + round, 'call_worker',
      { task, round, provider }, { status: 'dispatched' });

    // Spawn worker slot
    const result = slotRuntime.spawnSlotPty('worker', {
      provider,
      cwd: state.targetDir,
      stepDir,
      command: `echo "Worker round ${round} - ${task}"`,
      onData: (data) => { state.eb.emit('worker:data', { data, round }); },
      onExit: (exitInfo) => { state.eb.emit('worker:exit', { exitInfo, round }); }
    });

    state.currentPhase = 'BUILDER';
    state.eb.setStatus('RUNNING', 'Worker dispatched');

    uiEventLog.log({
      level: 'info', eventType: 'worker_dispatched',
      source: 'controlPlane', slotId: 'worker',
      message: 'Worker round ' + round + ' dispatched',
      data: { round, provider, pid: result.pid }
    });

    return { ok: result.ok, stepDir, stepName, pid: result.pid, error: result.error };
  }

  // ---- Dispatch Reviewer ----
  function dispatchReviewer(round, workerResultPath, provider = 'mock') {
    const stepName = '02_auditor_review_' + String(round).padStart(3, '0');
    const stepDir = mailboxStore.ensureStepDir(state.activeRunDir, stepName);

    // Write input
    let reviewTask = 'Review the builder output for round ' + round;
    if (workerResultPath && fs.existsSync(workerResultPath)) {
      reviewTask += '\n\nWorker result:\n' + fs.readFileSync(workerResultPath, 'utf8');
    }
    mailboxStore.writeSlotInput(stepDir, reviewTask);

    // Log tool call
    supervisorToolApi.logToolCall(state.activeRunDir, 'tool_reviewer_' + round, 'call_reviewer',
      { workerResultPath, round }, { status: 'dispatched' });

    // Spawn reviewer slot
    const result = slotRuntime.spawnSlotPty('reviewer', {
      provider,
      cwd: state.targetDir,
      stepDir,
      command: `echo "Reviewer round ${round} - checking Worker output"`,
      onData: (data) => { state.eb.emit('reviewer:data', { data, round }); },
      onExit: (exitInfo) => { state.eb.emit('reviewer:exit', { exitInfo, round }); }
    });

    state.currentPhase = 'AUDITOR';
    state.eb.setStatus('REVIEWING', 'Reviewer dispatched');

    uiEventLog.log({
      level: 'info', eventType: 'reviewer_dispatched',
      source: 'controlPlane', slotId: 'reviewer',
      message: 'Reviewer round ' + round + ' dispatched',
      data: { round, provider, pid: result.pid }
    });

    return { ok: result.ok, stepDir, stepName, pid: result.pid, error: result.error };
  }

  // ---- Write decision ----
  function writeDecision(decision) {
    state.supervisorDecision = decision;
    state.currentPhase = decision.nextAction || 'DONE';

    const decisionFile = path.join(state.activeRunDir, 'supervisor_decision.json');
    mailboxStore.writeJsonFile(decisionFile, {
      type: 'supervisor_decision',
      decision: decision.decision || '',
      nextAction: decision.nextAction || '',
      reason: decision.reason || '',
      round: state.currentRound,
      timestamp: nowIso()
    });

    supervisorToolApi.logToolCall(state.activeRunDir, 'tool_decision', 'write_decision',
      decision, { status: 'written' });

    if (decision.decision === 'DONE' || decision.decision === 'FINISHED') {
      state.eb.setStatus('FINISHED', 'Supervisor marked done');
      state.eb.setProgress(100);
      state.running = false;
    }

    uiEventLog.log({
      level: 'info', eventType: 'supervisor_decision',
      source: 'controlPlane', slotId: 'supervisor',
      message: 'Decision: ' + (decision.decision || 'UNKNOWN'),
      data: decision
    });

    return { ok: true, decision };
  }

  // ---- Request handoff ----
  function requestHandoff(reason = 'manual') {
    if (!state.epochManager) return { ok: false, reason: 'No epoch manager' };
    state.eb.setStatus('SUPERVISOR_HANDOFF', 'Epoch handoff in progress');

    const { handoff, epochDir, newEpoch } = state.epochManager.performHandoff(reason);

    uiEventLog.log({
      level: 'info', eventType: 'supervisor_handoff',
      source: 'controlPlane', slotId: 'supervisor',
      message: 'Epoch handoff ' + (newEpoch - 1) + ' -> ' + newEpoch,
      data: handoff
    });

    return { ok: true, handoff, epochDir, newEpoch };
  }

  // ---- Acknowledge takeover ----
  function acknowledgeTakeover(ack) {
    if (!state.epochManager) return { ok: false, reason: 'No epoch manager' };

    const validation = state.epochManager.validateTakeoverAck(ack);
    if (!validation.valid) return validation;

    state.epochManager.writeTakeoverAck(ack);
    state.eb.setStatus('RUNNING', 'Takeover acknowledged, epoch ' + state.epochManager.getCurrentEpoch());

    return { ok: true };
  }

  // ---- Cleanup preview ----
  function requestCleanupPreview(cleanupTargetDir) {
    state.eb.setStatus('CLEANUP_PREVIEW', 'Scanning old artifacts...');
    const artifactCleaner = require('./artifactCleaner');
    const manifest = artifactCleaner.generateManifest({
      targetDir: cleanupTargetDir || state.targetDir,
      projectDir: state.projectDir,
      mode: 'dry-run',
      keepLatestRuns: 3
    });

    if (state.activeRunDir) {
      mailboxStore.writeCleanupManifest(state.activeRunDir, manifest);
    }

    state.eb.setStatus('IDLE', 'Cleanup preview complete');
    return { ok: true, manifest };
  }

  // ---- Get state ----
  function getState() {
    return {
      mode: state.mode,
      targetDir: state.targetDir,
      activeRunDir: state.activeRunDir,
      activeRunId: state.activeRunId,
      currentRound: state.currentRound,
      currentPhase: state.currentPhase,
      running: state.running,
      currentEpoch: state.epochManager ? state.epochManager.getCurrentEpoch() : 0,
      roundsInEpoch: state.epochManager ? state.epochManager.getRoundsInEpoch() : 0,
      supervisorDecision: state.supervisorDecision
    };
  }

  // ---- Emit to UI ----
  function emitUIState() {
    const s = getState();
    return {
      runState: s,
      eventBusState: state.eb.getState()
    };
  }

  return {
    init, startRun, stopRun, checkTTL,
    dispatchWorker, dispatchReviewer,
    writeDecision, requestHandoff, acknowledgeTakeover,
    requestCleanupPreview,
    getState, emitUIState,
    get mode() { return state.mode; },
    get targetDir() { return state.targetDir; },
    get activeRunDir() { return state.activeRunDir; },
    get currentRound() { return state.currentRound; },
    get running() { return state.running; }
  };
}

// Singleton
let _instance = null;
function getControlPlane() {
  if (!_instance) {
    _instance = createControlPlane({
      mode: MODES.SUPERVISOR_AGENT,
      maxRounds: 1,
      maxEpochs: 2,
      ttlMinutes: 10
    });
  }
  return _instance;
}

function resetControlPlane() {
  _instance = null;
}

module.exports = {
  MODES,
  createControlPlane,
  getControlPlane,
  resetControlPlane
};
