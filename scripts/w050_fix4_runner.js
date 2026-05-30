const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const npmBinDir = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'npm')
  : path.join(os.homedir(), 'AppData', 'Roaming', 'npm');
const cmdPath = process.env.OPENCODE_CMD || path.join(npmBinDir, 'opencode.cmd');
const projectDir = path.resolve(__dirname, '..');
const SENTINEL = 'ALH_W050_FIX4_OK';
const PROMPT = 'Print exactly: ' + SENTINEL;

console.log('Command: opencode run "' + PROMPT + '"');

try {
  const result = execSync('"' + cmdPath + '" run "' + PROMPT + '"', {
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
    cwd: projectDir,
    maxBuffer: 10 * 1024 * 1024
  });
  const sentinelFound = result.includes(SENTINEL);
  console.log('EXIT CODE: 0');
  console.log('SENTINEL FOUND: ' + sentinelFound);
  console.log('STDOUT (last 2000 chars):');
  console.log(result.slice(-2000) || '(empty)');
  console.log('\nREAL CLI COMPLETED: ' + sentinelFound);
  console.log('COMPLETION_STATUS: ' + (sentinelFound ? 'PASS' : 'PARTIAL_REAL_CLI_NO_SENTINEL'));

  const ledger = {
    stage: 'W050-FIX4',
    completionStatus: sentinelFound ? 'PASS' : 'PARTIAL_REAL_CLI_NO_SENTINEL',
    sentinel: SENTINEL,
    sentinelFound: sentinelFound,
    manualOpencodeRunSuccess: true,
    execution: {
      spawnAttempted: true, processStarted: true, realCliStarted: true,
      realCliCompleted: sentinelFound, exitCode: 0, sentinelFound: sentinelFound,
      stdoutTail: result.slice(-2000)
    },
    safety: {
      credentialsRead: false, globalConfigModified: false, installAttempted: false,
      destructiveSessionActionPerformed: false, customProviderUsed: false,
      auditorRealCliStarted: false, supervisorRealCliStarted: false
    }
  };
  fs.writeFileSync(path.join(projectDir, 'workspace', 'w050_real_cli_ledger.json'), JSON.stringify(ledger, null, 2), 'utf8');
  console.log('\nLedger written.');
  process.exit(sentinelFound ? 0 : 1);
} catch (e) {
  console.log('EXIT CODE: ' + (e.status || -1));
  console.log('ERROR: ' + e.message.slice(0, 500));
  console.log('STDERR: ' + (e.stderr ? e.stderr.toString().slice(-500) : ''));
  console.log('STDOUT: ' + (e.stdout ? e.stdout.toString().slice(-500) : ''));
  console.log('SENTINEL FOUND: false');
  console.log('COMPLETION_STATUS: PARTIAL_REAL_CLI_EXIT_NONZERO');
  process.exit(1);
}
