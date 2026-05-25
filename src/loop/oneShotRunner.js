const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

let _providerDoctor = null;
function getProviderDoctor() {
  if (!_providerDoctor) {
    try { _providerDoctor = require('./providerDoctor'); } catch (_) { _providerDoctor = null; }
  }
  return _providerDoctor;
}

function detectOneShotCapability(providerId, commandPath, cwd) {
  if (!commandPath || !fs.existsSync(commandPath)) {
    return Promise.resolve({ available: false, reason: 'COMMAND_NOT_FOUND', commandPath: commandPath || '' });
  }
  var isWindowsCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(commandPath);

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let child;
    try {
      // W067-FIX4: Use shell:true for .cmd/.bat on Windows
      child = spawn(commandPath, ['--help'], {
        cwd: cwd || process.cwd(),
        shell: isWindowsCmd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: Object.assign({}, process.env)
      });
    } catch (e) {
      resolve({ available: false, reason: 'COMMAND_SPAWN_FAILED: ' + e.message, commandPath, isWindowsCmd });
      return;
    }
    const timer = setTimeout(() => {
      if (child && !child.killed) try { child.kill(); } catch (_) {}
      resolve({ available: false, reason: 'HELP_TIMEOUT', commandPath });
    }, 15000);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ available: false, reason: 'SPAWN_ERROR: ' + e.message, commandPath });
    });
    child.on('close', () => {
      clearTimeout(timer);
      const helpText = (stdout + stderr).toLowerCase();
      if (providerId === 'claude') {
        const hasPrint = helpText.includes('--print') || helpText.includes('-p');
        const hasFile = helpText.includes('--file');
        if (hasPrint) {
          resolve({ available: true, mode: 'print_arg', command: '--print', helpExcerpt: stdout.slice(0, 500), commandPath });
        } else if (hasFile) {
          resolve({ available: true, mode: 'file_arg', command: '--file', helpExcerpt: stdout.slice(0, 500), commandPath });
        } else {
          resolve({ available: false, reason: 'CLAUDE_ONE_SHOT_UNAVAILABLE: no --print or --file', helpExcerpt: stdout.slice(0, 500), commandPath });
        }
      } else if (providerId === 'opencode') {
        const hasRun = helpText.includes('run ');
        if (hasRun) {
          resolve({ available: true, mode: 'run', command: 'run', helpExcerpt: stdout.slice(0, 500), commandPath });
        } else {
          resolve({ available: false, reason: 'OPENCODE_ONE_SHOT_UNAVAILABLE: no run command', helpExcerpt: stdout.slice(0, 500), commandPath });
        }
      } else if (providerId === 'codex') {
        const hasExec = helpText.includes('exec');
        if (hasExec) {
          resolve({ available: true, mode: 'exec', command: 'exec', helpExcerpt: stdout.slice(0, 500), commandPath });
        } else {
          resolve({ available: false, reason: 'CODEX_ONE_SHOT_UNAVAILABLE: no exec command', helpExcerpt: stdout.slice(0, 500), commandPath });
        }
      } else {
        resolve({ available: false, reason: 'UNKNOWN_PROVIDER_ID: ' + providerId, helpExcerpt: stdout.slice(0, 500), commandPath });
      }
    });
  });
}

function extractJsonFromText(text) {
  if (!text) return null;
  const fenceMatch = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  if (fenceMatch) {
    try { return JSON.parse(fenceMatch[1]); } catch (_) {}
  }
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch (_) {}
        start = -1;
      }
    }
  }
  try { return JSON.parse(text.trim()); } catch (_) {}
  return null;
}

function makeBlockedResult(role, errorCode, stdoutPath, stderrPath) {
  if (role === 'auditor') {
    return {
      type: 'auditor_plan',
      status: 'BLOCKED',
      project_plan: '',
      decompose_plan: '',
      done_criteria: '',
      first_builder_prompt: '',
      risk_or_blockers: errorCode || 'PROVIDER_UNAVAILABLE',
      raw_stdout_path: stdoutPath || '',
      raw_stderr_path: stderrPath || ''
    };
  }
  return {
    type: 'builder_result',
    round: 0,
    status: 'BLOCKED',
    target_dir: '',
    files_changed: [],
    commands_run: [],
    test_result: { ran: false, passed: false, summary: '' },
    summary: '',
    known_issues: [errorCode || 'PROVIDER_UNAVAILABLE'],
    raw_stdout_path: stdoutPath || '',
    raw_stderr_path: stderrPath || ''
  };
}

async function runOneShotProviderTask(params) {
  const {
    role,
    provider,
    inputPath,
    outputDir,
    expectedResultPath,
    timeoutMs = 300000,
    workspaceDir,
    projectDir,
    onStdout,
    onStderr,
    onStatus
  } = params;

  const providerId = String(provider || 'mock').toLowerCase().trim();
  const stepDir = outputDir;
  const resultPath = expectedResultPath || path.join(stepDir, 'result.json');
  const stdoutPath = path.join(stepDir, 'stdout.txt');
  const stderrPath = path.join(stepDir, 'stderr.txt');

  fs.mkdirSync(stepDir, { recursive: true });

  const emitStatus = (msg) => {
    if (onStatus) onStatus(msg);
  };

  let promptText = '';
  try {
    promptText = fs.readFileSync(inputPath, 'utf8');
  } catch (e) {
    emitStatus('ERROR: input.md read failed: ' + e.message);
    var inputErrBlocked = makeBlockedResult(role, 'INPUT_READ_FAILED: ' + e.message, stdoutPath, stderrPath);
    fs.writeFileSync(resultPath, JSON.stringify(inputErrBlocked, null, 2), 'utf8');
    return {
      ok: false, stepDir, providerId, providerRaw: provider, providerNormalized: providerId,
      resultPath, stdoutPath, stderrPath, stdout: '', stderr: e.message,
      resultJson: inputErrBlocked, resultExists: true, parsedJson: true,
      errorCode: 'INPUT_READ_FAILED',
      exitCode: null, timeout: false, durationMs: 0,
      command: '', commandUsed: '', error: e.message
    };
  }

  emitStatus('Starting one-shot ' + providerId + ' task for role=' + role);

  // Mock provider
  if (providerId === 'mock') {
    const mockOutput = '[mock:' + role + '] Processing one-shot task...\nTask input: ' + promptText.length + ' chars\nGenerating result.json...\n';
    fs.writeFileSync(stdoutPath, mockOutput, 'utf8');
    fs.writeFileSync(stderrPath, '', 'utf8');
    if (onStdout) onStdout(mockOutput);

    let resultJson = null;
    if (role === 'auditor') {
      if (promptText.includes('auditor_plan') || promptText.includes('Auditor / Planner') || promptText.includes('PLAN_READY')) {
        resultJson = {
          type: 'auditor_plan',
          status: 'PLAN_READY',
          project_plan: 'Mock plan: complete the project task within targetDir.',
          decompose_plan: 'Step 1: Create project structure. Step 2: Implement core logic. Step 3: Test and verify.',
          done_criteria: 'All planned steps completed, files created and verified in targetDir.',
          first_builder_prompt: 'Create the basic project structure in the target directory. Create any necessary folders and initial files. After completing, create result.json with type=builder_result and status=BUILDER_DONE.',
          risk_or_blockers: 'NONE'
        };
      } else {
        resultJson = {
          type: 'auditor_review',
          round: 1,
          audit_result: 'PASS',
          done: false,
          findings: [],
          next_builder_prompt: 'Continue to the next step. Verify all changes are within targetDir. Create result.json when done.',
          summary: 'Mock auditor review: Builder step completed. Ready for next step.'
        };
      }
    } else if (role === 'builder') {
      resultJson = {
        type: 'builder_result',
        round: 1,
        status: 'BUILDER_DONE',
        target_dir: projectDir || require('path').resolve(stepDir).split('.agentloophub')[0] || process.cwd(),
        files_changed: ['mock_output.txt'],
        commands_run: ['echo mock_builder_step'],
        test_result: { ran: false, passed: false, summary: '' },
        summary: 'Mock builder completed round',
        known_issues: []
      };
    } else {
      resultJson = { type: 'supervisor_result', status: 'DONE', summary: 'Mock supervisor done' };
    }

    fs.writeFileSync(resultPath, JSON.stringify(resultJson, null, 2), 'utf8');
    return {
      ok: true, stepDir, providerId, providerRaw: provider, providerNormalized: providerId,
      resultPath, stdoutPath, stderrPath,
      stdout: mockOutput, stderr: '', resultJson,
      resultExists: true, parsedJson: true,
      errorCode: null, registryKeys: ['mock'],
      exitCode: 0, timeout: false, durationMs: 0,
      command: '[mock]', commandUsed: '[mock]',
      cwdUsed: projectDir || process.cwd(),
      spawnDiag: { originalCommandPath: '[mock]', commandKind: 'mock', usedCmdExeWrapper: false, cwdUsedForSpawn: projectDir || process.cwd(), exitCode: 0 },
      error: '', capability: { available: true, mode: 'mock', command: 'mock' }
    };
  }

  // ================================================================
  // REAL PROVIDER PATH with auto-discovery and registry fallback
  // ================================================================
  const pd = getProviderDoctor();
  if (!pd) {
    emitStatus('FATAL: providerDoctor module not loadable');
    fs.writeFileSync(stdoutPath, 'PROVIDER_DOCTOR_UNAVAILABLE', 'utf8');
    fs.writeFileSync(stderrPath, 'providerDoctor module not loadable', 'utf8');
    var blockedResult = makeBlockedResult(role, 'PROVIDER_DOCTOR_UNAVAILABLE', stdoutPath, stderrPath);
    fs.writeFileSync(resultPath, JSON.stringify(blockedResult, null, 2), 'utf8');
    return { ok: false, stepDir, providerId, providerRaw: provider, providerNormalized: providerId, resultPath, stdoutPath, stderrPath, stdout: 'PROVIDER_DOCTOR_UNAVAILABLE', stderr: 'providerDoctor module not loadable', resultJson: blockedResult, resultExists: true, parsedJson: true, errorCode: 'PROVIDER_DOCTOR_UNAVAILABLE', registryKeys: [], exitCode: null, timeout: false, durationMs: 0, command: '', commandUsed: '', error: 'PROVIDER_DOCTOR_UNAVAILABLE' };
  }

  // Resolve workspaceDir for registry I/O
  var resolvedWsDir = workspaceDir || pd.getRegistryPath();
  if (resolvedWsDir && resolvedWsDir.endsWith('provider_registry.json')) {
    resolvedWsDir = path.dirname(resolvedWsDir);
  }

  emitStatus('Provider: raw=' + provider + ' normalized=' + providerId + ' workspace=' + resolvedWsDir);

  // Load registry
  var registry = pd.readRegistry(resolvedWsDir);
  var entry = pd.resolveProviderEntry(registry, providerId);
  var registryKeys = registry && registry.providers ? Object.keys(registry.providers) : [];

  // Auto-discover if not found in registry
  if (!entry || !entry.commandPath) {
    emitStatus('Provider not in registry. Keys present: ' + JSON.stringify(registryKeys) + '. Auto-discovering...');
    try {
      var freshRegistry = pd.discoverAllProviders(resolvedWsDir || path.join(os.tmpdir(), '.w067_registry'));
      entry = pd.resolveProviderEntry(freshRegistry, providerId);
      registry = freshRegistry;
      registryKeys = Object.keys(freshRegistry.providers || {});
      emitStatus('Auto-discovery result: keys=' + JSON.stringify(registryKeys) + ' found=' + (entry ? 'YES, commandPath=' + (entry.commandPath || '(empty)') : 'NO'));
    } catch (e) {
      emitStatus('Auto-discovery failed: ' + e.message);
    }
  }

  // If still not found, report detailed error
  if (!entry || !entry.commandPath) {
    var errMsg = 'Provider not found. raw=' + provider + ' normalized=' + providerId + ' registry keys=' + JSON.stringify(registryKeys);
    emitStatus('ERROR: ' + errMsg);
    fs.writeFileSync(stdoutPath, '', 'utf8');
    fs.writeFileSync(stderrPath, errMsg, 'utf8');
    var blockedResult = makeBlockedResult(role, providerId.toUpperCase() + '_NOT_IN_REGISTRY', stdoutPath, stderrPath);
    // Attach diagnostic info
    blockedResult.raw_provider = provider;
    blockedResult.normalized_provider = providerId;
    blockedResult.registry_keys = registryKeys;
    fs.writeFileSync(resultPath, JSON.stringify(blockedResult, null, 2), 'utf8');
    return {
      ok: false, stepDir, providerId, providerRaw: provider, providerNormalized: providerId,
      resultPath, stdoutPath, stderrPath,
      stdout: '', stderr: errMsg,
      resultJson: blockedResult, resultExists: true, parsedJson: true,
      errorCode: providerId.toUpperCase() + '_NOT_IN_REGISTRY',
      registryKeys, providerPath: '',
      exitCode: null, timeout: false, durationMs: 0,
      command: '', commandUsed: '', error: errMsg
    };
  }

  emitStatus('Provider found. commandPath=' + entry.commandPath + ' promptMode=' + Boolean(entry.supportsPromptMode));

  // Detect one-shot capability
  var capability = await detectOneShotCapability(providerId, entry.commandPath, process.cwd());
  emitStatus('One-shot detection: available=' + capability.available + ' mode=' + (capability.mode || 'N/A'));

  if (!capability.available) {
    var capErrMsg = 'raw=' + provider + ' normalized=' + providerId + ' commandPath=' + entry.commandPath + ' reason=' + capability.reason;
    emitStatus('ERROR: one-shot unsupported. ' + capErrMsg);
    fs.writeFileSync(stdoutPath, '', 'utf8');
    fs.writeFileSync(stderrPath, 'Help excerpt:\n' + (capability.helpExcerpt || '') + '\n\nReason: ' + capability.reason, 'utf8');
    var blockedResult = makeBlockedResult(role, capability.reason, stdoutPath, stderrPath);
    blockedResult.raw_provider = provider;
    blockedResult.normalized_provider = providerId;
    blockedResult.command_path = entry.commandPath;
    blockedResult.registry_keys = registryKeys;
    fs.writeFileSync(resultPath, JSON.stringify(blockedResult, null, 2), 'utf8');
    return {
      ok: false, stepDir, providerId, providerRaw: provider, providerNormalized: providerId,
      resultPath, stdoutPath, stderrPath,
      stdout: '', stderr: capErrMsg,
      resultJson: blockedResult, resultExists: true, parsedJson: true,
      errorCode: capability.reason,
      registryKeys, providerPath: entry.commandPath,
      helpExcerpt: capability.helpExcerpt || '',
      exitCode: null, timeout: false, durationMs: 0,
      command: '', commandUsed: '', error: capability.reason
    };
  }

  emitStatus('Invoking ' + providerId + ' one-shot. mode=' + capability.mode + ' cwd=' + stepDir);

  // W067-FIX4: Log spawn diagnostics
  var resolvedCommandPath = entry.commandPath;
  var isWindowsCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolvedCommandPath || '');
  var spawnCwd = projectDir || stepDir;
  emitStatus('Spawn: commandPath=' + resolvedCommandPath + ' kind=' + (isWindowsCmd ? 'cmd' : 'exe') + ' cwd=' + spawnCwd);

  // Invoke provider via providerDoctor
  const invokeResult = await pd.invokePrompt(
    { providerId, commandPath: resolvedCommandPath, name: providerId },
    promptText,
    { cwd: spawnCwd, timeoutMs, role, projectDir: projectDir || spawnCwd, inputPath: inputPath }
  );

  var spawnDiag = {
    originalCommandPath: resolvedCommandPath,
    commandKind: isWindowsCmd ? 'cmd' : fs.existsSync(resolvedCommandPath) ? 'exe/js' : 'unknown',
    usedCmdExeWrapper: isWindowsCmd,
    shellMode: isWindowsCmd,
    cwdUsedForSpawn: spawnCwd,
    exitCode: invokeResult.exitCode,
    spawnErrorName: '',
    spawnErrorMessage: '',
    envCleanedKeys: invokeResult._envCleanedKeys || []
  };
  if (!invokeResult.ok && invokeResult.whyFailed) {
    spawnDiag.spawnErrorMessage = invokeResult.whyFailed;
  }

  let stdout = invokeResult.stdout || invokeResult.output || '';
  let stderr = invokeResult.stderr || '';
  fs.writeFileSync(stdoutPath, stdout, 'utf8');
  fs.writeFileSync(stderrPath, stderr, 'utf8');

  if (onStdout && stdout) onStdout(stdout);
  if (onStderr && stderr) onStderr(stderr);

  emitStatus('Provider process exited. exitCode=' + invokeResult.exitCode + ', output=' + stdout.length + ' chars');

  // Check for result.json in stepDir
  let resultJson = null;
  let resultExists = false;
  let parsedJson = false;
  if (fs.existsSync(resultPath)) {
    resultExists = true;
    try {
      resultJson = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
      parsedJson = true;
      emitStatus('result.json found and parsed successfully');
    } catch (e) {
      emitStatus('result.json exists but parse failed: ' + e.message);
    }
  }

  if (!resultJson) {
    resultJson = extractJsonFromText(stdout);
    if (resultJson) {
      fs.writeFileSync(resultPath, JSON.stringify(resultJson, null, 2), 'utf8');
      resultExists = true;
      parsedJson = true;
      emitStatus('result.json extracted from stdout');
    }
  }

  if (!resultJson) {
    resultJson = extractJsonFromText(stdout + stderr);
    if (resultJson) {
      fs.writeFileSync(resultPath, JSON.stringify(resultJson, null, 2), 'utf8');
      resultExists = true;
      parsedJson = true;
      emitStatus('result.json extracted from combined output');
    }
  }

  var errorCode = null;
  if (!resultJson) {
    errorCode = 'NO_VALID_JSON_FROM_PROVIDER';
    emitStatus('result.json NOT FOUND - writing BLOCKED fallback');
    resultJson = makeBlockedResult(role, errorCode, stdoutPath, stderrPath);
    fs.writeFileSync(resultPath, JSON.stringify(resultJson, null, 2), 'utf8');
    resultExists = true;
    parsedJson = true;
    try { resultJson = JSON.parse(fs.readFileSync(resultPath, 'utf8')); } catch (_) {}
  }

  const ok = Boolean(invokeResult.ok || resultJson);

  emitStatus('Task complete. ok=' + ok + ' parsedJson=' + parsedJson + ' errorCode=' + (errorCode || 'null') + ' commandUsed=' + (invokeResult.command || '').slice(0, 120));

  return {
    ok,
    stepDir, providerId, providerRaw: provider, providerNormalized: providerId,
    resultPath, stdoutPath, stderrPath,
    stdout, stderr, resultJson,
    resultExists, parsedJson,
    errorCode: errorCode || (ok ? null : (invokeResult.whyFailed || 'UNKNOWN')),
    registryKeys,
    providerPath: entry ? entry.commandPath : '',
    exitCode: invokeResult.exitCode,
    timeout: Boolean(invokeResult.timeout),
    durationMs: invokeResult.durationMs || 0,
    command: invokeResult.command || '',
    commandUsed: invokeResult.command || '',
    cwdUsed: spawnCwd,
    spawnDiag: spawnDiag,
    error: ok ? '' : (invokeResult.whyFailed || 'NO_RESULT_JSON_FOUND'),
    capability
  };
}

module.exports = {
  detectOneShotCapability,
  runOneShotProviderTask,
  extractJsonFromText,
  makeBlockedResult
};
