var path = require('path');
var fs = require('fs');

function createProviderExecutor(ctx) {
  var ptyManager = ctx.ptyManager;
  var fileMailboxLoop = ctx.fileMailboxLoop;
  var loopRuntimeControl = ctx.loopRuntimeControl;
  var uiEventLog = ctx.uiEventLog;
  var fix19TargetEvidence = ctx.fix19TargetEvidence;
  var stateManager = ctx.stateManager;
  var nowIso = ctx.nowIso;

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

  function sendMirror(sender, role, stepName, text) {
    if (!sender) return;
    var prefix = '[MIRROR][' + role + '][' + (stepName || 'step') + '] ';
    sender.send('terminal:data', role, prefix + text);
  }

  function sendMirrorStart(sender, role, stepName, inputPath, resultPath) {
    if (!sender) return;
    sender.send('terminal:data', role, '\r\n\u2550\u2550\u2550\u2550\u2550\u2550\u2550 [MIRROR][' + role + '][' + stepName + '] STARTED \u2550\u2550\u2550\u2550\u2550\u2550\u2550');
    sender.send('terminal:data', role, '\r\n[MIRROR] input.md: ' + (inputPath || ''));
    sender.send('terminal:data', role, '\r\n[MIRROR] result.json: ' + (resultPath || ''));
  }

  function sendMirrorEnd(sender, role, stepName, status, durationMs) {
    if (!sender) return;
    sender.send('terminal:data', role, '\r\n\u2550\u2550\u2550\u2550\u2550\u2550\u2550 [MIRROR][' + role + '][' + stepName + '] FINISHED status=' + status + ' duration=' + (durationMs || 0) + 'ms \u2550\u2550\u2550\u2550\u2550\u2550\u2550\r\n');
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

  function cleanupOpenCodeWorktreeFiles(targetDir) {
    try {
      var fsMod = require('fs');
      var pathMod = require('path');
      var entries = fsMod.readdirSync(targetDir, { withFileTypes: true });
      for (var i = 0; i < entries.length; i++) {
        var name = entries[i].name;
        if (entries[i].isFile() && name.startsWith('.opencode-worktree-')) {
          fsMod.unlinkSync(pathMod.join(targetDir, name));
        }
      }
    } catch (_) {}
  }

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

  function buildResultJsonReminderInstruction(resultPath, evidenceFound, role, inputPath, targetDir) {
    var isBuilder = role === 'builder';
    var hasEvidence = Boolean(String(evidenceFound || '').trim());
    if (isBuilder && !hasEvidence) {
      return [
        '',
        '=== REMINDER: RESULT.JSON STILL MISSING ===',
        'Business evidence has NOT been detected yet.',
        'Do not claim BUILDER_DONE and do not write a success result.json until the requested business files are actually created.',
        '',
        'Continue the task from:',
        inputPath || '',
        '',
        'First create or modify the required business files inside targetDir:',
        targetDir || '',
        '',
        'After the business files exist, write an accurate result.json to:',
        resultPath,
        '',
        'If you cannot create the requested business files, write result.json with status BLOCKED or FAILED and explain known_issues.',
        'Do not list files_changed unless those files really exist on disk.'
      ].join('\r\n');
    }
    if (!isBuilder) {
      return [
        '',
        '=== REMINDER: RESULT.JSON STILL MISSING ===',
        'Read the task file and write the required role-specific JSON result to:',
        resultPath,
        '',
        'Task file:',
        inputPath || '',
        '',
        'Use the schema required by the task file. Do not write Markdown and do not use the builder_result schema unless the task asks for it.',
        'After writing result.json, say "Done".'
      ].join('\r\n');
    }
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

  async function runDirectRelayStep(params) {
    var role = params.role, providerId = params.providerId, commandPath = params.commandPath;
    var inputPath = params.inputPath, outputDir = params.outputDir;
    var expectedResultPath = params.expectedResultPath, targetDir = params.targetDir;
    var timeoutMs = params.timeoutMs, sender = params.sender;
    var stepName = params.stepName, executionMode = params.executionMode;
    var onProgress = params.onProgress;

    if (!sender) return { ok: false, error: 'NO_SENDER', stepName: stepName };

    sender.send('terminal:data', role, '\r\n' + '='.repeat(60) + '\r\n');
    sender.send('terminal:data', role, '[DIRECT][' + role + '][' + stepName + '] START\r\n');
    sender.send('terminal:data', role, '[DIRECT] provider=' + providerId + ' | mode=' + executionMode + '\r\n');
    sender.send('terminal:data', role, '[DIRECT] cwd=' + targetDir + '\r\n');
    sender.send('terminal:data', role, '[DIRECT] input.md=' + inputPath + '\r\n');
    sender.send('terminal:data', role, '[DIRECT] result.json=' + expectedResultPath + '\r\n');
    sender.send('terminal:data', role, '='.repeat(60) + '\r\n\r\n');

    var resolved = ptyManager.resolveProviderExecutable(providerId, commandPath);
    if (!resolved || !resolved.execPath) {
      sender.send('terminal:data', role, '[DIRECT] ERROR: Cannot resolve executable for ' + providerId + '\r\n');
      return {
        ok: false, role: role, providerId: providerId, commandPath: commandPath, outputDir: outputDir,
        errorCode: 'PROVIDER_EXECUTABLE_RESOLVE_FAILED',
        error: 'Cannot resolve executable path for ' + providerId,
        transcript: '', readyDetected: false, instructionSent: false
      };
    }

    var diag = {
      readyDetected: false, instructionSent: false, sendTime: 0, charsSent: 0,
      pasteMode: 'plain', sentAfterTimeout: false, resultJsonWaitMs: 0,
      resultJsonExists: false, resultJsonValid: false, processExited: false,
      combinedPtyTranscript: true
    };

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
        ok: false, role: role, providerId: providerId, commandPath: commandPath, outputDir: outputDir,
        errorCode: 'PTY_SPAWN_FAILED', error: e.message,
        transcript: '', readyDetected: false, instructionSent: false
      };
    }

    var transcript = '';
    ptyManager.onData(role, function(data) {
      transcript += data;
      try { sender.send('terminal:data', role, data); } catch (_) {}
    });

    var exitResult = { exitCode: null, signal: null };
    ptyManager.onExit(role, function(r) { exitResult = r; diag.processExited = true; });

    sender.send('terminal:data', 'supervisor', '[DIRECT] PTY started PID=' + (session ? session.pid : '?') + '. Detecting ready prompt...\r\n');

    var readyStart = Date.now();
    var readyTimeout = 15000;
    var hasOutput = false;
    diag.readyDetected = false;

    var readyPatterns = {
      opencode: ['Ask anything', 'opencode', '> '],
      claude: ['Claude Code', 'claude', '> ', '\u256d'],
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
        ok: false, role: role, providerId: providerId, commandPath: commandPath, outputDir: outputDir,
        errorCode: 'DIRECT_RELAY_INPUT_SEND_FAILED',
        error: writeResult.error, transcript: transcript,
        readyDetected: diag.readyDetected, instructionSent: false,
        diag: diag
      };
    }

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
          ok: false, role: role, providerId: providerId, commandPath: commandPath, outputDir: outputDir,
          errorCode: 'USER_STOPPED', error: 'Loop stop requested',
          transcript: transcript, readyDetected: diag.readyDetected,
          instructionSent: true, diag: diag
        };
      }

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

      if (typeof onProgress === 'function') {
        try { onProgress({ role: role, elapsedMs: Date.now() - resultWaitStart, maxWait: maxWait }); } catch (_) {}
      }

      cleanupOpenCodeWorktreeFiles(targetDir);
      await new Promise(function(r) { setTimeout(r, pollInterval); });
    }

    diag.resultJsonWaitMs = Date.now() - resultWaitStart;

    var finalTranscript = ptyManager.getDirectRelayTranscript(role) || transcript;
    var exitCode = exitResult.exitCode;
    var durationMs = Date.now() - readyStart;
    var autoApprovalSummary = ptyManager.getAutoApprovalState(role) || {};
    diag.autoApprovalSentCount = autoApprovalSummary.sentCount || 0;
    diag.autoApprovalBlockedCount = autoApprovalSummary.blockedCount || 0;

    var transcriptPath = path.join(outputDir, 'transcript.txt');
    fileMailboxLoop.writeTranscriptTxt(outputDir, finalTranscript);
    if (finalTranscript) fileMailboxLoop.writeStdoutTxt(outputDir, finalTranscript);

    if (resultJsonDetected && ptyManager.isDirectRelayRunning(role)) {
      sender.send('terminal:data', 'supervisor', '[DIRECT] result.json detected. Sending graceful exit...\r\n');
      try { ptyManager.killSessionForDirectRelay(role); } catch (_) {}
      cleanupOpenCodeWorktreeFiles(targetDir);
      await new Promise(function(r) { setTimeout(r, 2000); });
    }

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

    sender.send('terminal:data', role, '\r\n' + '='.repeat(60) + '\r\n');
    sender.send('terminal:data', role, '[DIRECT][' + role + '][' + stepName + '] FINISHED\r\n');
    sender.send('terminal:data', role, '[DIRECT] resultStatus=' + resultStatus + ' | exitCode=' + exitCode + ' | duration=' + durationMs + 'ms | wait=' + diag.resultJsonWaitMs + 'ms\r\n');
    sender.send('terminal:data', role, '='.repeat(60) + '\r\n');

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

  async function runPtyPromptResultFileStep(params) {
    var role = params.role, providerId = params.providerId, commandPath = params.commandPath;
    var inputPath = params.inputPath, outputDir = params.outputDir;
    var expectedResultPath = params.expectedResultPath, targetDir = params.targetDir;
    var timeoutMs = params.timeoutMs, sender = params.sender;
    var stepName = params.stepName, executionMode = params.executionMode;
    var providerCap = params.providerCap;
    var onProgress = params.onProgress;

    if (!sender) return { ok: false, error: 'NO_SENDER', stepName: stepName };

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
      return { ok: false, role: legacyRole, providerId: providerId, commandPath: commandPath, outputDir: outputDir, errorCode: 'PROVIDER_EXECUTABLE_RESOLVE_FAILED', error: resolveErr, executionMode: 'pty_prompt_resultfile', transcript: '' };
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
      stateManager.updateState({
        provider_real_invocation: true,
        real_cli_started: true,
        node_pty_started: true,
        real_cli_last_started_at: nowIso(),
        real_cli_last_provider: providerId,
        real_cli_last_role: legacyRole
      });
    } catch (e) {
      sender.send('terminal:data', legacyRole, '[PTY-AUTO] ERROR: PTY spawn failed: ' + e.message + '\r\n');
      uiEventLog.log({ level: 'error', eventType: 'auto_adapter_failed', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'PTY spawn failed: ' + e.message });
      stateManager.updateState({
        provider_real_invocation: true,
        real_cli_started: false,
        node_pty_started: false,
        real_cli_last_spawn_error: e.message,
        real_cli_last_provider: providerId,
        real_cli_last_role: legacyRole
      });
      return { ok: false, role: legacyRole, providerId: providerId, commandPath: commandPath, outputDir: outputDir, errorCode: 'PTY_SPAWN_FAILED', error: e.message, executionMode: 'pty_prompt_resultfile', transcript: '' };
    }

    var diag = { readyDetected: false, instructionSent: false, sendTime: 0, charsSent: 0,
      pasteMode: 'write', resultJsonWaitMs: 0, resultJsonExists: false,
      resultJsonValid: false, processExited: false, combinedPtyTranscript: true,
      exitCode: null, reminderCount: 0 };

    ptyManager.onExit(legacyRole, function(r) {
      diag.processExited = true;
      if (r && r.exitCode !== undefined) { diag.exitCode = r.exitCode; }
    });

    var accumulatedTranscript = '';
    ptyManager.onData(legacyRole, function(data) {
      accumulatedTranscript += data;
      try { sender.send('terminal:data', legacyRole, data); } catch (_) {}
    });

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
      return { ok: false, role: legacyRole, providerId: providerId, commandPath: commandPath, outputDir: outputDir, errorCode: 'PTY_SEND_FAILED', error: writeResult.error, executionMode: 'pty_prompt_resultfile', transcript: accumulatedTranscript || ptyManager.getDirectRelayTranscript(legacyRole) || '', readyDetected: diag.readyDetected, instructionSent: false };
    }
    uiEventLog.log({ level: 'info', eventType: 'prompt_injection_done', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Prompt injected (' + diag.charsSent + ' chars)', data: { stepDir: outputDir } });

    uiEventLog.log({ level: 'info', eventType: 'result_json_wait_started', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Polling for result.json (timeout=' + (timeoutMs || 300000) + 'ms)', data: { stepDir: outputDir, resultPath: expectedResultPath, timeoutMs: timeoutMs || 300000, inputPath: inputPath } });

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
        return { ok: false, role: legacyRole, providerId: providerId, commandPath: commandPath, outputDir: outputDir, errorCode: 'USER_STOPPED', error: 'Loop stop requested', executionMode: 'pty_prompt_resultfile', transcript: ptyManager.getDirectRelayTranscript(legacyRole) || '', readyDetected: diag.readyDetected, instructionSent: true };
      }
      if (fs.existsSync(expectedResultPath)) {
        try { resultJsonContent = JSON.parse(fs.readFileSync(expectedResultPath, 'utf8')); resultJsonDetected = true; diag.resultJsonExists = true; diag.resultJsonValid = true; uiEventLog.log({ level: 'info', eventType: 'result_json_schema_valid', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'result.json valid', data: { stepDir: outputDir, type: resultJsonContent.type, status: resultJsonContent.status } }); break; }
        catch (_) { diag.resultJsonExists = true; diag.resultJsonValid = false; }
      }
      if (!resultJsonDetected && reminderCount < maxReminders) {
        var elapsed = Date.now() - resultWaitStart;
        if (!evidenceChecked && elapsed > 20000) {
          evidenceChecked = true;
          try {
            var recentFiles = [];
            scanRecentBusinessFiles(targetDir, resultWaitStart - 10000, function(fp) { var rel = path.relative(targetDir, fp); if (!rel.startsWith('.agentloophub') && !rel.startsWith('..')) recentFiles.push(rel); });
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
            scanRecentBusinessFiles(targetDir, resultWaitStart - 5000, function(fp) { var rel = path.relative(targetDir, fp); if (!rel.startsWith('.agentloophub') && !rel.startsWith('..')) rf2.push(rel); });
            evidenceNow = rf2.join(', ');
          } catch (_) {}
          reminderCount++; lastReminderAt = Date.now();
          var reminderText = buildResultJsonReminderInstruction(expectedResultPath, evidenceNow, role, inputPath, targetDir);
          sender.send('terminal:data', 'supervisor', '[PTY-AUTO] RESULT JSON REMINDER #' + reminderCount + '\r\n');
          uiEventLog.log({ level: 'warn', eventType: 'result_json_reminder_sent', source: 'scheduler', slotId: slotId, providerId: providerId, message: 'Reminder #' + reminderCount + ' sent', data: { stepDir: outputDir, resultPath: expectedResultPath, reminderCount: reminderCount, evidenceFiles: evidenceNow } });
          ptyManager.sendDirectRelayInstruction(legacyRole, reminderText);
          if (fs.existsSync(expectedResultPath)) {
            try { resultJsonContent = JSON.parse(fs.readFileSync(expectedResultPath, 'utf8')); resultJsonDetected = true; diag.resultJsonExists = true; diag.resultJsonValid = true; uiEventLog.log({ level: 'info', eventType: 'result_json_found_after_reminder', source: 'scheduler', message: 'result.json found after reminder' }); break; } catch (_) {}
          }
        }
      }
      if (diag.processExited && !ptyManager.isDirectRelayRunning(legacyRole)) {
        if (fs.existsSync(expectedResultPath)) {
          try { resultJsonContent = JSON.parse(fs.readFileSync(expectedResultPath, 'utf8')); resultJsonDetected = true; diag.resultJsonExists = true; diag.resultJsonValid = true; } catch (_) {}
        }
        break;
      }
      if (typeof onProgress === 'function') {
        try { onProgress({ role: legacyRole, elapsedMs: Date.now() - resultWaitStart, maxWait: maxWait }); } catch (_) {}
      }

      cleanupOpenCodeWorktreeFiles(targetDir);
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
    return { ok: outcome.ok, role: legacyRole, providerId: providerId, commandPath: commandPath, outputDir: outputDir, resultPath: expectedResultPath, stdoutPath: path.join(outputDir, 'stdout.txt'), transcriptPath: transcriptPath, stderrPath: path.join(outputDir, 'stderr.txt'), resultJson: resultJsonContent, resultJsonDetected: resultJsonDetected, resultExists: resultJsonDetected, parsedJson: resultJsonDetected, exitCode: diag.exitCode, durationMs: durationMs, transcript: finalTranscript, stdout: finalTranscript, stderr: '', instructionSent: diag.instructionSent, readyDetected: diag.readyDetected, providerRaw: providerId, providerNormalized: providerId, providerPath: commandPath, errorCode: finalErrorCode, error: finalErrorCode ? (finalErrorCode + ' waitMs=' + diag.resultJsonWaitMs + ' reminders=' + diag.reminderCount) : null, command: commandPath ? ('"' + commandPath + '" [pty_prompt_resultfile]') : '[pty]', commandUsed: 'pty_prompt_resultfile:' + providerId, capability: { available: true, mode: 'pty_prompt_resultfile' }, executionMode: 'pty_prompt_resultfile', spawnDiag: { originalCommandPath: commandPath, commandKind: 'pty_direct_relay', usedCmdExeWrapper: false, cwdUsedForSpawn: targetDir, exitCode: diag.exitCode }, diag: diag };
  }

  return {
    sendStepHeader: sendStepHeader,
    sendStepResult: sendStepResult,
    sendStepEnd: sendStepEnd,
    sendMirror: sendMirror,
    sendMirrorStart: sendMirrorStart,
    sendMirrorEnd: sendMirrorEnd,
    buildDirectRelayInstruction: buildDirectRelayInstruction,
    scanRecentBusinessFiles: scanRecentBusinessFiles,
    buildPtyAutoInstruction: buildPtyAutoInstruction,
    buildResultJsonReminderInstruction: buildResultJsonReminderInstruction,
    runDirectRelayStep: runDirectRelayStep,
    runPtyPromptResultFileStep: runPtyPromptResultFileStep
  };
}

module.exports = { createProviderExecutor };
