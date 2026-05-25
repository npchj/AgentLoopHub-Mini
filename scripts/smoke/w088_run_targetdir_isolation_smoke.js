const fs = require('fs');
const os = require('os');
const path = require('path');

const fileMailboxLoop = require('../../src/loop/fileMailboxLoop');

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

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

const root = path.join(__dirname, '..', '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const loopStart = main.indexOf('async function runOneShotFileMailboxLoop');
const loopEnd = main.indexOf('// ============================================================\r\n// LEGACY: Old loop functions preserved', loopStart);
const body = main.slice(loopStart, loopEnd > loopStart ? loopEnd : undefined);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aglh_w088_isolation_'));
try {
  const targetA = path.join(tempRoot, 'targetA');
  const targetB = path.join(tempRoot, 'targetB');
  fs.mkdirSync(targetA, { recursive: true });
  fs.mkdirSync(targetB, { recursive: true });

  const oldRun = fileMailboxLoop.createRunDir(targetA);
  const currentRun = fileMailboxLoop.createRunDir(targetB);
  const oldStep = fileMailboxLoop.getStepDir(oldRun.runDir, '01_builder_round_001');
  const currentStep = fileMailboxLoop.getStepDir(currentRun.runDir, '01_builder_round_001');
  const outsideStep = path.join(targetA, '.agentloophub', 'runs', 'stale_run', '01_builder_round_001');

  writeJson(path.join(oldStep, 'result.json'), { type: 'builder_result', status: 'STALE_OLD_RUN' });
  writeJson(path.join(currentStep, 'result.json'), { type: 'builder_result', status: 'CURRENT_RUN' });
  writeJson(path.join(outsideStep, 'result.json'), { type: 'builder_result', status: 'STALE_OUTSIDE_RUN' });

  const current = fileMailboxLoop.readResultJsonForRun(currentRun.runDir, currentStep);
  const staleOld = fileMailboxLoop.readResultJsonForRun(currentRun.runDir, oldStep);
  const staleOutside = fileMailboxLoop.readResultJsonForRun(currentRun.runDir, outsideStep);

  check('current run result is readable', current && current.status === 'CURRENT_RUN', JSON.stringify(current));
  check('old targetDir run result is not readable for current run', staleOld === null, JSON.stringify(staleOld));
  check('outside stale run result is not readable for current run', staleOutside === null, JSON.stringify(staleOutside));
  check('isPathInside rejects sibling run', fileMailboxLoop.isPathInside(currentRun.runDir, oldStep) === false);
  check('isPathInside accepts current step', fileMailboxLoop.isPathInside(currentRun.runDir, currentStep) === true);
  check('isPathInside rejects empty run boundary', fileMailboxLoop.isPathInside('', currentStep) === false);

  check('default mailbox loop uses run-scoped result reader',
    body.includes('readResultJsonForRun(runDir, stepDir)') &&
    body.includes('readResultJsonForRun(runDir, currentStepDir)') &&
    body.includes('readResultJsonForRun(runDir, attemptStepDir)'));
  check('default mailbox loop writes active run context',
    body.includes('activeRunId: runName') &&
    body.includes('activeRunTargetDir: targetDir') &&
    body.includes('lastActiveRunId: runName'));
  check('default mailbox loop clears only current active run at finalize',
    body.includes('shouldClearActiveRun') &&
    body.includes("activeRunId: shouldClearActiveRun ? '' : latestState.activeRunId"));
} catch (error) {
  failed += 1;
  console.error('[FAIL] smoke threw - ' + error.stack);
} finally {
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
}

console.log('\nw088 run targetDir isolation smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
