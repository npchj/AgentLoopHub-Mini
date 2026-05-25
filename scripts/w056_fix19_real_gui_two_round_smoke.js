const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.AGENTLOOP_FIX19_GUI_PORT || 9479);
const targetDir = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix19_gui_target');
const timeoutMs = 45000;
let requestId = 1;
let electronProcess;
let ws;
let passed = 0;
let failed = 0;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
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
  while (Date.now() - started < timeoutMs) {
    try {
      const pages = await getJson(`http://127.0.0.1:${port}/json`);
      const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch (_) {}
    await wait(250);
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
    throw new Error(`Evaluation failed: ${result.exceptionDetails.text}`);
  }
  return result.result.value;
}

async function waitForState(predicate, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await evaluate('window.agentLoopHub.state.read()');
    if (predicate(value)) return value;
    await wait(250);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

function read(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
}

function exists(relativePath) {
  return fs.existsSync(path.join(targetDir, relativePath));
}

async function main() {
  console.log('\n=== W056 FIX19 REAL GUI TWO ROUND SMOKE ===\n');
  fs.mkdirSync(targetDir, { recursive: true });

  electronProcess = spawn(electronPath, [`--remote-debugging-port=${port}`, '.'], {
    cwd: root,
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const page = await waitForPage();
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');
  await evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') resolve(true);
    else window.addEventListener('load', () => resolve(true), { once: true });
  })`);

  await evaluate(`(async () => {
    const state = await window.agentLoopHub.state.read();
    await window.agentLoopHub.state.write({
      ...state,
      project_directory: ${JSON.stringify(targetDir)},
      target_dir: ${JSON.stringify(targetDir)},
      round_id: 0,
      currentRound: 0,
      currentPhase: '-',
      recentAudit: '-',
      supervisorDecision: '-',
      status: 'IDLE',
      loopStatus: 'idle',
      loopState: {
        status: 'IDLE',
        currentRound: 0,
        currentPhase: '-',
        recentAudit: '-',
        failureCount: 0,
        progress: 0,
        supervisorDecision: '-',
        checkpointPath: '',
        projectDir: ${JSON.stringify(targetDir)},
        targetDir: ${JSON.stringify(targetDir)}
      },
      blocked: false,
      blocked_reason: '',
      fail_count: 0,
      last_audit_result: 'INIT',
      progress_percent: 0,
      provider_real_invocation: false,
      deterministic_fallback_used: false,
      partial_provider_blocked: false
    });
    return true;
  })()`);
  const initialRound = 0;
  const targetRound = initialRound + 2;

  await evaluate(`(async () => {
    document.getElementById('project-dir').value = ${JSON.stringify(targetDir)};
    document.getElementById('builder-select').value = 'mock';
    document.getElementById('auditor-select').value = 'mock';
    document.getElementById('supervisor-select').value = 'mock';
    document.getElementById('start-loop').click();
    return true;
  })()`);

  const finalState = await waitForState((state) => (
    Number(state.round_id || 0) >= targetRound &&
    state.loopState &&
    state.loopState.currentPhase === 'DECISION' &&
    ['PARTIAL', 'PASS'].includes(String(state.loopState.status || state.status || ''))
  ), 'two GUI rounds to reach DECISION');

  const round1 = String(targetRound - 1).padStart(3, '0');
  const round2 = String(targetRound).padStart(3, '0');
  const roundLog = read(path.join(targetDir, 'ROUND_LOG.md'));
  const loopLog = read(path.join(root, 'workspace', 'logs', `loop_round_${round2}.log`));
  const testOutput = require('../src/loop/fix19TargetEvidence').runTargetTests(targetDir);

  check('renderer projectDir reached final state', finalState.project_directory === targetDir && finalState.loopState.targetDir === targetDir);
  check('current round advanced by two', Number(finalState.round_id || 0) >= targetRound);
  check('stage reached DECISION', finalState.loopState.currentPhase === 'DECISION');
  check('final status is honest PARTIAL/PASS', ['PARTIAL', 'PASS'].includes(finalState.loopState.status));
  check('provider_real_invocation=false is not labeled PASS', finalState.provider_real_invocation || finalState.loopState.status !== 'PASS');
  check('deterministic fallback is recorded', finalState.deterministic_fallback_used === true);
  check('no fallback to C:\\MINICS', finalState.project_directory !== 'C:\\MINICS' && !loopLog.includes('TARGET_DIR=C:\\MINICS'));
  check('round 1 builder sentinel visible in archive/log', read(path.join(root, 'workspace', 'archive', `builder_output_round_${round1}.md`)).includes('BUILDER_FIX19_ROUND_'));
  check('round 1 auditor sentinel visible in archive/log', read(path.join(root, 'workspace', 'archive', `auditor_output_round_${round1}.md`)).includes('AUDITOR_FIX19_ROUND_'));
  check('round 1 supervisor continue visible', roundLog.includes('SUPERVISOR_FIX19_ROUND_1_DECISION=CONTINUE') || read(path.join(root, 'workspace', 'archive', `supervisor_output_round_${round1}.md`)).includes('SUPERVISOR_FIX19_ROUND_'));
  check('round 2 builder sentinel visible in archive/log', read(path.join(root, 'workspace', 'archive', `builder_output_round_${round2}.md`)).includes('BUILDER_FIX19_ROUND_'));
  check('round 2 auditor sentinel visible in archive/log', read(path.join(root, 'workspace', 'archive', `auditor_output_round_${round2}.md`)).includes('AUDITOR_FIX19_ROUND_'));
  check('round 2 supervisor pass visible', roundLog.includes('SUPERVISOR_FIX19_ROUND_2_DECISION=PASS') || read(path.join(root, 'workspace', 'archive', `supervisor_output_round_${round2}.md`)).includes('SUPERVISOR_FIX19_ROUND_'));
  [
    'agentloophub_evidence/round1_builder.txt',
    'agentloophub_evidence/round1_auditor.txt',
    'agentloophub_evidence/round1_supervisor.txt',
    'agentloophub_evidence/round2_builder.txt',
    'agentloophub_evidence/round2_auditor.txt',
    'agentloophub_evidence/round2_supervisor.txt',
    'package.json',
    'src/normalizeTitle.js',
    'tests/run_all_tests.js',
    'README.md',
    'ROUND_LOG.md'
  ].forEach((file) => check(`target file exists: ${file}`, exists(file)));
  check('targetDir test command passes', testOutput.passed && testOutput.cwd === targetDir);
  check('loop log records exact targetDir cwd', loopLog.includes(`TARGET_DIR=${targetDir}`) && loopLog.includes(`BUILDER_CWD=${targetDir}`));

  console.log('\nTest command output:\n' + testOutput.stdout + testOutput.stderr);
  console.log(`TOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  })
  .finally(() => {
    if (ws) ws.close();
    if (electronProcess && !electronProcess.killed) electronProcess.kill();
  });
