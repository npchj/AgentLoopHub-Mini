var path = require('path');
var fs = require('fs');

function createLoopScheduler(ctx) {
  var loopRuntimeControl = ctx.loopRuntimeControl;
  var stateManager = ctx.stateManager;
  var resolveLoopTargetDir = ctx.resolveLoopTargetDir;
  var providerDoctor = ctx.providerDoctor;
  var nowIso = ctx.nowIso;
  var providerGate = ctx.providerGate;
  var providerScopeFromIds = ctx.providerScopeFromIds;
  var getRealCliArmStateForGate = ctx.getRealCliArmStateForGate;
  var selectedRealProvidersReady = ctx.selectedRealProvidersReady;
  var uiEventLog = ctx.uiEventLog;
  var writeTextFile = ctx.writeTextFile;
  var safeTimestamp = ctx.safeTimestamp;
  var gateLogLines = ctx.gateLogLines;
  var projectRelative = ctx.projectRelative;
  var updateGateState = ctx.updateGateState;
  var fileMailboxLoop = ctx.fileMailboxLoop;
  var fix19TargetEvidence = ctx.fix19TargetEvidence;
  var autoExecutionGuard = ctx.autoExecutionGuard;
  var writeAppStateWithMonitor = ctx.writeAppStateWithMonitor;
  var schedulerRealCliPatch = ctx.schedulerRealCliPatch;
  var slotRegistry = ctx.slotRegistry;
  var updateLoopState = ctx.updateLoopState;
  var writeLoopCheckpoint = ctx.writeLoopCheckpoint;
  var appRootDir = ctx.appRootDir;
  var providerExecutor = ctx.providerExecutor;
  var runPtyPromptResultFileStep = ctx.runPtyPromptResultFileStep || providerExecutor.runPtyPromptResultFileStep;
  var runDirectRelayStep = ctx.runDirectRelayStep || providerExecutor.runDirectRelayStep;
  var runOneShotProviderTask = ctx.runOneShotProviderTask;
  var sendSlotStepStart = ctx.sendSlotStepStart;
  var sendSlotStatus = ctx.sendSlotStatus;
  var sendSlotResultIngested = ctx.sendSlotResultIngested;
  var sendSlotDispatchNext = ctx.sendSlotDispatchNext;
  var sendSlotDone = ctx.sendSlotDone;
  var sendStepHeader = ctx.sendStepHeader;
  var sendStepEnd = ctx.sendStepEnd;
  var sessionLifecycle = ctx.sessionLifecycle;
  var internalMockRunner = ctx.internalMockRunner;
  var manualArmGate = ctx.manualArmGate;
  var blockedController = ctx.blockedController;
  var runLifecycle = ctx.runLifecycle;
  var packetParser = ctx.packetParser;
  var providerAdapter = ctx.providerAdapter;
  var ptyManager = ctx.ptyManager;

  async function runOneShotFileMailboxLoop(event, options) {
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
  const providerSpecs = [
    { role: 'builder', providerId: workerProviderId },
    { role: 'auditor', providerId: reviewerProviderId },
    { role: 'supervisor', providerId: supervisorProviderId || 'mock' }
  ];
  const providerScope = providerScopeFromIds(workerProviderId, reviewerProviderId, supervisorProviderId || 'mock');
  const armState = getRealCliArmStateForGate(currentState, providerScope, targetDir, currentState.real_cli_arm_run_id || '');
  const realCliIntegrationEnabled = providerSpecs.some((spec) => providerGate.isRealLikeProvider(spec.providerId));
  const connectedRealProviderReady = selectedRealProvidersReady(providerSpecs);
  const manualAssistApproved = Boolean(options.manualAssist || currentState.manual_assist_approved || currentState.manual_takeover);
  const gateDecision = providerGate.evaluateProviderGate({
    builderProvider: workerProviderId,
    auditorProvider: reviewerProviderId,
    supervisorProvider: supervisorProviderId || 'mock',
    nextPromptReviewed: nextPromptReviewedBeforeRun,
    realCliIntegrationEnabled,
    realCliArmState: armState.realCliManualArmState,
    realCliArmReason: armState.reason || armState.canBeArmedReason,
    realCliArmExpiresAt: armState.expiresAt,
    connectedRealProviderReady,
    manualAssistApproved
  });
  gateDecision.armStateSnapshot = armState;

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
  function selectReviewerExecutionMode(providerId, cap) {
    if (providerId === 'claude' && cap && cap.oneShotReady) return 'oneshot';
    return canUsePtyPromptResultFile(providerId, cap) ? 'pty_prompt_resultfile' : 'oneshot';
  }
  function warnSoftAutomationGate(slotId, providerId, cap) {
    if (providerId === 'mock' || !cap || cap.commandFound) return;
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
  var unavailableProviders = [];
  [
    { role: 'worker', providerId: workerProviderId, cap: workerCap },
    { role: 'reviewer', providerId: reviewerProviderId, cap: reviewerCap },
    { role: 'supervisor', providerId: supervisorProviderId || 'mock', cap: supervisorCap, optional: !hasSupervisorCli }
  ].forEach(function(spec) {
    if (spec.optional || !providerGate.isRealLikeProvider(spec.providerId)) return;
    var cap = spec.cap;
    var available = Boolean(cap && (cap.commandPath || cap.commandFound) && cap.launchable !== false);
    if (!available) {
      unavailableProviders.push({
        role: spec.role,
        providerId: spec.providerId,
        reason: cap && cap.lastError || cap && cap.configuredStatus || 'COMMAND_NOT_FOUND',
        commandPath: cap && cap.commandPath || ''
      });
    }
  });
  if (unavailableProviders.length > 0) {
    var unavailableReason = 'PROVIDER_UNAVAILABLE';
    var unavailableRecovery = unavailableProviders.map(function(p) {
      return p.role + '=' + p.providerId + ' (' + p.reason + ')';
    }).join('; ');
    var unavailableDecision = Object.assign({}, gateDecision, {
      allowed: false,
      providerGateAllowed: false,
      reason: unavailableReason,
      recoveryPath: 'Provider unavailable or not launchable: ' + unavailableRecovery,
      requiresRealCliEnable: false,
      requiresRealCliArm: false
    });
    unavailableDecision.armStateSnapshot = armState;
    if (sender) {
      sender.send('terminal:data', 'supervisor', '[ProviderGate] BLOCKED: ' + unavailableReason + '\r\n');
      sender.send('terminal:data', 'supervisor', '[ProviderGate] Recovery: ' + unavailableDecision.recoveryPath + '\r\n');
    }
    const blockedState = updateGateState({
      currentState,
      builderProvider: workerProviderId,
      auditorProvider: reviewerProviderId,
      supervisorProvider: supervisorProviderId || 'mock',
      timestamp,
      gateDecision: unavailableDecision,
      status: 'BLOCKED',
      blocked: true,
      blockedReason: unavailableReason,
      targetDir
    });
    const logsDir = path.join(stateManager.workspaceDir, 'logs');
    const providerLogPath = path.join(logsDir, 'provider_unavailable_loopstart_' + safeTimestamp(timestamp) + '.log');
    writeTextFile(providerLogPath, [
      ...gateLogLines({
        roundLabel: 'loopstart',
        builderProvider: workerProviderId,
        auditorProvider: reviewerProviderId,
        supervisorProvider: supervisorProviderId || 'mock',
        nextPromptReviewed: nextPromptReviewedBeforeRun,
        realCliIntegrationEnabled,
        gateDecision: unavailableDecision,
        actionTaken: 'BLOCKED_PROVIDER_UNAVAILABLE'
      }),
      `TARGET_DIR=${targetDir}`,
      'GATE_BLOCKED=true',
      `PROVIDER_UNAVAILABLE=${JSON.stringify(unavailableProviders)}`,
      `RECOVERY_PATH=${unavailableDecision.recoveryPath}`,
      'NODE_PTY_STARTED=false',
      'REAL_CLI_STARTED=false'
    ].join('\n'));
    const finalBlockedState = stateManager.updateState({
      last_loop_log_path: projectRelative(providerLogPath),
      provider_gate_recovery_path: unavailableDecision.recoveryPath,
      partial_provider_blocked: false,
      manual_intervention_required: false,
      real_cli_started: false,
      node_pty_started: false,
      loopStatus: 'blocked',
      loopState: Object.assign({}, blockedState.loopState || currentState.loopState || {}, {
        status: 'BLOCKED',
        currentPhase: 'PROVIDER_GATE',
        recentAudit: unavailableReason,
        supervisorDecision: 'BLOCKED',
        targetDir,
        projectDir: targetDir
      }),
      currentPhase: 'PROVIDER_GATE',
      supervisorDecision: 'BLOCKED'
    });
    return {
      ok: false,
      blocked: true,
      reason: unavailableReason,
      errorCode: 'PROVIDER_UNAVAILABLE',
      unavailableProviders,
      gate: unavailableDecision,
      realCliStarted: false,
      nodePtyStarted: false,
      state: finalBlockedState,
      files: { gateLogPath: providerLogPath }
    };
  }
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
    ...schedulerRealCliPatch(armState, gateDecision),
    real_cli_started: false,
    node_pty_started: false,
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
    var planExecutionMode = selectReviewerExecutionMode(reviewerProviderId, reviewerCap);
    sendStepHeader(sender, 'auditor', stepInfo.stepName, path.join(stepDir, 'input.md'), path.join(stepDir, 'result.json'), reviewerProviderId, planExecutionMode);
    var planResult;
    if (planExecutionMode === 'pty_prompt_resultfile') {
      var lastPlanProgressAt = 0;
      planResult = await runPtyPromptResultFileStep({ role: 'auditor', providerId: reviewerProviderId, commandPath: reviewerCap ? reviewerCap.commandPath || '' : '', inputPath: path.join(stepDir, 'input.md'), outputDir: stepDir, expectedResultPath: path.join(stepDir, 'result.json'), targetDir: targetDir, timeoutMs: 600000, sender: sender, stepName: stepInfo.stepName, executionMode: 'pty_prompt_resultfile', providerCap: reviewerCap, onProgress: function(info) { var now = Date.now(); if (now - lastPlanProgressAt < 10000) return; lastPlanProgressAt = now; updateLoopState(schedulerUiPatch({ status: 'RUNNING', roundId: 0, maxRounds: sched.plannedRounds || watchdogSoftLimit, phase: 'PLANNING ' + Math.floor(info.elapsedMs / 1000) + 's', recentAudit: '-', failureCount: 0, targetDir: targetDir })); } });
    } else {
      planResult = await runOneShotProviderTask({ role: 'auditor', provider: reviewerProviderId, inputPath: path.join(stepDir, 'input.md'), outputDir: stepDir, expectedResultPath: path.join(stepDir, 'result.json'), timeoutMs: 600000, workspaceDir: stateManager.workspaceDir, projectDir: targetDir,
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
      transcriptPath: planResult.transcriptPath || null,
      combinedPtyTranscript: planResult.executionMode === 'pty_prompt_resultfile' || planResult.executionMode === 'direct_visible_pty',
      instructionSent: planResult.instructionSent || Boolean(planResult.diag && planResult.diag.instructionSent),
      readyDetected: planResult.readyDetected || Boolean(planResult.diag && planResult.diag.readyDetected),
      charsSent: planResult.diag && planResult.diag.charsSent || 0,
      sentAfterTimeout: Boolean(planResult.diag && planResult.diag.sentAfterTimeout),
      resultJsonWaitMs: planResult.diag && planResult.diag.resultJsonWaitMs || 0,
      resultJsonExists: planResult.diag && planResult.diag.resultJsonExists || planResult.resultExists,
      resultJsonValid: planResult.diag && planResult.diag.resultJsonValid || planResult.parsedJson,
      processExited: Boolean(planResult.diag && planResult.diag.processExited),
      autoApprovalSentCount: planResult.diag && planResult.diag.autoApprovalSentCount || 0,
      autoApprovalBlockedCount: planResult.diag && planResult.diag.autoApprovalBlockedCount || 0,
      lastTranscriptExcerpt: (planResult.transcript || planResult.stdout || '').slice(-500),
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

    // ---- Supervisor session lifecycle ----
    var supervisorSession = sessionLifecycle.createSession({
      role: 'supervisor',
      providerId: supervisorProviderId || 'mock',
      roundId: sched.currentRound || 1,
      contextId: 'ctx-supervisor-' + String(sched.currentRound || 1).padStart(3, '0'),
      processKind: supervisorProviderId === 'mock' ? 'internal-mock' : 'real-cli',
      syntheticPid: 'pid-supervisor-' + (sched.currentRound || 1)
    });
    stateManager.updateState({
      supervisor_session_id: supervisorSession.sessionId,
      supervisor_context_id: supervisorSession.contextId,
      previous_supervisor_sessions_destroyed: true
    });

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

        // ---- Session Lifecycle: Builder ----
        var prevBuilderSessions = sessionLifecycle.getSessionsByRound(sched.currentRound - 1);
        for (var bsi = 0; bsi < prevBuilderSessions.length; bsi++) {
          var bs = prevBuilderSessions[bsi];
          if (bs && bs.role === 'builder') sessionLifecycle.destroySession(bs.sessionId);
        }
        var builderGuard = sessionLifecycle.freshContextGuard({
          role: 'builder',
          roundId: sched.currentRound,
          providerId: workerProviderId,
          contextId: 'ctx-builder-' + String(sched.currentRound).padStart(3, '0')
        });
        var builderSession = sessionLifecycle.createSession({
          role: 'builder',
          providerId: workerProviderId,
          roundId: sched.currentRound,
          contextId: 'ctx-builder-' + String(sched.currentRound).padStart(3, '0'),
          processKind: workerProviderId === 'mock' ? 'internal-mock' : 'real-cli',
          syntheticPid: 'pid-builder-' + sched.currentRound
        });
        stateManager.updateState({
          builder_session_id: builderSession.sessionId,
          builder_context_id: builderSession.contextId,
          previous_builder_sessions_destroyed: builderGuard.previousSessionsDestroyed > 0,
          input_contract_valid: builderGuard.allowed,
          session_lifecycle_audit_written: true
        });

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
          var lastBuilderProgressAt = 0;
          builderResult = await runPtyPromptResultFileStep({
            role: 'builder',
            providerId: workerProviderId,
            commandPath: workerCap.commandPath || '',
            inputPath: path.join(currentStepDir, 'input.md'),
            outputDir: currentStepDir,
            expectedResultPath: path.join(currentStepDir, 'result.json'),
            targetDir: targetDir,
            timeoutMs: 600000,
            sender: sender,
            stepName: stepInfo.stepName,
            executionMode: 'pty_prompt_resultfile',
            providerCap: workerCap,
            onProgress: function(info) {
              var now = Date.now();
              if (now - lastBuilderProgressAt < 10000) return;
              lastBuilderProgressAt = now;
              updateLoopState(schedulerUiPatch({
                status: 'RUNNING', roundId: sched.currentRound,
                maxRounds: sched.plannedRounds || watchdogSoftLimit,
                phase: 'BUILDER_EXECUTING ' + Math.floor(info.elapsedMs / 1000) + 's',
                recentAudit: '-', failureCount: 0, targetDir: targetDir
              }));
              if (sender) sender.send('terminal:data', 'supervisor', ' ');
            }
          });
        } else if (executionMode === 'direct_visible_pty' && workerCap && workerCap.directVisiblePtyReady) {
          var lastDirectProgressAt = 0;
          builderResult = await runDirectRelayStep({
            role: 'builder',
            providerId: workerProviderId,
            commandPath: workerCap.commandPath || '',
            inputPath: path.join(currentStepDir, 'input.md'),
            outputDir: currentStepDir,
            expectedResultPath: path.join(currentStepDir, 'result.json'),
            targetDir: targetDir,
            timeoutMs: 600000,
            sender: sender,
            stepName: stepInfo.stepName,
            executionMode: 'direct_visible_pty',
            onProgress: function(info) {
              var now = Date.now();
              if (now - lastDirectProgressAt < 10000) return;
              lastDirectProgressAt = now;
              updateLoopState(schedulerUiPatch({
                status: 'RUNNING', roundId: sched.currentRound,
                maxRounds: sched.plannedRounds || watchdogSoftLimit,
                phase: 'BUILDER_EXECUTING ' + Math.floor(info.elapsedMs / 1000) + 's',
                recentAudit: '-', failureCount: 0, targetDir: targetDir
              }));
            }
          });
        } else {
          // W067: One-shot mode (legacy, still available for headless)
          builderResult = await runOneShotProviderTask({
            role: 'builder',
            provider: workerProviderId,
            inputPath: path.join(currentStepDir, 'input.md'),
            outputDir: currentStepDir,
            expectedResultPath: path.join(currentStepDir, 'result.json'),
            timeoutMs: 600000,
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
          readyDetected: builderResult.readyDetected || Boolean(builderResult.diag && builderResult.diag.readyDetected),
          charsSent: builderResult.diag && builderResult.diag.charsSent || 0,
          sentAfterTimeout: Boolean(builderResult.diag && builderResult.diag.sentAfterTimeout),
          resultJsonWaitMs: builderResult.diag && builderResult.diag.resultJsonWaitMs || 0,
          resultJsonExists: builderResult.diag && builderResult.diag.resultJsonExists || builderResult.resultExists,
          resultJsonValid: builderResult.diag && builderResult.diag.resultJsonValid || builderResult.parsedJson,
          processExited: Boolean(builderResult.diag && builderResult.diag.processExited),
          autoApprovalSentCount: builderResult.diag && builderResult.diag.autoApprovalSentCount || 0,
          autoApprovalBlockedCount: builderResult.diag && builderResult.diag.autoApprovalBlockedCount || 0,
          lastTranscriptExcerpt: (builderResult.transcript || builderResult.stdout || '').slice(-500),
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

        // ---- Session Lifecycle: Auditor ----
        var prevAuditorSessions = sessionLifecycle.getSessionsByRound(sched.currentRound - 1);
        for (var asi = 0; asi < prevAuditorSessions.length; asi++) {
          var as = prevAuditorSessions[asi];
          if (as && as.role === 'auditor') sessionLifecycle.destroySession(as.sessionId);
        }
        var auditorGuard = sessionLifecycle.freshContextGuard({
          role: 'auditor',
          roundId: sched.currentRound,
          providerId: reviewerProviderId,
          contextId: 'ctx-auditor-' + String(sched.currentRound).padStart(3, '0')
        });
        var auditorSession = sessionLifecycle.createSession({
          role: 'auditor',
          providerId: reviewerProviderId,
          roundId: sched.currentRound,
          contextId: 'ctx-auditor-' + String(sched.currentRound).padStart(3, '0'),
          processKind: reviewerProviderId === 'mock' ? 'internal-mock' : 'real-cli',
          syntheticPid: 'pid-auditor-' + sched.currentRound
        });
        stateManager.updateState({
          auditor_session_id: auditorSession.sessionId,
          auditor_context_id: auditorSession.contextId,
          previous_auditor_sessions_destroyed: auditorGuard.previousSessionsDestroyed > 0
        });

        updateLoopState(schedulerUiPatch({ status: 'RUNNING', roundId: sched.currentRound, maxRounds: sched.plannedRounds || watchdogSoftLimit, phase: isVerificationReview ? 'VERIFICATION_REVIEW' : 'AUDITOR_REVIEW', recentAudit: '-', failureCount: 0, targetDir }));
        if (sender) sender.send('terminal:data', 'supervisor', '[W071] Step: ' + stepInfo.stepName + ' | round=' + sched.currentRound + ' | mode=' + executionMode + '\r\n');
        // W076: Send slot status - Reviewer step starting
        sendSlotStepStart('reviewer', reviewerProviderId, stepInfo.stepName, sched.currentRound, null, '');
        sendSlotStatus('reviewer', { phase: 'RUNNING', currentAction: 'Reviewer 审查中 (' + reviewerProviderId + ')', stepName: stepInfo.stepName, round: sched.currentRound, provider: reviewerProviderId });
        // W074-FIX3: Log reviewer dispatch
        uiEventLog.log({ level: 'info', eventType: isVerificationReview ? 'verification_reviewer_dispatched' : 'reviewer_dispatched', source: 'scheduler', slotId: 'reviewer', providerId: reviewerProviderId, message: 'Dispatching reviewer for round ' + sched.currentRound, data: { round: sched.currentRound, reviewerProvider: reviewerProviderId, reviewTarget: stepInfo.reviewTarget || '' } });

        // W073-FIX7: Use pty_prompt_resultfile only when the reviewer capability supports it.
        var revReviewMode = selectReviewerExecutionMode(reviewerProviderId, reviewerCap);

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
            var lastReviewProgressAt = 0;
            auditResult = await runPtyPromptResultFileStep({
              role: 'auditor', providerId: reviewerProviderId,
              commandPath: reviewerCap ? reviewerCap.commandPath || '' : '',
              inputPath: path.join(attemptStepDir, 'input.md'),
              outputDir: attemptStepDir,
              expectedResultPath: attemptResultPath,
              targetDir: targetDir,
              timeoutMs: 600000,
              sender: sender,
              stepName: originalStepName + (auditAttempt > 0 ? '_retry_' + String(auditAttempt).padStart(2, '0') : ''),
              executionMode: 'pty_prompt_resultfile',
              providerCap: reviewerCap,
              onProgress: function(info) {
                var now = Date.now();
                if (now - lastReviewProgressAt < 10000) return;
                lastReviewProgressAt = now;
                updateLoopState(schedulerUiPatch({
                  status: 'RUNNING', roundId: sched.currentRound,
                  maxRounds: sched.plannedRounds || watchdogSoftLimit,
                  phase: 'AUDITOR_REVIEWING ' + Math.floor(info.elapsedMs / 1000) + 's',
                  recentAudit: '-', failureCount: 0, targetDir: targetDir
                }));
              }
            });
          } else {
            auditResult = await runOneShotProviderTask({
              role: 'auditor',
              provider: reviewerProviderId,
              inputPath: path.join(attemptStepDir, 'input.md'),
              outputDir: attemptStepDir,
              expectedResultPath: attemptResultPath,
              timeoutMs: 600000,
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
          transcriptPath: auditResult.transcriptPath || null,
          combinedPtyTranscript: auditResult.executionMode === 'pty_prompt_resultfile' || auditResult.executionMode === 'direct_visible_pty',
          instructionSent: auditResult.instructionSent || Boolean(auditResult.diag && auditResult.diag.instructionSent),
          readyDetected: auditResult.readyDetected || Boolean(auditResult.diag && auditResult.diag.readyDetected),
          charsSent: auditResult.diag && auditResult.diag.charsSent || 0,
          sentAfterTimeout: Boolean(auditResult.diag && auditResult.diag.sentAfterTimeout),
          resultJsonWaitMs: auditResult.diag && auditResult.diag.resultJsonWaitMs || 0,
          resultJsonExists: auditResult.diag && auditResult.diag.resultJsonExists || auditResult.resultExists,
          resultJsonValid: auditResult.diag && auditResult.diag.resultJsonValid || auditResult.parsedJson,
          processExited: Boolean(auditResult.diag && auditResult.diag.processExited),
          autoApprovalSentCount: auditResult.diag && auditResult.diag.autoApprovalSentCount || 0,
          autoApprovalBlockedCount: auditResult.diag && auditResult.diag.autoApprovalBlockedCount || 0,
          lastTranscriptExcerpt: (auditResult.transcript || auditResult.stdout || '').slice(-500),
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

    if (!sched) {
      if (sender) sender.send('terminal:data', 'supervisor', '[W067] LOOP ERROR: sched is undefined; cannot finalize\r\n');
      updateLoopState({ status: 'RUNTIME_ERROR', phase: 'RUNTIME_ERROR', recentAudit: '-', failureCount: 1, targetDir: targetDir });
      return { ok: false, phase: 'RUNTIME_ERROR', reason: 'SCHED_UNDEFINED_AT_FINALIZE' };
    }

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
    var isFinished = status === 'FINISHED' || sched.phase === 'DONE';
    var finalVerificationStatus = sched.verificationStatus || '';
    if (isFinished && (auditResult === 'PASS' || auditResult === 'FINISHED') && (!finalVerificationStatus || finalVerificationStatus === 'NEEDS_REVIEW')) {
      finalVerificationStatus = 'PASS';
    }

    var displayMaxRounds = sched.watchdogSoftLimit || 50;
    if (sched.done) displayMaxRounds = sched.currentRound || 1;

    updateLoopState(schedulerUiPatch({
      status: status,
      roundId: sched.currentRound || 0,
      maxRounds: sched.plannedRounds || displayMaxRounds,
      phase: sched.phase,
      recentAudit: auditResult,
      verificationStatus: finalVerificationStatus,
      failureCount: 0,
      targetDir
    }));

    var latestState = stateManager.readState();
    var latestLoopState = Object.assign({}, latestState.loopState || {}, {
      status: isFinished ? 'FINISHED' : (latestState.loopState && latestState.loopState.status || status),
      semanticStatus: isFinished ? 'COMPLETED' : (latestState.loopState && latestState.loopState.semanticStatus || latestState.semantic_status || status),
      currentPhase: isFinished ? 'DONE' : (latestState.loopState && latestState.loopState.currentPhase || sched.phase),
      progress: isFinished ? 100 : (latestState.loopState && latestState.loopState.progress || latestState.progress_percent || 0),
      completedRounds: isFinished ? (sched.currentRound || actualRounds || latestState.completed_rounds || 0) : (latestState.loopState && latestState.loopState.completedRounds || latestState.completed_rounds || 0),
      verificationStatus: finalVerificationStatus || (latestState.loopState && latestState.loopState.verificationStatus) || '',
      activeRunId: '',
      runId: runName,
      runName: runName,
      runDir: runDir,
      targetDir: targetDir,
      projectDir: targetDir,
      lastActiveRunId: runName
    });
    var shouldClearActiveRun = latestState.activeRunId === runName || latestState.activeRunName === runName;
    var gateReason = gateDecision && gateDecision.reason ? gateDecision.reason : latestState.last_gate_result;
    var gateStatus = gateDecision && gateDecision.reason ? providerGate.gateStatusFromReason(gateDecision.reason) : latestState.gate_status;
    writeAppStateWithMonitor(Object.assign({}, latestState, {
      status: isFinished ? 'FINISHED' : latestState.status,
      loopStatus: isFinished ? 'finished' : latestState.loopStatus,
      currentPhase: isFinished ? 'DONE' : latestState.currentPhase,
      semantic_status: isFinished ? 'COMPLETED' : latestState.semantic_status,
      verification_status: finalVerificationStatus || latestState.verification_status,
      progress_percent: isFinished ? 100 : latestState.progress_percent,
      completed_rounds: isFinished ? (sched.currentRound || actualRounds || latestState.completed_rounds || 0) : latestState.completed_rounds,
      finished: Boolean(isFinished),
      blocked: isFinished ? false : latestState.blocked,
      manual_intervention_required: isFinished ? false : latestState.manual_intervention_required,
      last_run_unfinished: isFinished ? false : latestState.last_run_unfinished,
      accumulated_runtime_ms: isFinished ? 0 : latestState.accumulated_runtime_ms,
      last_gate_result: gateReason,
      gate_status: gateStatus,
      activeRunId: shouldClearActiveRun ? '' : latestState.activeRunId,
      activeRunName: shouldClearActiveRun ? '' : latestState.activeRunName || '',
      activeRunDir: shouldClearActiveRun ? '' : latestState.activeRunDir || '',
      activeRunRoot: shouldClearActiveRun ? '' : latestState.activeRunRoot || '',
      activeRunTargetDir: shouldClearActiveRun ? '' : latestState.activeRunTargetDir || '',
      lastActiveRunId: runName,
      lastActiveRunName: runName,
      lastActiveRunDir: runDir,
      lastActiveRunTargetDir: targetDir,
      loopState: latestLoopState,
      displayedLoopState: latestLoopState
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

    // ---- Session Lifecycle: Cleanup ----
    ['builder', 'auditor', 'supervisor'].forEach(function(role) {
      var sessions = sessionLifecycle.getSessionsByRound(sched.currentRound);
      for (var si = 0; si < sessions.length; si++) {
        var s = sessions[si];
        if (s && s.role === role) sessionLifecycle.destroySession(s.sessionId);
      }
    });

    var now = new Date().toISOString();
    stateManager.updateState({
      builder_session_destroyed_at: now,
      auditor_session_destroyed_at: now,
      supervisor_session_destroyed_at: now
    });

    // 项目完成时清空 blocked_history 和累计时间
    if (isFinished) {
      try { blockedController.clearBlockedHistory(stateManager.workspaceDir); } catch (_) {}
      stateManager.updateState({ accumulated_runtime_ms: 0, last_run_unfinished: false });
    }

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

    // Kill PTY sessions to prevent zombie processes
    try { ptyManager.killSessionForDirectRelay('builder'); } catch (_) {}
    try { ptyManager.killSessionForDirectRelay('auditor'); } catch (_) {}

    if (sender) {
      sender.send('terminal:data', 'supervisor', '[W067] Loop finalized: phase=' + sched.phase + ' status=' + status + '\r\n');
      try { sender.send('supervisor:state-update', { eventBusState: { status: status, phase: sched.phase }, runState: { currentRound: sched.currentRound, currentPhase: sched.phase } }); } catch (_) {}
    }

    return result;
  }
}

  return {
    run: runOneShotFileMailboxLoop
  };
}

module.exports = { createLoopScheduler };
