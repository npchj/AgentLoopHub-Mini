const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failed += 1;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

const root = path.join(__dirname, '..', '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const startIdx = main.indexOf('function startSupervisorMonitorTimer');
const reconcileIdx = main.indexOf('function reconcileSupervisorMonitorTimer');
const startBody = main.slice(startIdx, reconcileIdx > startIdx ? reconcileIdx : undefined);
const reconcileBody = main.slice(reconcileIdx, main.indexOf('function writeAppStateWithMonitor', reconcileIdx));

check('timer stores active interval in memory',
  main.includes('let supervisorMonitorTimerIntervalMinutes = null'));
check('timer start returns early when interval unchanged',
  startBody.includes('supervisorMonitorTimer && supervisorMonitorTimerIntervalMinutes === intervalMinutes') &&
  startBody.includes('return;'));
check('timer no longer stops before every start',
  !startBody.includes("stopSupervisorMonitorTimer('restart_before_start')"));
check('timer stops only on interval change while already running',
  startBody.includes("stopSupervisorMonitorTimer('interval_changed')"));
check('timer clears remembered interval on stop',
  main.includes('supervisorMonitorTimerIntervalMinutes = null;'));
check('state writes still reconcile running/not-running boundary',
  reconcileBody.includes('isLoopRunningState(appState)') &&
  reconcileBody.includes('startSupervisorMonitorTimer') &&
  reconcileBody.includes('stopSupervisorMonitorTimer'));

console.log('\nw088 supervisor timer smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
