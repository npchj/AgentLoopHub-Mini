const { createW036Approval, validateW036Approval, consumeW036Approval, resetW036Approval, getW036Approval, buildW036ApprovalAudit } = require('../src/loop/w036FreshApproval');
const { runOneShotPreflight } = require('../src/loop/realCliOneShotPreflight');
const { attemptOneShotSpawn, buildOneShotLedger } = require('../src/loop/realCliOneShotRunner');
const { assertW033ApprovalIsConsumed } = require('../src/loop/w034ConsumedApprovalGuard');
const fs = require('fs');
const path = require('path');

const PROJECT_DIR = process.cwd();
const WORKSPACE_DIR = path.join(PROJECT_DIR, 'workspace');
const START_TIME = new Date().toISOString();

console.log('===== AgentLoopHub Mini - W036 Real CLI One-Shot Retry =====');
console.log('START: ' + START_TIME);
console.log('CWD: ' + PROJECT_DIR);
console.log('STAGE: W036 - USER-APPROVED-OPENCODE-BUILDER-REAL-CLI-ONE-SHOT-RETRY');
console.log('');

function exitWith(code, message) {
  console.log(message);
  process.exit(code);
}

function section(title) {
  console.log('\n--- ' + title + ' ---');
}

function writeCompletionStatus(status, detail) {
  const statusFile = path.join(WORKSPACE_DIR, 'w036_completion_status.json');
  const statusMd = path.join(WORKSPACE_DIR, 'w036_completion_status.md');
  const st = {
    windowId: 'AGENTLOOP-MINI-W036',
    stageId: 'AGENTLOOP-MINI-P6-S036',
    stageName: 'USER-APPROVED-OPENCODE-BUILDER-REAL-CLI-ONE-SHOT-RETRY',
    completionStatus: status,
    detail,
    completedAt: new Date().toISOString()
  };
  fs.writeFileSync(statusFile, JSON.stringify(st, null, 2), 'utf8');
  fs.writeFileSync(mdPath, [
    '# W036 Completion Status',
    'Status: **' + status + '**',
    detail,
    'Completed: ' + st.completedAt
  ].join('\n'), 'utf8');
}

async function main() {
  fs.mkdirSync(path.join(WORKSPACE_DIR, 'logs'), { recursive: true });

  // Ensure prerequisite artifacts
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
    console.log('Note: could not generate some artifacts: ' + e.message);
  }

  // ================================================================
  // PHASE 0: Confirm W033 approval remains consumed
  // ================================================================
  section('PHASE 0: W033 Approval Status');
  const w033State = assertW033ApprovalIsConsumed();
  console.log('W033 approval consumed: ' + w033State.w033ApprovalConsumed);
  console.log('W033 approval cannot be reused: ' + w033State.w033ApprovalCannotBeReused);
  console.log('W036 is using a FRESH approval, not W033.');

  // ================================================================
  // PHASE 1: W036 Fresh Approval Validation
  // ================================================================
  section('PHASE 1: W036 Fresh Approval Validation');

  resetW036Approval();

  const approvalHashFromEnv = process.env.AGENTLOOP_W036_APPROVAL_HASH ||
                              process.argv.find(a => a.startsWith('--approval-hash='))?.split('=')[1] ||
                              '';

  if (!approvalHashFromEnv) {
    console.error('BLOCKED: No W036 approval hash provided.');
    console.error('Set AGENTLOOP_W036_APPROVAL_HASH environment variable or use --approval-hash=<hash>');
    writeCompletionStatus('BLOCKED_APPROVAL_INVALID', 'No W036 approval hash provided');
    exitWith(1, 'BLOCKED_W036_NO_APPROVAL_HASH');
  }

  console.log('W036 approval hash received: ' + approvalHashFromEnv.slice(0, 16) + '...');

  const approval = createW036Approval(approvalHashFromEnv);
  console.log('Approval created: hashMatched=' + approval.hashMatched + ', provider=' + approval.providerId + ', role=' + approval.role + ', scope=' + approval.scope);
  console.log('Approval hash recorded: ' + approval.approvalHashRecorded);
  console.log('Approval plain text stored: ' + approval.approvalPlainTextStored);
  console.log('Fresh for W036 only: ' + approval.freshForW036Only);
  console.log('Not W033 approval: ' + approval.notW033Approval);

  const approvalValidation = validateW036Approval();
  console.log('Approval validation: ' + (approvalValidation.valid ? 'PASS' : 'BLOCKED') + ' (' + approvalValidation.reason + ')');

  if (!approvalValidation.valid) {
    console.error('BLOCKED: W036 approval validation failed.');
    writeCompletionStatus('BLOCKED', 'W036_APPROVAL_INVALID: ' + approvalValidation.reason);
    exitWith(1, 'BLOCKED_W036_APPROVAL_INVALID');
  }

  // ================================================================
  // PHASE 2: Preflight
  // ================================================================
  section('PHASE 2: Preflight Checks');

  const preflight = runOneShotPreflight(WORKSPACE_DIR);
  console.log('Preflight: ' + (preflight.passed ? 'PASS' : 'FAIL') + ' (' + preflight.passCount + '/' + preflight.checkCount + ' checks passed)');

  for (const check of preflight.checks) {
    console.log('  [' + (check.pass ? 'PASS' : 'FAIL') + '] ' + check.item + (check.detail ? ' (' + check.detail + ')' : ''));
  }

  if (!preflight.passed) {
    console.error('BLOCKED: Preflight checks failed.');
    consumeW036Approval();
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
  console.log('This is a W036 fresh attempt, NOT W033 retry.');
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
  console.log('whereExeUsed: ' + spawnResult.whereExeUsed);
  console.log('credentialReadByAgentLoopHub: ' + spawnResult.credentialReadByAgentLoopHub);
  console.log('fullTranscriptStored: ' + spawnResult.fullTranscriptStored);

  if (spawnResult.stdoutSummary) {
    console.log('\n--- Stdout Summary ---');
    console.log(spawnResult.stdoutSummary);
  }

  if (spawnResult.stderrSummary) {
    console.log('\n--- Stderr Summary ---');
    console.log(spawnResult.stderrSummary);
  }

  // ================================================================
  // PHASE 4: Cleanup
  // ================================================================
  section('PHASE 4: Cleanup');

  consumeW036Approval();
  console.log('W036 approval consumed.');

  const postConsumeValidation = validateW036Approval();
  console.log('Post-consume validation: ' + (postConsumeValidation.valid ? 'STILL VALID (should be false)' : 'CONSUMED (correct)'));

  // ================================================================
  // PHASE 5: Ledger & Audit
  // ================================================================
  section('PHASE 5: Ledger & Audit');

  const consumedApproval = getW036Approval();
  const ledger = buildOneShotLedger(spawnResult, consumedApproval, preflight);
  ledger.stage = 'W036';
  ledger.w033ApprovalRemainsConsumed = true;
  ledger.w036FreshApprovalUsed = true;
  ledger.w036ApprovalHash = consumedApproval ? consumedApproval.approvalHashRecorded : 'unknown';

  const jsonLedgerPath = path.join(WORKSPACE_DIR, 'w036_ledger.json');
  const mdLedgerPath = path.join(WORKSPACE_DIR, 'w036_ledger.md');
  const jsonAuditPath = path.join(WORKSPACE_DIR, 'w036_audit.json');
  const mdAuditPath = path.join(WORKSPACE_DIR, 'w036_audit.md');

  fs.writeFileSync(jsonLedgerPath, JSON.stringify(ledger, null, 2), 'utf8');
  fs.writeFileSync(mdLedgerPath, [
    '# W036 Real CLI One-Shot Retry Ledger',
    '',
    'Completed: ' + new Date().toISOString(),
    '',
    '| Field | Value |',
    '| --- | --- |',
    '| Stage | ' + ledger.stage + ' |',
    '| Provider | ' + ledger.provider + ' |',
    '| Role | ' + ledger.role + ' |',
    '| Scope | ' + ledger.scope + ' |',
    '| TTL | ' + ledger.ttlSeconds + 's |',
    '| W036 Approval Hash | ' + ledger.w036ApprovalHash + ' |',
    '| W033 Approval Remains Consumed | ' + ledger.w033ApprovalRemainsConsumed + ' |',
    '| Actually Spawned | ' + ledger.actuallySpawned + ' |',
    '| Spawn Result | ' + ledger.spawnResult + ' |',
    '| Spawn Attempt Count | ' + ledger.spawnAttemptCount + ' |',
    '| Spawn Retry Count | ' + ledger.spawnRetryCount + ' |',
    '| OpenCode Command Not Found | ' + ledger.opencodeCommandNotFound + ' |',
    '| OpenCode Exited Cleanly | ' + ledger.opencodeExitedCleanly + ' |',
    '| Duration | ' + ledger.durationMs + 'ms |',
    '| Where.exe Used | ' + ledger.whereExeUsed + ' |',
    '| Credential Read | ' + ledger.credentialReadByAgentLoopHub + ' |',
    '| Full Transcript Stored | ' + ledger.fullTranscriptStored + ' |',
    '| Manual Arm After | ' + ledger.manualArmGateAfter + ' |',
    '| Real CLI Integration After | ' + ledger.realCliIntegrationEnabledAfter + ' |'
  ].join('\n'), 'utf8');

  const audit = {
    ...ledger,
    auditType: 'real_cli_one_shot_w036',
    containsSecret: false,
    containsToken: false,
    containsCookie: false,
    containsPath: false,
    containsGlobalConfig: false,
    containsPlainApprovalPhrase: false,
    containsFullTranscript: false
  };
  fs.writeFileSync(jsonAuditPath, JSON.stringify(audit, null, 2), 'utf8');
  fs.writeFileSync(mdAuditPath, [
    '# W036 Real CLI One-Shot Retry Audit',
    '',
    'Audit Type: real_cli_one_shot_w036',
    'Security: no secrets, tokens, cookies, PATH, config, plaintext approval, or full transcript',
    '',
    '## Spawn Summary',
    'Actually Spawned: ' + ledger.actuallySpawned,
    'Spawn Result: ' + ledger.spawnResult,
    'Spawn Attempt Count: ' + ledger.spawnAttemptCount,
    'OpenCode Command Not Found: ' + ledger.opencodeCommandNotFound,
    'Duration: ' + ledger.durationMs + 'ms',
    '',
    '## Stdout Summary',
    ledger.stdoutSummary || 'N/A',
    '',
    '## Stderr Summary',
    ledger.stderrSummary || 'N/A'
  ].join('\n'), 'utf8');

  console.log('Ledger JSON: ' + jsonLedgerPath);
  console.log('Ledger MD: ' + mdLedgerPath);
  console.log('Audit JSON: ' + jsonAuditPath);
  console.log('Audit MD: ' + mdAuditPath);

  // Security check
  const auditContent = fs.readFileSync(auditResult.jsonAuditPath, 'utf8').toLowerCase();
  const secChecks = ['apikey', 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95', '5b77a63378084be6c1f73d883a0a49c8d9f90da74af4ec59ce35d1174b988877'];
  console.log('Audit security check:');
  for (const s of secChecks) {
    const found = auditContent.includes(s);
    console.log('  Contains "' + s.slice(0, 20) + '...": ' + (found ? 'WARNING!' : 'CLEAN'));
  }

  resetW036Approval();
  console.log('Approval state reset.');

  // Final status
  const completionStatus = spawnResult.opencodeCommandNotFound ? 'BLOCKED_PROVIDER_NOT_FOUND'
    : spawnResult.opencodeAuthOrConfigRequired ? 'BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED'
    : spawnResult.spawnKilled ? 'TIMEOUT_KILLED'
    : spawnResult.opencodeExitedCleanly ? 'PASS_ONE_SHOT_REAL_CLI_CONSUMED'
    : spawnResult.actuallySpawned ? 'COMPLETED_EXIT_' + spawnResult.spawnExitCode
    : 'BLOCKED_NOT_SPAWNED';

  writeCompletionStatus(completionStatus, 'W036 one-shot retry completed.');

  console.log('');
  console.log('===== W036 Real CLI One-Shot Retry Complete =====');
  console.log('COMPLETION_STATUS: ' + completionStatus);
  console.log('W033 approval remains consumed: true');
  console.log('W036 fresh approval used: true');
  console.log('END: ' + new Date().toISOString());
}

main().then(() => { process.exit(0); }).catch((err) => {
  console.error('FATAL: ' + err.message);
  process.exit(1);
});
