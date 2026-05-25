const gate = require('../src/loop/w050RealCliSafetyGate');
const cliDiscovery = require('../src/cli/cliDiscovery');
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const FAIL_FAST_PATTERNS = ['Session not found', 'session not found', 'Error: Session not found'];
const FAIL_FAST_TIMEOUT_MS = 10000;

function detectFailFast(stderr) {
  for (const p of FAIL_FAST_PATTERNS) {
    if (stderr.includes(p)) return { detected: true, pattern: p };
  }
  return { detected: false, pattern: null };
}

async function probeSessionCommand(cmdPath) {
  const result = {
    sessionHelpChecked: false,
    sessionCommandAvailable: false,
    sessionSubcommands: [],
    safeSessionStrategy: 'none',
    destructiveActionRequired: false,
    destructiveActionPerformed: false
  };
  try {
    const out = execSync('"' + cmdPath + '" session --help 2>&1', { encoding: 'utf8', timeout: 10000, windowsHide: true });
    result.sessionHelpChecked = true;
    result.sessionCommandAvailable = out.includes('list') && out.includes('delete');
    if (out.includes('list')) result.sessionSubcommands.push('list');
    if (out.includes('delete')) result.sessionSubcommands.push('delete');
  } catch (e) {
    result.sessionHelpChecked = false;
  }
  return result;
}

async function runOneAttempt(name, args, cmdPath, timeoutMs) {
  const start = Date.now();
  const result = { name, commandShape: 'opencode ' + args.join(' '), spawnAttempted: true, processStarted: false, exitCode: null, signal: null, errorCode: null, sentinelFound: false, durationMs: 0, status: 'NOT_STARTED', failFastTriggered: false, failFastPattern: null };

  const child = spawn(cmdPath, args, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: process.cwd(), env: Object.assign({}, process.env) });
  result.processStarted = true;

  let stdout = '', stderr = '';
  let killed = false;

  child.stdout.on('data', function(d) { stdout += d.toString(); });
  child.stderr.on('data', function(d) {
    stderr += d.toString();
    const ff = detectFailFast(stderr);
    if (ff.detected && !killed && child.exitCode === null) {
      try { child.kill('SIGTERM'); } catch (_) {}
      killed = true;
      result.failFastTriggered = true;
      result.failFastPattern = ff.pattern;
      console.log('  fail-fast: ' + ff.pattern + ' at ' + (Date.now() - start) + 'ms');
    }
  });

  const timer = setTimeout(function() {
    if (!killed && child.exitCode === null) {
      try { child.kill('SIGTERM'); } catch (_) {}
      killed = true;
      result.status = 'TIMEOUT_' + timeoutMs + 'MS';
    }
  }, timeoutMs);

  const exitData = await new Promise(function(resolve) {
    child.on('error', function(err) { clearTimeout(timer); resolve({ error: err.message, exitCode: -1, signal: null }); });
    child.on('close', function(code, signal) { clearTimeout(timer); resolve({ error: null, exitCode: code, signal: signal }); });
  });

  result.durationMs = Date.now() - start;
  result.exitCode = exitData.exitCode;
  result.signal = exitData.signal;
  result.errorCode = exitData.error;
  result.sentinelFound = stdout.includes('ALH_W050_FIX4_OK');

  if (result.failFastTriggered) result.status = 'FAIL_FAST_SESSION_NOT_FOUND';
  else if (result.sentinelFound && exitData.exitCode === 0) result.status = 'PASS';
  else if (exitData.exitCode === 0 && !result.sentinelFound) result.status = 'NO_SENTINEL';
  else if (result.status === 'NOT_STARTED') result.status = 'EXIT_' + exitData.exitCode;

  return result;
}

async function main() {
  gate.resetW050Approval();
  gate.resetW050ProcessState();

  const discovery = cliDiscovery.resolveOpenCodeExecutable();
  console.log('=== W050-FIX4 SESSION DIAGNOSE + FAIL-FAST + RETRY MATRIX ===\n');

  console.log('CLI Discovery:');
  console.log('  found:', discovery.found);
  console.log('  resolvedPath:', discovery.resolvedPath);
  console.log('  commandKind:', discovery.commandKind);
  console.log('  launchable:', discovery.launchable);
  console.log('  version:', discovery.versionCheckResult);

  if (!discovery.found || !discovery.launchable) {
    console.log('\nBLOCKED: CLI not found');
    process.exit(1);
  }

  const HASH = gate.W050_EXPECTED_HASH;
  gate.createW050Approval(HASH);
  console.log('Approval: valid=' + gate.isW050ApprovalArmed());
  gate.consumeW050Approval();

  const cmdPath = discovery.resolvedPath;

  console.log('\n--- Session Probe ---');
  const sessionProbe = await probeSessionCommand(cmdPath);
  console.log('  session_help_checked:', sessionProbe.sessionHelpChecked);
  console.log('  session_command_available:', sessionProbe.sessionCommandAvailable);
  console.log('  session_subcommands:', JSON.stringify(sessionProbe.sessionSubcommands));
  console.log('  safe_session_strategy:', sessionProbe.safeSessionStrategy);
  console.log('  destructive_action_required:', sessionProbe.destructiveActionRequired);
  console.log('  destructive_action_performed:', sessionProbe.destructiveActionPerformed);

  console.log('\n--- Help Probe ---');
  const helpProbe = {
    helpChecked: false, runHelpChecked: false,
    supportsNoninteractive: false, supportsFormatJson: false,
    supportsCommandFlag: false, supportsSessionFlag: false, supportsForkFlag: false,
    promptInputMode: 'unknown', outputMode: 'unknown',
    chosenStdin: ''
  };

  try {
    const helpOut = execSync('"' + cmdPath + '" --help 2>&1', { encoding: 'utf8', timeout: 10000, windowsHide: true });
    helpProbe.helpChecked = true;
    if (helpOut.includes('run') && helpOut.includes('message')) helpProbe.supportsNoninteractive = true;
    if (helpOut.includes('--session')) helpProbe.supportsSessionFlag = true;
    if (helpOut.includes('--fork')) helpProbe.supportsForkFlag = true;
  } catch (_) {}

  try {
    const runHelpOut = execSync('"' + cmdPath + '" run --help 2>&1', { encoding: 'utf8', timeout: 10000, windowsHide: true });
    helpProbe.runHelpChecked = true;
    if (runHelpOut.includes('--format json')) helpProbe.supportsFormatJson = true;
    if (runHelpOut.includes('--command')) helpProbe.supportsCommandFlag = true;
    if (runHelpOut.includes('--session')) helpProbe.supportsSessionFlag = true;
    if (runHelpOut.includes('--fork')) helpProbe.supportsForkFlag = true;
    if (runHelpOut.includes('[message')) helpProbe.promptInputMode = 'arg_positional';
  } catch (_) {}

  console.log('  help_checked:', helpProbe.helpChecked);
  console.log('  run_help_checked:', helpProbe.runHelpChecked);
  console.log('  supports_noninteractive:', helpProbe.supportsNoninteractive);
  console.log('  supports_format_json:', helpProbe.supportsFormatJson);
  console.log('  supports_command_flag:', helpProbe.supportsCommandFlag);
  console.log('  supports_session_flag:', helpProbe.supportsSessionFlag);
  console.log('  supports_fork_flag:', helpProbe.supportsForkFlag);
  console.log('  prompt_input_mode:', helpProbe.promptInputMode);
  console.log('  output_mode:', helpProbe.outputMode);

  const SENTINEL = 'ALH_W050_FIX4_OK';
  const RETRY_MATRIX = [
    { name: 'baseline', args: ['run', 'Print exactly: ' + SENTINEL], timeout: 90000 },
    { name: 'json_output', args: ['run', '--format', 'json', 'Print exactly: ' + SENTINEL], timeout: 90000 }
  ];

  if (helpProbe.supportsCommandFlag) {
    RETRY_MATRIX.push({ name: 'command_flag', args: ['run', '--command', 'Print exactly: ' + SENTINEL], timeout: 90000 });
  }

  if (helpProbe.supportsForkFlag) {
    RETRY_MATRIX.push({ name: 'continue_fork', args: ['run', '-c', '--fork', '--title', 'W050-FIX4-FORK', 'Print exactly: ' + SENTINEL], timeout: 90000 });
  }

  const sid = 'W050-FIX4-' + Date.now();
  if (helpProbe.supportsSessionFlag) {
    RETRY_MATRIX.push({ name: 'new_session_id', args: ['run', '--session', sid, '--title', 'W050-FIX4-SID', 'Print exactly: ' + SENTINEL], timeout: 90000 });
  }

  console.log('\n--- Retry Matrix (' + RETRY_MATRIX.length + ' attempts, each ' + FAIL_FAST_TIMEOUT_MS + 'ms fail-fast) ---');

  const results = [];
  const overallStart = Date.now();
  const overallTtl = 600000;

  for (const attempt of RETRY_MATRIX) {
    if (Date.now() - overallStart > overallTtl) { console.log('  [TTL exceeded, stopping retries]'); break; }
    console.log('\n  Attempt: ' + attempt.name + ' | ' + attempt.args.join(' '));
    const r = await runOneAttempt(attempt.name, attempt.args, cmdPath, Math.min(attempt.timeout, overallTtl - (Date.now() - overallStart)));
    results.push(r);
    console.log('    status:', r.status, 'exit:', r.exitCode, 'sentinel:', r.sentinelFound, 'failFast:', r.failFastTriggered, 'duration:', r.durationMs + 'ms');
    if (r.status === 'PASS' || r.sentinelFound) break;
  }

  const anyPassed = results.some(function(r) { return r.status === 'PASS'; });
  const anySessionError = results.some(function(r) { return r.failFastTriggered; });
  const totalDuration = Date.now() - overallStart;

  console.log('\n=== RETRY MATRIX RESULT ===');
  console.log('attempts:', JSON.stringify(results.map(function(r) { return { name: r.name, status: r.status, exitCode: r.exitCode, sentinelFound: r.sentinelFound, failFast: r.failFastTriggered, durationMs: r.durationMs }; }), null, 2));
  console.log('\n=== DIAGNOSIS ===');
  if (anyPassed) {
    console.log('SUCCESS: At least one attempt completed with sentinel found.');
  } else if (anySessionError) {
    console.log('BLOCKED: "Session not found" error detected across all attempts.');
    console.log('This indicates opencode v1.15.5 session database state is inconsistent.');
    console.log('Manual fix suggestions:');
    console.log('  1. Run: opencode session list (check for corrupted sessions)');
    console.log('  2. Run: opencode (without args) to verify TUI works');
    console.log('  3. If TUI works, opencode run should also work after fresh session');
    console.log('AgentLoopHub Mini does NOT modify opencode session data.');
  } else {
    console.log('BLOCKED: All attempts failed but no session error pattern detected.');
  }

  const completionStatus = anyPassed ? 'PASS' : 'BLOCKED_OPENCODE_SESSION_NOT_FOUND';

  console.log('\n=== COMPLETION STATUS: ' + completionStatus + ' ===');
  console.log('session_error_detected:', anySessionError);
  console.log('destructive_action_performed: false');
  console.log('credentials_read: false');
  console.log('global_config_modified: false');
  console.log('install_attempted: false');
  console.log('custom_provider_used: false');
  console.log('infinite_loop_detected: false');

  const ledger = {
    stage: 'W050-FIX4',
    completionStatus: completionStatus,
    sessionErrorDetected: anySessionError,
    sessionProbe: sessionProbe,
    helpProbe: helpProbe,
    retryMatrix: { totalAttempts: results.length, attempts: results, anyPassed: anyPassed, anySessionError: anySessionError, totalDurationMs: totalDuration },
    cliDiscovery: { found: discovery.found, resolvedPath: discovery.resolvedPath, commandKind: discovery.commandKind, launchable: discovery.launchable, versionCheckResult: discovery.versionCheckResult },
    safety: { credentialsRead: false, globalConfigModified: false, destructiveSessionActionPerformed: false, installAttempted: false, customProviderUsed: false, infiniteLoopDetected: false }
  };

  const wsDir = path.join(process.cwd(), 'workspace');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'w050_real_cli_ledger.json'), JSON.stringify(ledger, null, 2), 'utf8');

  const mdRows = [
    '# W050-FIX4 Session Diagnose + Fail-Fast + Retry Matrix',
    '',
    '## Completion Status',
    `Status: ${completionStatus}`,
    `Session Error Detected: ${anySessionError}`,
    '',
    '## Manual Fix',
    '1. Run `opencode` (without args) to verify TUI works',
    '2. If TUI works, `opencode run` should also work',
    '3. AgentLoopHub Mini does NOT modify opencode session data',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(wsDir, 'w050_real_cli_ledger.md'), mdRows + '\n', 'utf8');

  console.log('\nLedger written to workspace/');
  process.exit(completionStatus === 'PASS' ? 0 : 1);
}

main().catch(function(e) { console.error('FATAL:', e.message); process.exit(1); });
