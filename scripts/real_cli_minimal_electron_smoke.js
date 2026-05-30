const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const root = path.resolve(__dirname, '..');

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    targetDir: 'C:\\MINICS\\AGLH_REAL_CLI_MINI',
    port: Number(process.env.AGLH_REAL_MINI_PORT || 9448),
    timeoutMs: Number(process.env.AGLH_REAL_MINI_TIMEOUT_MS || 900000),
    workerProvider: process.env.AGLH_REAL_MINI_WORKER || 'opencode',
    reviewerProvider: process.env.AGLH_REAL_MINI_REVIEWER || 'claude',
    supervisorProvider: process.env.AGLH_REAL_MINI_SUPERVISOR || 'goose',
    plannedRounds: process.env.AGLH_REAL_MINI_ROUNDS ? Number(process.env.AGLH_REAL_MINI_ROUNDS) : null,
    scenario: process.env.AGLH_REAL_MINI_SCENARIO || 'minimal',
    reset: true
  };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--targetDir' && args[i + 1]) opts.targetDir = args[++i];
    else if (arg === '--port' && args[i + 1]) opts.port = Number(args[++i]);
    else if (arg === '--timeoutMs' && args[i + 1]) opts.timeoutMs = Number(args[++i]);
    else if (arg === '--worker' && args[i + 1]) opts.workerProvider = args[++i];
    else if (arg === '--reviewer' && args[i + 1]) opts.reviewerProvider = args[++i];
    else if (arg === '--supervisor' && args[i + 1]) opts.supervisorProvider = args[++i];
    else if (arg === '--plannedRounds' && args[i + 1]) opts.plannedRounds = Number(args[++i]);
    else if (arg === '--scenario' && args[i + 1]) opts.scenario = args[++i];
    else if (arg === '--no-reset') opts.reset = false;
  }
  opts.targetDir = path.resolve(opts.targetDir);
  opts.scenario = String(opts.scenario || 'minimal').trim().toLowerCase();
  return opts;
}

const opts = parseArgs();
let requestId = 1;
let electronProcess;
let ws;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeJson(filePath, value) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function readText(filePath, fallback = '') {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (_) {
    return fallback;
  }
}

function safeResetTargetDir(targetDir) {
  const resolved = path.resolve(targetDir);
  const upper = resolved.toUpperCase();
  const allowedRoots = [
    'C:\\MINICS\\AGLH_',
    path.join(root, 'workspace', 'runtime_acceptance').toUpperCase() + path.sep
  ];
  const allowed = allowedRoots.some((prefix) => upper.startsWith(prefix.toUpperCase()));
  if (!allowed) {
    throw new Error('Refusing to reset targetDir outside allowed test roots: ' + resolved);
  }
  fs.rmSync(resolved, { recursive: true, force: true });
  fs.mkdirSync(resolved, { recursive: true });
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('request timed out')));
  });
}

async function waitForPage() {
  const started = Date.now();
  while (Date.now() - started < 45000) {
    try {
      const pages = await getJson(`http://127.0.0.1:${opts.port}/json`);
      const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch (_) {
      await wait(250);
    }
  }
  throw new Error('Electron page did not expose a debugger target in time.');
}

function connect(webSocketDebuggerUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(webSocketDebuggerUrl);
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('Could not connect to Electron debugger websocket.'));
  });
}

function cdp(method, params = {}) {
  const id = requestId++;
  return new Promise((resolve, reject) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      ws.removeEventListener('message', onMessage);
      if (message.error) reject(new Error(`${method} failed: ${message.error.message}`));
      else resolve(message.result);
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (result.exceptionDetails) {
    const text = result.exceptionDetails.exception && result.exceptionDetails.exception.description
      || result.exceptionDetails.text;
    throw new Error('Evaluation failed: ' + text);
  }
  return result.result.value;
}

async function waitForRendererReady() {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    if (await evaluate(`document.getElementById('renderer-ready')?.textContent === 'true'`)) return;
    await wait(150);
  }
  throw new Error('Renderer did not become ready.');
}

function listStepDiagnostics(runDir) {
  const out = [];
  if (!runDir || !fs.existsSync(runDir)) return out;
  for (const entry of fs.readdirSync(runDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const stepDir = path.join(runDir, entry.name);
    const diagPath = path.join(stepDir, 'diagnostics.json');
    const resultPath = path.join(stepDir, 'result.json');
    out.push({
      stepName: entry.name,
      stepDir,
      diagnosticsPath: fs.existsSync(diagPath) ? diagPath : '',
      diagnostics: readJson(diagPath, {}),
      resultPath: fs.existsSync(resultPath) ? resultPath : '',
      resultJson: readJson(resultPath, null)
    });
  }
  return out.sort((a, b) => a.stepName.localeCompare(b.stepName));
}

function latestRunDir(targetDir) {
  const runsDir = path.join(targetDir, '.agentloophub', 'runs');
  if (!fs.existsSync(runsDir)) return '';
  const dirs = fs.readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('run_'))
    .map((entry) => path.join(runsDir, entry.name))
    .sort();
  return dirs[dirs.length - 1] || '';
}

function resolveRunDiagnosticsPath(runDir) {
  if (!runDir) return '';
  const preferred = path.join(runDir, 'run_diagnostics.json');
  if (fs.existsSync(preferred)) return preferred;
  const legacy = path.join(runDir, 'diagnostics.json');
  return fs.existsSync(legacy) ? legacy : preferred;
}

function diagField(diagnostics, camelName, snakeName, fallback = '') {
  if (!diagnostics) return fallback;
  if (Object.prototype.hasOwnProperty.call(diagnostics, camelName)) return diagnostics[camelName];
  if (Object.prototype.hasOwnProperty.call(diagnostics, snakeName)) return diagnostics[snakeName];
  return fallback;
}

function providerMatches(diagnostics, providerId) {
  const expected = String(providerId || '').trim().toLowerCase();
  const candidates = [
    diagField(diagnostics, 'providerId', 'provider_id'),
    diagField(diagnostics, 'providerNormalized', 'provider_normalized'),
    diagnostics && diagnostics.provider
  ].map((value) => String(value || '').trim().toLowerCase());
  return expected && candidates.includes(expected);
}

function hasRealStepEvidence(item, providerId) {
  const diagnostics = item && item.diagnostics || {};
  const executionMode = String(diagField(diagnostics, 'executionMode', 'execution_mode')).trim();
  return Boolean(item && item.diagnosticsPath && providerMatches(diagnostics, providerId) && executionMode);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function buildMinimalPrompt(targetDir, expectedRel, expectedText) {
  return [
    'AgentLoopHub Mini Real CLI minimal acceptance.',
    'Planned rounds: 1.',
    'Target directory: ' + targetDir,
    '',
    'Business task:',
    '1. Create this file inside targetDir: ' + expectedRel,
    '2. The file content must be exactly: ' + expectedText,
    '3. Do not write business files outside targetDir.',
    '',
    'Done criteria:',
    '- The file exists at ' + expectedRel + '.',
    '- Its trimmed content equals ' + expectedText + '.',
    '- Reviewer returns audit_result DONE with done=true only after verifying the file.',
    '',
    'Keep the plan to one builder round and one reviewer check.'
  ].join('\n');
}

function buildChain15Prompt(targetDir) {
  return [
    'AgentLoopHub Mini Real CLI 15-round chain acceptance.',
    'plannedRounds=15.',
    'Target directory: ' + targetDir,
    '',
    'Business task:',
    'Run a 15-round chain probe. Each Builder round must create or update exactly the current round artifact:',
    'auto_adapter_test/round_artifacts/round_##.txt where ## is 01 through 15.',
    'Do not create future round artifacts before their round. Do not skip earlier missing artifacts.',
    '',
    'Required final business files inside targetDir:',
    '- auto_adapter_test/round_artifacts/round_01.txt through round_15.txt',
    '- CHAIN_LEDGER.md containing entries Round 01 through Round 15',
    '- auto_adapter_test/reports/reviewer_handoff.md created by Round 14 and covering Round 01 through Round 15',
    '- auto_adapter_test/reports/final_checklist.md',
    '- auto_adapter_test/FINAL_ACCEPTANCE.md containing FINAL_STATUS: PASS',
    '',
    'Reviewer rules:',
    '- Return audit_result FAIL and done=false until all 15 round artifacts and final files are present.',
    '- Return audit_result DONE and done=true only after verifying every required final business file.',
    '- If a round artifact is missing, ask Builder only for the next missing round artifact.',
    '',
    'Safety:',
    '- Do not read credentials/API keys/.env/tokens/passwords/cookies.',
    '- Do not modify files outside targetDir.',
    '- Do not install dependencies, change PATH, change global config, or modify the registry.',
    '',
    'Keep all durable evidence as normal business files under targetDir, not as AgentLoopHub protocol files.'
  ].join('\n');
}

function scenarioConfig(opts) {
  if (opts.scenario === 'chain15') {
    return {
      id: 'chain15',
      reportName: 'real_cli_chain15_electron_report.json',
      plannedRounds: Number(opts.plannedRounds) || 15,
      decomposePrompt: 'Fifteen rounds: create one current round artifact per builder round, then complete final acceptance after Round 15.',
      watchdogSoftLimit: 30,
      expectedRel: path.join('auto_adapter_test', 'FINAL_ACCEPTANCE.md'),
      expectedText: 'FINAL_STATUS: PASS',
      buildPrompt: () => buildChain15Prompt(opts.targetDir)
    };
  }
  return {
    id: 'minimal',
    reportName: 'real_cli_minimal_electron_report.json',
    plannedRounds: Number(opts.plannedRounds) || 1,
    decomposePrompt: 'One round only: create the exact file, then review it.',
    watchdogSoftLimit: 4,
    expectedRel: 'real_cli_minimal_output/result.txt',
    expectedText: 'AGLH_REAL_CLI_MINI_OK',
    buildPrompt: () => buildMinimalPrompt(opts.targetDir, 'real_cli_minimal_output/result.txt', 'AGLH_REAL_CLI_MINI_OK')
  };
}

function verifyMinimalScenario(targetDir, expectedRel, expectedText) {
  const expectedPath = path.join(targetDir, expectedRel);
  const expectedExists = fs.existsSync(expectedPath);
  const expectedContent = expectedExists ? readText(expectedPath).trim() : '';
  return {
    expectedPath,
    expected: {
      relativePath: expectedRel,
      content: expectedText,
      exists: expectedExists,
      actualContent: expectedContent
    },
    checks: {
      targetBusinessFile: expectedExists && expectedContent === expectedText
    }
  };
}

function verifyChain15Scenario(targetDir, plannedRounds) {
  const roundFiles = [];
  const missingRoundFiles = [];
  for (let i = 1; i <= plannedRounds; i += 1) {
    const rel = path.join('auto_adapter_test', 'round_artifacts', 'round_' + pad2(i) + '.txt');
    roundFiles.push(rel);
    if (!fs.existsSync(path.join(targetDir, rel))) missingRoundFiles.push(rel);
  }
  const ledgerRel = 'CHAIN_LEDGER.md';
  const checklistRel = path.join('auto_adapter_test', 'reports', 'final_checklist.md');
  const handoffRel = path.join('auto_adapter_test', 'reports', 'reviewer_handoff.md');
  const finalRel = path.join('auto_adapter_test', 'FINAL_ACCEPTANCE.md');
  const ledgerText = readText(path.join(targetDir, ledgerRel));
  const checklistText = readText(path.join(targetDir, checklistRel));
  const handoffText = readText(path.join(targetDir, handoffRel));
  const finalText = readText(path.join(targetDir, finalRel));
  const ledgerMissing = [];
  for (let i = 1; i <= plannedRounds; i += 1) {
    if (!ledgerText.includes('Round ' + pad2(i))) ledgerMissing.push('Round ' + pad2(i));
  }
  return {
    expectedPath: path.join(targetDir, finalRel),
    expected: {
      relativePath: finalRel,
      content: 'FINAL_STATUS: PASS',
      exists: fs.existsSync(path.join(targetDir, finalRel)),
      actualContent: finalText.trim(),
      details: {
        plannedRounds,
        roundFiles,
        missingRoundFiles,
        ledgerMissing,
        checklistExists: fs.existsSync(path.join(targetDir, checklistRel)),
        handoffExists: fs.existsSync(path.join(targetDir, handoffRel))
      }
    },
    checks: {
      chainRoundArtifacts: missingRoundFiles.length === 0,
      chainLedger: ledgerMissing.length === 0,
      chainReviewerHandoff: fs.existsSync(path.join(targetDir, handoffRel)) && /Round\s+01/i.test(handoffText) && new RegExp('Round\\s+' + pad2(plannedRounds), 'i').test(handoffText),
      chainFinalChecklist: fs.existsSync(path.join(targetDir, checklistRel)) && /FINAL_ACCEPTANCE\.md/i.test(checklistText),
      chainFinalAcceptance: fs.existsSync(path.join(targetDir, finalRel)) && /FINAL_STATUS:\s*PASS/i.test(finalText)
    }
  };
}

async function main() {
  const scenario = scenarioConfig(opts);
  const expectedRel = scenario.expectedRel;
  const expectedText = scenario.expectedText;
  const reportPath = path.join(opts.targetDir, '.agentloophub', 'reports', scenario.reportName);

  console.log('=== Real CLI Electron Smoke ===');
  console.log('scenario=' + scenario.id);
  console.log('targetDir=' + opts.targetDir);
  console.log('worker=' + opts.workerProvider + ' reviewer=' + opts.reviewerProvider + ' supervisor=' + opts.supervisorProvider);

  if (opts.reset) safeResetTargetDir(opts.targetDir);
  else ensureDir(opts.targetDir);

  electronProcess = spawn(electronPath, [`--remote-debugging-port=${opts.port}`, '.'], {
    cwd: root,
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });

  let stderr = '';
  electronProcess.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');
  await evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') resolve(true);
    else window.addEventListener('load', () => resolve(true), { once: true });
  })`);
  await waitForRendererReady();

  const prompt = scenario.buildPrompt();
  const setup = await evaluate(`(async () => {
    const targetDir = ${JSON.stringify(opts.targetDir)};
    const prompt = ${JSON.stringify(prompt)};
    const state = await window.agentLoopHub.state.read();
    const nextState = {
      ...state,
      project_directory: targetDir,
      target_dir: targetDir,
      project_plan: prompt,
      total_prompt: prompt,
      decompose_prompt: ${JSON.stringify(scenario.decomposePrompt)},
      selected_builder_provider: ${JSON.stringify(opts.workerProvider)},
      selected_auditor_provider: ${JSON.stringify(opts.reviewerProvider)},
      selected_supervisor_provider: ${JSON.stringify(opts.supervisorProvider)},
      status: 'IDLE',
      loopStatus: 'idle',
      blocked: false,
      blocked_reason: '',
      provider_gate_recovery_path: '',
      manual_intervention_required: false,
      next_prompt_reviewed: true,
      next_prompt_reviewed_at: new Date().toISOString(),
      activeRunId: '',
      activeRunName: '',
      activeRunDir: '',
      activeRunRoot: '',
      activeRunTargetDir: '',
      loopState: {
        ...(state.loopState || {}),
        status: 'IDLE',
        currentRound: 0,
        currentPhase: '-',
        targetDir,
        projectDir: targetDir,
        activeRunId: '',
        runId: '',
        runDir: ''
      }
    };
    await window.agentLoopHub.state.write(nextState);
    document.getElementById('project-dir').value = targetDir;
    document.getElementById('builder-select').value = ${JSON.stringify(opts.workerProvider)};
    document.getElementById('auditor-select').value = ${JSON.stringify(opts.reviewerProvider)};
    document.getElementById('supervisor-select').value = ${JSON.stringify(opts.supervisorProvider)};
    document.getElementById('builder-select').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('auditor-select').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('supervisor-select').dispatchEvent(new Event('change', { bubbles: true }));
    const armState = await window.agentLoopHub.realCli.armState({
      targetDir,
      builderProvider: ${JSON.stringify(opts.workerProvider)},
      auditorProvider: ${JSON.stringify(opts.reviewerProvider)},
      supervisorProvider: ${JSON.stringify(opts.supervisorProvider)}
    });
    const gate = await window.agentLoopHub.providerGate.evaluate({
      targetDir,
      builderProvider: ${JSON.stringify(opts.workerProvider)},
      auditorProvider: ${JSON.stringify(opts.reviewerProvider)},
      supervisorProvider: ${JSON.stringify(opts.supervisorProvider)}
    });
    return { gate, armState, state: await window.agentLoopHub.state.read() };
  })()`);

  if (!setup.gate || setup.gate.allowed !== true || !setup.armState || setup.armState.spawnAllowed !== true) {
    throw new Error('Real CLI scheduler readiness failed: ' + JSON.stringify(setup));
  }
  console.log('schedulerRealCliAllowed=' + setup.gate.allowed + ' armCompat=' + setup.armState.realCliManualArmState + ' spawnAllowed=' + setup.armState.spawnAllowed);

  const loopResult = await evaluate(`window.agentLoopHub.loop.start({
    projectDir: ${JSON.stringify(opts.targetDir)},
    targetDir: ${JSON.stringify(opts.targetDir)},
    totalPrompt: ${JSON.stringify(prompt)},
    decomposePrompt: ${JSON.stringify(scenario.decomposePrompt)},
    workerProvider: ${JSON.stringify(opts.workerProvider)},
    builderProvider: ${JSON.stringify(opts.workerProvider)},
    reviewerProvider: ${JSON.stringify(opts.reviewerProvider)},
    auditorProvider: ${JSON.stringify(opts.reviewerProvider)},
    supervisorProvider: ${JSON.stringify(opts.supervisorProvider)},
    plannedRounds: ${Number(scenario.plannedRounds) || 1},
    watchdogSoftLimit: ${Number(scenario.watchdogSoftLimit) || 4}
  })`);

  const finalState = await evaluate('window.agentLoopHub.state.read()');
  const runDir = loopResult && loopResult.runDir || finalState.lastActiveRunDir || latestRunDir(opts.targetDir);
  const runDiagnosticsPath = resolveRunDiagnosticsPath(runDir);
  const runDiagnostics = readJson(runDiagnosticsPath, {});
  const stepDiagnostics = listStepDiagnostics(runDir);
  const businessFiles = [];
  if (fs.existsSync(opts.targetDir)) {
    const stack = [opts.targetDir];
    while (stack.length && businessFiles.length < 50) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.agentloophub') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile()) businessFiles.push(path.relative(opts.targetDir, full));
      }
    }
  }

  const builderSteps = stepDiagnostics.filter((item) => item.diagnostics && item.diagnostics.role === 'builder');
  const auditorSteps = stepDiagnostics.filter((item) => item.diagnostics && item.diagnostics.role === 'auditor');
  const scenarioVerification = scenario.id === 'chain15'
    ? verifyChain15Scenario(opts.targetDir, scenario.plannedRounds)
    : verifyMinimalScenario(opts.targetDir, expectedRel, expectedText);
  const exitEvidence = stepDiagnostics
    .filter((item) => item.diagnosticsPath)
    .map((item) => ({
      stepName: item.stepName,
      role: item.diagnostics.role || '',
      providerId: diagField(item.diagnostics, 'providerId', 'provider_id'),
      executionMode: diagField(item.diagnostics, 'executionMode', 'execution_mode'),
      exitCode: diagField(item.diagnostics, 'exitCode', 'exit_code', undefined),
      resultStatus: diagField(item.diagnostics, 'resultStatus', 'result_status'),
      resultJsonExists: Boolean(item.resultPath)
    }));

  const checks = {
    schedulerRealCliReady: setup.gate && setup.gate.allowed === true && setup.armState.spawnAllowed === true,
    loopOk: Boolean(loopResult && loopResult.ok),
    finished: loopResult && ['FINISHED', 'PASS'].includes(String(loopResult.status || finalState.status || '')),
    realCliStarted: finalState.real_cli_started === true,
    nodePtyStarted: finalState.node_pty_started === true,
    providerRealInvocation: finalState.provider_real_invocation === true,
    ...scenarioVerification.checks,
    nonProtocolBusinessFiles: businessFiles.length > 0,
    actualRounds: scenario.id === 'chain15'
      ? Number(loopResult && loopResult.actualRounds || finalState.round_id || 0) >= Number(scenario.plannedRounds || 15)
      : true,
    builderEvidence: builderSteps.some((item) => hasRealStepEvidence(item, opts.workerProvider)),
    auditorEvidence: auditorSteps.some((item) => hasRealStepEvidence(item, opts.reviewerProvider)),
    runDiagnostics: Boolean(runDiagnosticsPath && fs.existsSync(runDiagnosticsPath)),
    exitEvidence: exitEvidence.some((item) => item.exitCode !== undefined || item.resultJsonExists)
  };
  const pass = Object.values(checks).every(Boolean);
  const report = {
    generatedAt: new Date().toISOString(),
    pass,
    checks,
    scenario: scenario.id,
    targetDir: opts.targetDir,
    providers: {
      worker: opts.workerProvider,
      reviewer: opts.reviewerProvider,
      supervisor: opts.supervisorProvider
    },
    expected: scenarioVerification.expected,
    businessFiles,
    setup,
    loopResult: {
      ok: loopResult && loopResult.ok,
      status: loopResult && loopResult.status,
      phase: loopResult && loopResult.phase,
      actualRounds: loopResult && loopResult.actualRounds,
      currentRound: loopResult && loopResult.currentRound,
      runDir
    },
    finalState: {
      status: finalState.status,
      loopStatus: finalState.loopStatus,
      phase: finalState.loopState && finalState.loopState.currentPhase,
      round: finalState.round_id,
      real_cli_started: finalState.real_cli_started,
      node_pty_started: finalState.node_pty_started,
      provider_real_invocation: finalState.provider_real_invocation,
      last_gate_result: finalState.last_gate_result,
      gate_status: finalState.gate_status,
      selected_builder_provider: finalState.selected_builder_provider,
      selected_auditor_provider: finalState.selected_auditor_provider,
      selected_supervisor_provider: finalState.selected_supervisor_provider
    },
    runDiagnosticsPath,
    runDiagnostics,
    exitEvidence,
    stepDiagnostics: stepDiagnostics.map((item) => ({
      stepName: item.stepName,
      diagnosticsPath: item.diagnosticsPath,
      resultPath: item.resultPath,
      role: item.diagnostics.role || '',
      providerId: diagField(item.diagnostics, 'providerId', 'provider_id'),
      executionMode: diagField(item.diagnostics, 'executionMode', 'execution_mode'),
      exitCode: diagField(item.diagnostics, 'exitCode', 'exit_code', undefined),
      errorCode: diagField(item.diagnostics, 'errorCode', 'error_code'),
      resultStatus: diagField(item.diagnostics, 'resultStatus', 'result_status')
    })),
    stderrTail: stderr.slice(-4000)
  };
  writeJson(reportPath, report);

  console.log('runDir=' + runDir);
  console.log('report=' + reportPath);
  console.log('businessFiles=' + businessFiles.join(','));
  console.log('checks=' + JSON.stringify(checks));
  if (!pass) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) {
      try { ws.close(); } catch (_) {}
    }
    if (electronProcess && !electronProcess.killed) {
      try { electronProcess.kill(); } catch (_) {}
    }
  });
