const fs = require('fs');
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

const successDespiteExitOne = fileMailboxLoop.classifyPtyResultFileOutcome(true, {
  exitCode: 1,
  resultJsonValid: true,
  resultJsonExists: true,
  processExited: true
});

check('result.json success is not overridden by exitCode=1',
  successDespiteExitOne.ok === true &&
  successDespiteExitOne.finalErrorCode === null &&
  successDespiteExitOne.exitCodeIgnoredBecauseResultJson === true,
  JSON.stringify(successDespiteExitOne));

const missingAfterExit = fileMailboxLoop.classifyPtyResultFileOutcome(false, {
  exitCode: 0,
  resultJsonValid: false,
  resultJsonExists: false,
  processExited: true
});

check('missing result.json remains timeout even if exitCode=0',
  missingAfterExit.ok === false &&
  missingAfterExit.finalErrorCode === 'RESULT_JSON_TIMEOUT',
  JSON.stringify(missingAfterExit));

const root = path.join(__dirname, '..', '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const ptyStart = main.indexOf('async function runPtyPromptResultFileStep');
const ptyEnd = main.indexOf('function buildPtyAutoInstruction', ptyStart);
const ptyBody = main.slice(ptyStart, ptyEnd > ptyStart ? ptyEnd : undefined);

check('PTY step uses shared result outcome classifier',
  ptyBody.includes('fileMailboxLoop.classifyPtyResultFileOutcome(resultJsonDetected, diag)'));
check('PTY step returns ok from result.json detection classifier',
  ptyBody.includes('return { ok: outcome.ok'));
check('PTY step records ignored nonzero exit code diagnostic',
  ptyBody.includes('diag.exitCodeIgnoredBecauseResultJson = outcome.exitCodeIgnoredBecauseResultJson'));
check('PTY step does not set timeout error when result is detected',
  !/if\s*\(resultJsonDetected\)[\s\S]{0,160}finalErrorCode\s*=/.test(ptyBody));

console.log('\nw088 evidence exitcode success smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
