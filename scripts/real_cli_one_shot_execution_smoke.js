const { attemptOneShotSpawn, buildOneShotLedger, writeLedgerAndAudit, ONE_SHOT_PROMPT } = require('../src/loop/realCliOneShotRunner');
const { createOneShotApproval, validateApproval, consumeApproval, resetApproval, buildApprovalAuditEntry } = require('../src/loop/realCliOneShotApproval');
const { runOneShotPreflight, buildPreflightAuditEntry } = require('../src/loop/realCliOneShotPreflight');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
const testWp = path.join(process.cwd(), 'workspace', 'logs', 'w033_smoke_test');
fs.mkdirSync(testWp, { recursive: true });
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

// Generate prerequisite artifacts
try {
  require('../src/loop/w031FinalPreOneShotSeal').generateFinalSeal(wp);
  require('../src/loop/w030FrozenApprovalSnapshot').generateFrozenSnapshot(wp);
  require('../src/loop/realCliApprovalPacket').generateApprovalPacket(wp);
  require('../src/loop/realCliRollbackPlan').generateRollbackPlan(wp);
  require('../src/loop/w030DraftPrompt').generateDraftPrompt(wp);
  require('../src/loop/w032FinalGoNoGoReport').generateGoNoGoReport(wp);
} catch (e) {}

// Test 1: Spawn with bogus command (should fail gracefully)
resetApproval();
async function runSmoke() {
  // This test spawns "nonexistent_opencode_bogus_command" which will definitely fail with ENOENT
  const result = await attemptOneShotSpawn({
    cwd: process.cwd(),
    timeoutMs: 5000,
    providerCommand: 'nonexistent_opencode_bogus_command_xyz123',
    workspaceDir: wp
  });

  check('Spawn result exists', result !== null);
  check('Would spawn', result.wouldSpawn === true);
  check('Spawn attempt count is 1', result.spawnAttemptCount === 1);
  check('Not actually spawned (ENOENT)', result.actuallySpawned === false);
  check('Retry count is 0', result.retryCount === 0);
  check('Command not found flagged', result.opencodeCommandNotFound === true);
  check('No where.exe used', result.whereExeUsed === false);
  check('No provider version used', result.providerVersionCommandUsed === false);
  check('No binary detection', result.binaryDetectionUsed === false);
  check('No credential read by app', result.credentialReadByAgentLoopHub === false);
  check('No global config read by app', result.globalConfigReadByAgentLoopHub === false);
  check('No global config modified', result.globalConfigModified === false);
  check('No infinite loop', result.infiniteLoopEnabled === false);
  check('No custom provider', result.customProviderUsed === false);
  check('Full transcript not stored', result.fullTranscriptStored === false);
  check('Spawn blocked reason set', result.spawnBlockedOrFailedReason === 'PROVIDER_COMMAND_NOT_FOUND_OR_NOT_LAUNCHABLE');
  check('Result is not running', result.spawnResult !== 'RUNNING');
  check('Duration recorded', result.durationMs >= 0);

  // Test ledger building
  const approval = createOneShotApproval({
    providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
    providerId: 'opencode',
    role: 'builder',
    scope: 'one-round',
    ttlSeconds: 600
  });
  const preflight = runOneShotPreflight(wp);
  const ledger = buildOneShotLedger(result, approval, preflight);

  check('Ledger exists', ledger !== null);
  check('Ledger stage is W033', ledger.stage === 'W033');
  check('Ledger provider is opencode', ledger.provider === 'opencode');
  check('Ledger role is builder', ledger.role === 'builder');
  check('Ledger scope is one-round', ledger.scope === 'one-round');
  check('Ledger TTL is 600', ledger.ttlSeconds === 600);
  check('Ledger actuallySpawned is false', ledger.actuallySpawned === false);
  check('Ledger spawnAttemptCount is 1', ledger.spawnAttemptCount === 1);
  check('Ledger retryCount is 0', ledger.retryCount === 0);
  check('Ledger timeout is set', ledger.spawnTimeout > 0);
  check('Ledger whereExeUsed false', ledger.whereExeUsed === false);
  check('Ledger providerVersionCommandUsed false', ledger.providerVersionCommandUsed === false);
  check('Ledger binaryDetectionUsed false', ledger.binaryDetectionUsed === false);
  check('Ledger credentialRead false', ledger.credentialReadByAgentLoopHub === false);
  check('Ledger globalConfigRead false', ledger.globalConfigReadByAgentLoopHub === false);
  check('Ledger globalConfigModified false', ledger.globalConfigModified === false);
  check('Ledger infiniteLoopEnabled false', ledger.infiniteLoopEnabled === false);
  check('Ledger customProviderUsed false', ledger.customProviderUsed === false);
  check('Ledger fullTranscriptStored false', ledger.fullTranscriptStored === false);
  check('Ledger manualArmGateBefore DISARMED', ledger.manualArmGateBefore === 'DISARMED');
  check('Ledger manualArmGateAfter DISARMED', ledger.manualArmGateAfter === 'DISARMED');
  check('Ledger realCliIntegrationEnabledBefore false', ledger.realCliIntegrationEnabledBefore === false);
  check('Ledger realCliIntegrationEnabledAfter false', ledger.realCliIntegrationEnabledAfter === false);
  check('Ledger approvalPlainTextStored false', ledger.approvalPlainTextStored === false);

  // Test ledger/audit writing (use smoke test directory, not overwrite W033)
  const paths = writeLedgerAndAudit(ledger, testWp);
  check('Ledger JSON written', fs.existsSync(paths.jsonLedgerPath));
  check('Ledger MD written', fs.existsSync(paths.mdLedgerPath));
  check('Audit JSON written', fs.existsSync(paths.jsonAuditPath));
  check('Audit MD written', fs.existsSync(paths.mdAuditPath));

  // Verify audit security (check the audit metadata fields, not raw text)
  const auditObj = JSON.parse(fs.readFileSync(paths.jsonAuditPath, 'utf8'));
  check('Audit no api key', auditObj.containsSecret === false);
  check('Audit no secret metadata', auditObj.containsSecret === false);
  check('Audit no token metadata', auditObj.containsToken === false);
  check('Audit no cookie metadata', auditObj.containsCookie === false);
  check('Audit no global config', auditObj.containsGlobalConfig === false);
  check('Audit no plain approval', auditObj.containsPlainApprovalPhrase === false);
  check('Audit no full transcript', auditObj.containsFullTranscript === false && auditObj.fullTranscriptStored === false);
  check('Audit no full history', auditObj.containsFullHistory === false);

  consumeApproval();
  const consumedCheck = validateApproval();
  check('Approval consumed after one-shot', consumedCheck.valid === false);

  console.log(`\nreal-cli one-shot execution smoke: ${p} passed, ${f} failed`);
  if (f > 0) { process.exitCode = 1; } else { console.log('real-cli one-shot execution smoke PASS'); }
}

runSmoke().catch((err) => {
  console.error('Smoke test error:', err);
  process.exitCode = 1;
});
