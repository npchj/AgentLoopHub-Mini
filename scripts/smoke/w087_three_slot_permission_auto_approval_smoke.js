// W087: Three-side permission auto-approval regression smoke.
// Covers Reviewer/Planner and Builder/Worker parity without launching real CLIs.

const fs = require('fs');
const path = require('path');
const ptyManager = require('../../electron/ptyManager');
const autoExecutionGuard = require('../../src/security/autoExecutionGuard');

let failures = 0;

function check(name, condition, detail) {
  if (condition) {
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failures += 1;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

function detect(text, providerId, slotId) {
  return ptyManager.detectAutoApprovalPromptForTest(text, {
    providerId: providerId || 'opencode',
    slotId: slotId || ''
  });
}

const targetDir = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
const runDir = path.join(targetDir, '.agentloophub', 'runs', 'run_w087');
const reviewerPlanDir = path.join(runDir, '00_auditor_plan');
const reviewerReviewDir = path.join(runDir, '01_auditor_review');
const workerStepDir = path.join(runDir, '01_builder_round');

const reviewerPromptWithNegatedPolicy = [
  'Read file outside working directory requires approval.',
  path.join(reviewerPlanDir, 'input.md'),
  'Safety policy: Do not read API key, token, password, cookie, or .env.',
  'Safety policy: Do NOT modify C:\\Windows\\System32, registry, or global config.',
  'Do you want to allow this file access?',
  '1. Yes',
  '2. No'
].join('\n');

const reviewerDecision = detect(reviewerPromptWithNegatedPolicy, 'claude', 'reviewer');
check('reviewer side cross-folder prompt auto-approved', reviewerDecision.matched && reviewerDecision.shouldRespond && !reviewerDecision.blocked, JSON.stringify(reviewerDecision));
check('reviewer side numbered response uses option 1', reviewerDecision.response === '1\r', JSON.stringify(reviewerDecision));

const workerPrompt = [
  'Permission required',
  'The CLI wants to write a file outside the current directory:',
  path.join(workerStepDir, 'result.json'),
  'Do you want to allow this? [y/n]'
].join('\n');

const workerDecision = detect(workerPrompt, 'opencode', 'worker');
check('worker side cross-folder prompt auto-approved', workerDecision.matched && workerDecision.shouldRespond && !workerDecision.blocked, JSON.stringify(workerDecision));
check('worker side yes-no response uses y', workerDecision.response === 'y\r', JSON.stringify(workerDecision));

const crossFolderDecision = detect([
  'Permission required to access path outside targetDir:',
  path.join(runDir, '02_auditor_review', 'input.md'),
  'Allow / Deny'
].join('\n'), 'opencode', 'reviewer');
check('outside targetDir permission classified as auto-approvable cross-folder request', crossFolderDecision.matched && crossFolderDecision.shouldRespond && !crossFolderDecision.blocked, JSON.stringify(crossFolderDecision));

let reviewerState = ptyManager.createAutoApprovalStateForTest(targetDir, 'claude', {
  stepType: 'auditor_step',
  stepDir: reviewerPlanDir,
  resultPath: path.join(reviewerPlanDir, 'result.json')
}, null);
reviewerState.sentCount = 1;
reviewerState.blockedCount = 1;
reviewerState.lastAt = Date.now();
reviewerState.lastSignature = 'old-reviewer-prompt';
reviewerState.totalSentCount = 3;
reviewerState.totalBlockedCount = 2;
reviewerState = ptyManager.createAutoApprovalStateForTest(targetDir, 'claude', {
  stepType: 'auditor_step',
  stepDir: reviewerReviewDir,
  resultPath: path.join(reviewerReviewDir, 'result.json')
}, reviewerState);
check('reviewer reused PTY gets fresh per-step approval counters', reviewerState.sentCount === 0 && reviewerState.blockedCount === 0 && reviewerState.lastSignature === '' && reviewerState.totalSentCount === 3 && reviewerState.totalBlockedCount === 2, JSON.stringify(reviewerState));

let workerState = ptyManager.createAutoApprovalStateForTest(targetDir, 'opencode', {
  stepType: 'builder_step',
  stepDir: workerStepDir,
  resultPath: path.join(workerStepDir, 'result.json')
}, null);
workerState.sentCount = 1;
workerState.lastAt = Date.now();
workerState.lastSignature = 'old-worker-prompt';
workerState = ptyManager.createAutoApprovalStateForTest(targetDir, 'opencode', {
  stepType: 'builder_step',
  stepDir: path.join(runDir, '02_builder_round'),
  resultPath: path.join(runDir, '02_builder_round', 'result.json')
}, workerState);
check('worker reused PTY gets fresh per-step approval counters', workerState.sentCount === 0 && workerState.lastAt === 0 && workerState.lastSignature === '', JSON.stringify(workerState));

const strictPermState = autoExecutionGuard.createPermissionState('w087-strict');
strictPermState.mode = 'strict';
const outsideWrite = autoExecutionGuard.evaluateAction({
  type: 'file_write',
  path: 'C:\\Temp\\aglh_w087_outside.txt'
}, strictPermState, targetDir, 'C:\\AgentLoopHub Mini');
check('strict targetDir boundary blocks unsafe outside write', outsideWrite.allowed === false && outsideWrite.reason === 'OUTSIDE_TARGETDIR_STRICT' && outsideWrite.requires_human, JSON.stringify(outsideWrite));

const insideWrite = autoExecutionGuard.evaluateAction({
  type: 'file_write',
  path: path.join(targetDir, 'safe.txt')
}, strictPermState, targetDir, 'C:\\AgentLoopHub Mini');
check('strict targetDir boundary still allows targetDir write', insideWrite.allowed === true && !insideWrite.requires_human, JSON.stringify(insideWrite));

const credentialDecision = detect([
  'Permission required to read API key from .env',
  'Do you want to allow this credential access? Yes / No'
].join('\n'), 'opencode', 'reviewer');
check('credential read/export prompt requires human approval', credentialDecision.matched && credentialDecision.blocked && !credentialDecision.shouldRespond, JSON.stringify(credentialDecision));

const systemDecision = detect([
  'Permission required to write file C:\\Windows\\System32\\drivers\\etc\\hosts',
  'Do you want to allow this system file write? Allow / Deny'
].join('\n'), 'opencode', 'worker');
check('system file prompt requires human approval', systemDecision.matched && systemDecision.blocked && !systemDecision.shouldRespond, JSON.stringify(systemDecision));

const globalConfigDecision = detect([
  'Permission required to edit global config',
  'Do you want to allow this config write? Allow / Deny'
].join('\n'), 'opencode', 'worker');
check('global config prompt requires human approval', globalConfigDecision.matched && globalConfigDecision.blocked && !globalConfigDecision.shouldRespond, JSON.stringify(globalConfigDecision));

const ptySource = fs.readFileSync(path.join(__dirname, '..', '..', 'electron', 'ptyManager.js'), 'utf8');
check('direct relay reuse refreshes auto approval transcript', ptySource.indexOf("existing.mode === 'DIRECT_RELAY'") >= 0 && ptySource.indexOf("existing.autoApprovalTranscript = ''") >= 0, 'ptyManager reuse path');

const mainSource = fs.readFileSync(path.join(__dirname, '..', '..', 'electron', 'main.js'), 'utf8');
check('pty auto path refreshes reused reviewer/worker context', mainSource.indexOf('pty_auto_reuse_context_refreshed') >= 0 && mainSource.indexOf('autoApprovePermissionPrompts: true') >= 0, 'main pty auto path');

if (failures > 0) {
  console.error('\n' + failures + ' W087 permission auto-approval smoke check(s) failed.');
  process.exit(1);
}

console.log('\nW087 permission auto-approval smoke checks passed.');
