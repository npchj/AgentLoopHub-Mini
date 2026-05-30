const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const electronPath = require('electron');

const port = Number(process.env.AGENTLOOP_SMOKE_DEBUG_PORT || 9337);
const timeoutMs = 30000;
const roundTimeoutMs = 25000;
let requestId = 1;
let electronProcess;
let ws;

function now() { return Date.now(); }

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
    req.setTimeout(3000, () => req.destroy(new Error('request timed out')));
  });
}

async function waitForPage() {
  const started = now();
  while (now() - started < timeoutMs) {
    try {
      const pages = await getJson(`http://127.0.0.1:${port}/json`);
      const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) return page;
    } catch (_error) { await wait(250); }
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

async function waitForRendererReady() {
  const started = now();
  while (now() - started < 15000) {
    const ready = await evaluate("document.getElementById('renderer-ready')?.textContent === 'true'");
    if (ready) {
      console.log(`  renderer ready after ${now() - started}ms`);
      return;
    }
    await wait(200);
  }
  throw new Error('Renderer did not signal ready.');
}

async function waitForRoundComplete(targetRound, label, expectedAudit = 'PASS') {
  const started = now();
  let lastRound = 0;
  while (now() - started < roundTimeoutMs) {
    const state = await evaluate('window.agentLoopHub.state.read()');
    const round = Number(state.round_id || 0);
    if (round !== lastRound) {
      lastRound = round;
    }
    const statusOk = expectedAudit === 'PARTIAL'
      ? (state.status === 'NEEDS_FIX' || state.status === 'READY_FOR_NEXT_ROUND')
      : state.status === 'READY_FOR_NEXT_ROUND';
    if (round >= targetRound && statusOk && state.last_audit_result === expectedAudit) {
      console.log(`  ${label}: round=${round} completed in ${now() - started}ms`);
      return state;
    }
    await wait(150);
  }
  const finalState = await evaluate('window.agentLoopHub.state.read()');
  throw new Error(`Timed out waiting for ${label}. round=${finalState.round_id} status=${finalState.status} audit=${finalState.last_audit_result}`);
}

function roundLabel(roundId) {
  return String(roundId).padStart(3, '0');
}

function assertFileContains(filePath, expectedText) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Expected file not created: ${filePath}`);
  }
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text.includes(expectedText)) {
    throw new Error(`File ${filePath} missing: ${expectedText}`);
  }
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Expected JSON file not created: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

async function main() {
  const t0 = now();

  electronProcess = spawn(electronPath, [
    `--remote-debugging-port=${port}`,
    '.'
  ], {
    cwd: process.cwd(),
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stderr = '';
  electronProcess.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const page = await waitForPage();
  console.log(`  page found in ${now() - t0}ms`);
  await connect(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');

  await evaluate(`new Promise((resolve) => {
    if (document.readyState === 'complete') resolve(true);
    else window.addEventListener('load', () => resolve(true), { once: true });
  })`);

  await waitForRendererReady();

  const layout = await evaluate(`({
    auditorTitle: document.querySelector('[aria-label="Reviewer slot panel"] h1')?.textContent,
    controlTitle: document.querySelector('[aria-label="Supervisor slot (optional)"] h1')?.textContent,
    builderTitle: document.querySelector('[aria-label="Worker slot panel"] h1')?.textContent,
    hasRunButton: Boolean(document.getElementById('run-one-round')),
    hasSupervisorTerminal: Boolean(document.getElementById('supervisor-terminal')),
    hasAuditorBadge: Boolean(document.getElementById('auditor-status-badge')),
    hasBuilderBadge: Boolean(document.getElementById('builder-status-badge')),
    hasSettingsButton: Boolean(document.getElementById('bottom-settings-button')),
    hasLogsButton: Boolean(document.getElementById('bottom-logs-button')),
    hasNoBidding: !Boolean(document.getElementById('topbar-bidding')),
    hasBackfillButton: Boolean(document.getElementById('settings-backfill'))
  })`);

  if (
    layout.auditorTitle !== 'Reviewer (Slot)' ||
    layout.controlTitle !== '控制台' ||
    layout.builderTitle !== 'Worker (Slot)' ||
    !layout.hasRunButton ||
    !layout.hasSupervisorTerminal ||
    !layout.hasAuditorBadge ||
    !layout.hasBuilderBadge ||
    !layout.hasSettingsButton ||
    !layout.hasLogsButton ||
    !layout.hasNoBidding ||
    !layout.hasBackfillButton
  ) {
    throw new Error(`Three-panel UI check failed: ${JSON.stringify(layout)}`);
  }

  const firstRound = 1;
  const secondTargetRound = 2;
  const indexPath = path.join(process.cwd(), 'workspace', 'archive', 'archive_index.json');
  const targetDir = path.join(process.cwd(), 'workspace', 'smoke_target');
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  const reviewChecks = await evaluate(`(async () => {
    const waitFor = (predicate, label) => new Promise((resolve, reject) => {
      const started = Date.now();
      let checking = false;
      const timer = setInterval(async () => {
        if (checking) return;
        checking = true;
        try {
          const value = await predicate();
          if (value) { clearInterval(timer); resolve(value); }
        } catch (_) {}
        finally { checking = false; }
        if (Date.now() - started > 8000) { clearInterval(timer); reject(new Error('Timed out waiting for ' + label)); }
      }, 100);
    });

    document.getElementById('bottom-settings-button').click();
    await waitFor(() => !document.getElementById('settings-panel').hidden, 'settings open');

    document.getElementById('settings-load-memory').click();
    const memoryLoaded = await waitFor(() => document.getElementById('settings-memory-editor').value.includes('Memory Latest'), 'memory load');
    document.getElementById('settings-memory-editor').value += '\\nSMOKE_MEMORY_SAVE_MARKER';
    document.getElementById('settings-save-memory').click();
    await waitFor(() => window.agentLoopHub.state.read().then((s) => Boolean(s.memory_last_manual_edit_at)), 'memory save');

    document.getElementById('settings-load-handoff').click();
    await waitFor(() => document.getElementById('settings-handoff-editor').value.includes('Handoff Latest'), 'handoff load');
    document.getElementById('settings-handoff-editor').value += '\\nSMOKE_HANDOFF_SAVE_MARKER';
    document.getElementById('settings-save-handoff').click();
    await waitFor(() => window.agentLoopHub.state.read().then((s) => Boolean(s.handoff_last_manual_edit_at)), 'handoff save');

    document.getElementById('settings-load-next-prompt').click();
    await waitFor(() => document.getElementById('settings-next-prompt-editor').value.includes('Next Builder Prompt'), 'next prompt load');
    document.getElementById('settings-next-prompt-editor').value += '\\nSMOKE_NEXT_PROMPT_SAVE_MARKER';
    document.getElementById('settings-save-next-prompt').click();
    await waitFor(() => window.agentLoopHub.state.read().then((s) => Boolean(s.next_prompt_last_manual_edit_at)), 'next prompt save');

    document.getElementById('settings-mark-reviewed').click();
    await waitFor(() => window.agentLoopHub.state.read().then((s) => s.next_prompt_reviewed === true), 'mark reviewed');
    const markedState = await window.agentLoopHub.state.read();

    document.getElementById('settings-clear-reviewed').click();
    await waitFor(() => window.agentLoopHub.state.read().then((s) => s.next_prompt_reviewed === false), 'clear reviewed');
    const clearedState = await window.agentLoopHub.state.read();

    document.getElementById('settings-backfill').click();
    await waitFor(() => window.agentLoopHub.state.read().then((s) => Number(s.archive_index_round_count || 0) >= 4), 'archive backfill');
    const backfilledState = await window.agentLoopHub.state.read();

    document.getElementById('settings-panel').hidden = true;

    return {
      memoryLoaded, handoffLoaded: true, nextPromptLoaded: true,
      marked: markedState.next_prompt_reviewed === true,
      cleared: clearedState.next_prompt_reviewed === false,
      archiveIndexRoundCount: backfilledState.archive_index_round_count
    };
  })()`);

  if (!reviewChecks.memoryLoaded) throw new Error('Review panel memory check failed.');
  if (!reviewChecks.marked || !reviewChecks.cleared) throw new Error('Review panel mark/clear check failed.');

  assertFileContains(path.join(process.cwd(), 'workspace', 'memory_latest.md'), 'SMOKE_MEMORY_SAVE_MARKER');
  assertFileContains(path.join(process.cwd(), 'workspace', 'handoff_latest.md'), 'SMOKE_HANDOFF_SAVE_MARKER');
  assertFileContains(path.join(process.cwd(), 'workspace', 'next_builder_prompt.md'), 'SMOKE_NEXT_PROMPT_SAVE_MARKER');

  await evaluate(`(async () => {
    const smokeTargetDir = ${JSON.stringify(targetDir)};
    const projectInput = document.getElementById('project-dir');
    if (projectInput) projectInput.value = smokeTargetDir;
    for (const [id, value] of [['builder-select', 'mock'], ['auditor-select', 'mock'], ['supervisor-select', 'mock']]) {
      const select = document.getElementById(id);
      if (select) {
        select.value = value;
      }
    }
    const state = await window.agentLoopHub.state.read();
    await window.agentLoopHub.state.write({
      ...state,
      selected_builder_provider: 'mock',
      selected_auditor_provider: 'mock',
      selected_supervisor_provider: 'mock',
      real_provider_selected: false,
      real_cli_integration_enabled: false,
      real_cli_manual_arm_state: 'DISARMED',
      real_cli_spawn_allowed: false,
      blocked: false,
      blocked_reason: '',
      round_id: 0,
      currentRound: 0,
      completed_rounds: 0,
      fail_count: 0,
      taskQueue: [],
      loopState: {},
      project_directory: smokeTargetDir,
      target_dir: smokeTargetDir,
      last_ipc_project_dir: smokeTargetDir,
      status: state.status === 'BLOCKED' ? 'IDLE' : state.status
    });
    return true;
  })()`);

  const backfilledIndex = readJson(indexPath);
  for (const r of [1, 2, 3, 4]) {
    if (!backfilledIndex.rounds.some((x) => Number(x.round_id) === r)) {
      throw new Error(`archive_index.json missing backfilled round ${r}.`);
    }
  }
  const initialRoundsInIndex = backfilledIndex.rounds.length;
  console.log(`  backfill: ${initialRoundsInIndex} rounds indexed`);

  // === Round 1 ===
  const r1Start = now();
  await evaluate("document.getElementById('mock-round-completed').textContent = ''; true");
  await evaluate("document.getElementById('run-one-round').click(); true");
  await waitForRoundComplete(firstRound, 'round 1', 'PARTIAL');
  console.log(`  round 1 total: ${now() - r1Start}ms`);

  const firstLabel = roundLabel(firstRound);
  assertFileContains(path.join(process.cwd(), 'workspace', 'archive', `builder_output_round_${firstLabel}.md`), 'BUILDER_RESULT_PACKET_START');
  assertFileContains(path.join(process.cwd(), 'workspace', 'archive', `auditor_output_round_${firstLabel}.md`), 'AUDITOR_RESULT_PACKET_START');
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${firstLabel}.log`), 'AUDIT_RESULT=PARTIAL');
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${firstLabel}.log`), 'next_prompt_reviewed=false');
  assertFileContains(path.join(process.cwd(), 'workspace', 'memory_latest.md'), `source_round_id: ${firstLabel}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'handoff_latest.md'), `source_round_id: ${firstLabel}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'next_builder_prompt.md'), `current_round_id: ${firstRound}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'current_builder_prompt.md'), `round=${firstRound}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'current_auditor_prompt.md'), `round=${firstRound}`);
  const firstIndex = readJson(indexPath);
  if (!firstIndex.rounds.some((x) => Number(x.round_id) === firstRound)) {
    throw new Error('archive_index.json missing first smoke round.');
  }

  // === Round 2 ===
  await wait(300);
  const r2Start = now();
  await evaluate("document.getElementById('mock-round-completed').textContent = ''; true");
  await evaluate("document.getElementById('run-one-round').click(); true");
  await waitForRoundComplete(secondTargetRound, 'round 2', 'PASS');
  console.log(`  round 2 total: ${now() - r2Start}ms`);

  const secondLabel = roundLabel(secondTargetRound);
  assertFileContains(path.join(process.cwd(), 'workspace', 'archive', `builder_output_round_${secondLabel}.md`), 'BUILDER_RESULT_PACKET_START');
  assertFileContains(path.join(process.cwd(), 'workspace', 'archive', `auditor_output_round_${secondLabel}.md`), 'AUDITOR_RESULT_PACKET_START');
  assertFileContains(path.join(process.cwd(), 'workspace', 'logs', `loop_round_${secondLabel}.log`), 'STATE_STATUS=READY_FOR_NEXT_ROUND');
  assertFileContains(path.join(process.cwd(), 'workspace', 'memory_latest.md'), `source_round_id: ${secondLabel}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'handoff_latest.md'), `source_round_id: ${secondLabel}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'next_builder_prompt.md'), `current_round_id: ${secondTargetRound}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'current_builder_prompt.md'), `round=${secondTargetRound}`);
  assertFileContains(path.join(process.cwd(), 'workspace', 'current_auditor_prompt.md'), `round=${secondTargetRound}`);
  const secondIndex = readJson(indexPath);
  if (!secondIndex.rounds.some((x) => Number(x.round_id) === secondTargetRound)) {
    throw new Error('archive_index.json missing second smoke round.');
  }
  assertFileContains(path.join(process.cwd(), 'workspace', 'archive', 'archive_index.md'), `| ${secondTargetRound} |`);

  console.log(`\nelectron smoke PASS (total ${now() - t0}ms)`);
  console.log('three-panel UI PASS');
  console.log('mock builder terminal output PASS');
  console.log('mock auditor terminal output PASS');
  console.log('archive and loop log PASS');
  console.log('handoff persistence PASS');
  console.log('archive index round presence PASS');
  console.log('handoff UI status PASS');
  console.log('review panel load/save PASS');
  console.log('next prompt review flag PASS');
  console.log('archive index backfill PASS');
  console.log('state update PASS');
  console.log('second round fresh start trigger PASS');

  if (stderr.trim()) {
    console.log('electron stderr captured:');
    console.log(stderr.trim());
  }
}

main()
  .catch((error) => {
    console.error(`electron smoke FAIL: ${error.message}`);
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
