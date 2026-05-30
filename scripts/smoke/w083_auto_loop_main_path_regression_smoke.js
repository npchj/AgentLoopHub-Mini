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
const mainPath = path.join(root, 'electron', 'main.js');
const ptyPath = path.join(root, 'electron', 'ptyManager.js');
const rendererPath = path.join(root, 'src', 'renderer.js');

const main = fs.readFileSync(mainPath, 'utf8');
const pty = fs.readFileSync(ptyPath, 'utf8');
const renderer = fs.readFileSync(rendererPath, 'utf8');

const workerDecl = main.indexOf('const workerProviderId = providerDoctor.normalizeProviderId');
const reviewerDecl = main.indexOf('const reviewerProviderId = providerDoctor.normalizeProviderId');
const startPayloadLog = main.indexOf("eventType: 'main_start_payload_received'");

check('provider ids declared before start payload log',
  workerDecl >= 0 && reviewerDecl >= 0 && startPayloadLog >= 0 && workerDecl < startPayloadLog && reviewerDecl < startPayloadLog,
  'workerDecl=' + workerDecl + ' reviewerDecl=' + reviewerDecl + ' log=' + startPayloadLog);

check('slot gate is relaxed warning, not hard failure',
  main.includes("eventType: 'auto_gate_relaxed'") &&
  main.includes('SLOT GATE WARN') &&
  !main.includes('REVIEWER_NO_AUTOMATION_ADAPTER') &&
  !main.includes('WORKER_NO_AUTOMATION_ADAPTER') &&
  !main.includes('SLOT GATE FAILED'));

check('setup status is warning-only in PTY auto path',
  main.includes('Continuing with PTY prompt injection') &&
  main.includes('gateRelaxed: true') &&
  !main.includes('SETUP_REQUIRED_'));

check('worker execution mode falls back to pty_prompt_resultfile',
  main.includes('function canUsePtyPromptResultFile') &&
  main.includes('else if (canUsePtyPromptResultFile(workerProviderId, workerCap))') &&
  main.includes("executionMode = 'pty_prompt_resultfile'"));

check('reviewer planning and review prefer Claude one-shot before PTY fallback',
  main.includes('function selectReviewerExecutionMode(providerId, cap)') &&
  main.includes("if (providerId === 'claude' && cap && cap.oneShotReady) return 'oneshot'") &&
  main.includes("return canUsePtyPromptResultFile(providerId, cap) ? 'pty_prompt_resultfile' : 'oneshot'") &&
  main.includes('var planExecutionMode = selectReviewerExecutionMode(reviewerProviderId, reviewerCap)') &&
  main.includes('var revReviewMode = selectReviewerExecutionMode(reviewerProviderId, reviewerCap)'));

check('legacy auto PTY spawn removed (task_02)',
  !main.includes('autoSpawnLoopProviderPty') &&
  !main.includes('options.autoSpawnLoopProviderPty === true') &&
  !main.includes('Legacy auto PTY spawn skipped'));

check('direct relay reuses existing provider PTY',
  pty.includes("existing && (existing.mode === 'PROVIDER_MODE' || existing.mode === 'DIRECT_RELAY') && existing.providerProcessRunning && existingCwdMatches") &&
  pty.includes('return existing;'));

check('direct relay instruction accepts provider mode',
  pty.includes("session.mode !== 'DIRECT_RELAY' && session.mode !== 'PROVIDER_MODE'") &&
  pty.includes("session.mode === 'DIRECT_RELAY' || session.mode === 'PROVIDER_MODE'"));

check('provider mode transcript is captured',
  pty.includes('combinedTranscript:') &&
  pty.includes('session.combinedTranscript += data'));

check('renderer shows PTY-AUTO terminal stream',
  renderer.includes('autoPtyTerminalStreamActive') &&
  renderer.includes("[PTY-AUTO]") &&
  renderer.includes('isTaggedSchedulerData') &&
  renderer.includes('!autoPtyTerminalStreamActive[role]'));

console.log('\nw083 auto loop main path regression smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
