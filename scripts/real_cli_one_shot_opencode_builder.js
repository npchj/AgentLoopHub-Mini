const { createOneShotApproval, validateApproval, consumeApproval, revokeApproval, resetApproval, getApproval, buildApprovalAuditEntry } = require('../src/loop/realCliOneShotApproval');
const { runOneShotPreflight, buildPreflightAuditEntry } = require('../src/loop/realCliOneShotPreflight');
const { attemptOneShotSpawn, buildOneShotLedger, writeLedgerAndAudit } = require('../src/loop/realCliOneShotRunner');
const fs = require('fs');
const path = require('path');

const PROJECT_DIR = process.cwd();
const WORKSPACE_DIR = path.join(PROJECT_DIR, 'workspace');
const START_TIME = new Date().toISOString();

console.log('===== AgentLoopHub Mini - W033 Real CLI One-Shot =====');
console.log(`START: ${START_TIME}`);
console.log(`CWD: ${PROJECT_DIR}`);
console.log(`WORKSPACE: ${WORKSPACE_DIR}`);
console.log('');

function exitWith(code, message) {
  console.log(message);
  process.exit(code);
}

function section(title) {
  console.log(`\n--- ${title} ---`);
}

function writeCompletionStatus(status, detail) {
  const statusFile = path.join(WORKSPACE_DIR, 'w033_completion_status.json');
  const statusMd = path.join(WORKSPACE_DIR, 'w033_completion_status.md');
  const st = {
    windowId: 'AGENTLOOP-MINI-W033',
    stageId: 'AGENTLOOP-MINI-P6-S033',
    stageName: 'USER-APPROVED-OPENCODE-BUILDER-REAL-CLI-ONE-SHOT-TRIAL',
    completionStatus: status,
    detail,
    completedAt: new Date().toISOString()
  };
  fs.writeFileSync(statusFile, JSON.stringify(st, null, 2), 'utf8');
  fs.writeFileSync(statusMd, [
    '# W033 Completion Status',
    `Status: **${status}**`,
    detail,
    `Completed: ${st.completedAt}`
  ].join('\n'), 'utf8');
}

async function main() {

// Ensure workspace
fs.mkdirSync(path.join(WORKSPACE_DIR, 'logs'), { recursive: true });

// Generate prerequisite artifacts if needed
section('Generating prerequisite artifacts');
try {
  require('../src/loop/w031FinalPreOneShotSeal').generateFinalSeal(WORKSPACE_DIR);
  require('../src/loop/w030FrozenApprovalSnapshot').generateFrozenSnapshot(WORKSPACE_DIR);
  require('../src/loop/realCliApprovalPacket').generateApprovalPacket(WORKSPACE_DIR);
  require('../src/loop/realCliRollbackPlan').generateRollbackPlan(WORKSPACE_DIR);
  require('../src/loop/w030DraftPrompt').generateDraftPrompt(WORKSPACE_DIR);
  require('../src/loop/w032FinalGoNoGoReport').generateGoNoGoReport(WORKSPACE_DIR);
  console.log('Prerequisite artifacts generated.');
} catch (e) {
  console.log('Note: could not generate some artifacts:', e.message);
}

// ================================================================
// PHASE 1: APPROVAL VALIDATION
// ================================================================
section('PHASE 1: Approval Validation');

resetApproval();

const approvalHashFromEnv = process.env.AGENTLOOP_ONE_SHOT_APPROVAL_HASH ||
                            process.argv.find(a => a.startsWith('--approval-hash='))?.split('=')[1] ||
                            '';

if (!approvalHashFromEnv) {
  console.error('BLOCKED: No approval hash provided.');
  console.error('Set AGENTLOOP_ONE_SHOT_APPROVAL_HASH environment variable or use --approval-hash=<hash>');
  writeCompletionStatus('BLOCKED', 'No approval hash provided');
  exitWith(1, 'BLOCKED_APPROVAL_NO_HASH');
}

console.log(`Approval hash received: ${approvalHashFromEnv.slice(0, 16)}...`);

const approval = createOneShotApproval({
  providedHash: approvalHashFromEnv,
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 600
});

console.log(`Approval created: hashMatched=${approval.hashMatched}, provider=${approval.providerId}, role=${approval.role}, scope=${approval.scope}`);
console.log(`Approval hash recorded: ${approval.approvalHashRecorded}`);
console.log(`Approval plain text stored: ${approval.approvalPlainTextStored}`);

const approvalValidation = validateApproval();
console.log(`Approval validation: ${approvalValidation.valid ? 'PASS' : 'BLOCKED'} (${approvalValidation.reason})`);

if (!approvalValidation.valid) {
  console.error('BLOCKED: Approval validation failed.');
  writeCompletionStatus('BLOCKED', `APPROVAL_INVALID: ${approvalValidation.reason}`);
  exitWith(1, 'BLOCKED_APPROVAL_INVALID');
}

// ================================================================
// PHASE 2: PREFLIGHT
// ================================================================
section('PHASE 2: Preflight Checks');

const preflight = runOneShotPreflight(WORKSPACE_DIR);
console.log(`Preflight: ${preflight.passed ? 'PASS' : 'FAIL'} (${preflight.passCount}/${preflight.checkCount} checks passed)`);

for (const check of preflight.checks) {
  console.log(`  [${check.pass ? 'PASS' : 'FAIL'}] ${check.item} ${check.detail ? '(' + check.detail + ')' : ''}`);
}

if (!preflight.passed) {
  console.error('BLOCKED: Preflight checks failed.');
  writeCompletionStatus('BLOCKED', 'PREFLIGHT_FAILED');
  exitWith(1, 'BLOCKED_PREFLIGHT_FAILED');
}

// ================================================================
// PHASE 3: ONE-SHOT SPAWN (THE ONLY REAL SPAWN ATTEMPT)
// ================================================================
section('PHASE 3: One-Shot Spawn');

console.log('Attempting ONE real CLI spawn...');
console.log('Provider: opencode');
console.log('Role: builder');
console.log('Scope: one-round');
console.log('Timeout: 90 seconds');
console.log('');

const spawnResult = await attemptOneShotSpawn({
  cwd: PROJECT_DIR,
  timeoutMs: 90000,
  providerCommand: 'opencode',
  workspaceDir: WORKSPACE_DIR
});

console.log('');
console.log('--- Spawn Result ---');
console.log('actuallySpawned: ' + spawnResult.actuallySpawned);
console.log('spawnResult: ' + spawnResult.spawnResult);
console.log('spawnPid: ' + (spawnResult.spawnPid || 'N/A'));
console.log('spawnExitCode: ' + (spawnResult.spawnExitCode !== null ? spawnResult.spawnExitCode : 'N/A'));
console.log('spawnKilled: ' + spawnResult.spawnKilled);
console.log('spawnAttemptCount: ' + spawnResult.spawnAttemptCount);
console.log('spawnRetryCount: ' + spawnResult.spawnRetryCount);
console.log('durationMs: ' + spawnResult.durationMs);
console.log('opencodeCommandNotFound: ' + spawnResult.opencodeCommandNotFound);
console.log('opencodeAuthOrConfigRequired: ' + spawnResult.opencodeAuthOrConfigRequired);
console.log('opencodeExitedCleanly: ' + spawnResult.opencodeExitedCleanly);

if (spawnResult.stdoutSummary) {
  console.log('\n--- Stdout Summary ---');
  console.log(spawnResult.stdoutSummary);
}

if (spawnResult.stderrSummary) {
  console.log('\n--- Stderr Summary ---');
  console.log(spawnResult.stderrSummary);
}

// ================================================================
// PHASE 4: LEDGER & AUDIT
// ================================================================
section('PHASE 4: Ledger & Audit');

const ledger = buildOneShotLedger(spawnResult, approval, preflight);
console.log('Ledger built: stage=' + ledger.stage + ', actuallySpawned=' + ledger.actuallySpawned);

const paths = writeLedgerAndAudit(ledger, WORKSPACE_DIR);
console.log('Ledger JSON: ' + paths.jsonLedgerPath);
console.log('Ledger MD: ' + paths.mdLedgerPath);
console.log('Audit JSON: ' + paths.jsonAuditPath);
console.log('Audit MD: ' + paths.mdAuditPath);

// Verify audit security
const auditContent = fs.readFileSync(paths.jsonAuditPath, 'utf8');
const auditLower = auditContent.toLowerCase();
console.log('Audit security check:');
const secChecks = ['apikey', 'secret', 'token', 'cookie', 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95'];
let secPassed = true;
for (const s of secChecks) {
  const found = auditLower.includes(s);
  console.log('  Contains "' + s + '": ' + (found ? 'WARNING!' : 'CLEAN'));
  if (found) secPassed = false;
}

// ================================================================
// PHASE 5: CLEANUP
// ================================================================
section('PHASE 5: Cleanup');

consumeApproval();
console.log('Approval consumed.');

const postConsumeValidation = validateApproval();
console.log('Post-consume validation: ' + (postConsumeValidation.valid ? 'STILL VALID (should be false)' : 'CONSUMED (correct)'));

// Rebuild ledger with consumed state
const finalLedger = buildOneShotLedger(spawnResult, getApproval(), preflight);
writeLedgerAndAudit(finalLedger, WORKSPACE_DIR);
console.log('Final ledger updated with approvalConsumed=true');

resetApproval();
console.log('Approval state reset.');

// Final status
const finalResult = spawnResult.spawnResult;
let completionStatus;
if (spawnResult.opencodeCommandNotFound) {
  completionStatus = 'BLOCKED_PROVIDER_NOT_FOUND';
} else if (spawnResult.opencodeAuthOrConfigRequired) {
  completionStatus = 'BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED';
} else if (spawnResult.spawnKilled) {
  completionStatus = 'TIMEOUT';
} else if (spawnResult.opencodeExitedCleanly) {
  completionStatus = 'COMPLETED_CLEAN_EXIT';
} else if (!spawnResult.actuallySpawned) {
  completionStatus = 'BLOCKED_NOT_SPAWNED';
} else {
  completionStatus = 'COMPLETED_EXIT_' + spawnResult.spawnExitCode;
}

writeCompletionStatus(completionStatus, 'One-shot trial completed. See ledger and audit for details.');

console.log('');
console.log('===== W033 Real CLI One-Shot Complete =====');
console.log('COMPLETION_STATUS: ' + completionStatus);
console.log('END: ' + new Date().toISOString());
}

main().then(() => { process.exit(0); }).catch((err) => {
  console.error('FATAL: ' + err.message);
  process.exit(1);
});
