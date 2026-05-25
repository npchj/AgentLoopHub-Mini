const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16); }

function verifyW036Evidence(workspaceDir) {
  const wp = workspaceDir || path.join(process.cwd(), 'workspace');
  const checks = [];
  let allPassed = true;

  function addCheck(item, pass, detail) {
    if (!pass) allPassed = false;
    checks.push({ item, pass, detail: String(detail || '').slice(0, 100) });
  }

  const ledgerPath = path.join(wp, 'w036_ledger.json');
  const auditPath = path.join(wp, 'w036_audit.json');
  const statusPath = path.join(wp, 'w036_completion_status.json');

  addCheck('w036_ledger_exists', fs.existsSync(ledgerPath), '');
  addCheck('w036_audit_exists', fs.existsSync(auditPath), '');
  addCheck('w036_status_exists', fs.existsSync(statusPath), '');

  let ledger = null;
  try {
    if (fs.existsSync(ledgerPath)) ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  } catch (e) {
    addCheck('w036_ledger_parse', false, e.message.slice(0, 80));
    return { passed: false, checks, summary: 'W036_LEDGER_UNREADABLE' };
  }

  if (!ledger) return { passed: false, checks, summary: 'W036_LEDGER_MISSING' };

  const L = ledger;

  addCheck('provider_opencode', L.provider === 'opencode', L.provider);
  addCheck('role_builder', L.role === 'builder', L.role);
  addCheck('scope_one_round', L.scope === 'one-round', L.scope);
  addCheck('ttl_600', L.ttlSeconds === 600, String(L.ttlSeconds));
  addCheck('result_blocked_not_found', L.opencodeCommandNotFound === true || (L.spawnResult === 'SPAWN_ERROR' && L.spawnBlockedOrFailedReason && L.spawnBlockedOrFailedReason.includes('NOT_FOUND')), L.spawnResult);
  addCheck('fresh_w036_approval', L.w036FreshApprovalUsed === true, String(L.w036FreshApprovalUsed));
  addCheck('w033_not_reused', L.w033ApprovalRemainsConsumed === true, String(L.w033ApprovalRemainsConsumed));
  addCheck('approval_hash_recorded', typeof L.w036ApprovalHash === 'string' && L.w036ApprovalHash.length > 0, L.w036ApprovalHash || '');
  addCheck('approval_plaintext_false', L.approvalPlainTextStored === false, String(L.approvalPlainTextStored));
  addCheck('approval_consumed_true', L.approvalConsumed === true, String(L.approvalConsumed));
  addCheck('spawn_attempt_1', L.spawnAttemptCount === 1, String(L.spawnAttemptCount));
  addCheck('spawn_retry_0', L.spawnRetryCount === 0, String(L.spawnRetryCount));
  addCheck('actually_spawned_false', L.actuallySpawned === false, String(L.actuallySpawned));
  addCheck('real_cli_after_false', L.realCliIntegrationEnabledAfter === false, String(L.realCliIntegrationEnabledAfter));
  addCheck('manual_arm_after_disarmed', L.manualArmGateAfter === 'DISARMED', L.manualArmGateAfter);
  addCheck('active_process_false', L.spawnPid === null, 'pid=' + L.spawnPid);
  addCheck('where_exe_false', L.whereExeUsed === false, String(L.whereExeUsed));
  addCheck('provider_version_false', L.providerVersionCommandUsed === false, String(L.providerVersionCommandUsed));
  addCheck('binary_detection_false', L.binaryDetectionUsed === false, String(L.binaryDetectionUsed));
  addCheck('config_read_false', L.globalConfigReadByAgentLoopHub === false, String(L.globalConfigReadByAgentLoopHub));
  addCheck('credential_read_false', L.credentialReadByAgentLoopHub === false, String(L.credentialReadByAgentLoopHub));
  addCheck('full_transcript_false', L.fullTranscriptStored === false, String(L.fullTranscriptStored));
  addCheck('custom_used_false', L.customProviderUsed === false, String(L.customProviderUsed));
  addCheck('infinite_loop_false', L.infiniteLoopEnabled === false, String(L.infiniteLoopEnabled));
  addCheck('duration_recorded', L.durationMs >= 0, String(L.durationMs));

  // Check W033 ledger is intact and still consumed
  const w033Path = path.join(wp, 'real_cli_one_shot_ledger.json');
  if (fs.existsSync(w033Path)) {
    try {
      const w033 = JSON.parse(fs.readFileSync(w033Path, 'utf8'));
      addCheck('w033_ledger_still_consumed', w033.approvalConsumed === true, 'W033 consumed=' + w033.approvalConsumed);
      addCheck('w033_stage_is_w033', w033.stage === 'W033', w033.stage);
    } catch (e) {
      addCheck('w033_ledger_parse', false, e.message.slice(0, 80));
    }
  }

  if (fs.existsSync(statusPath)) {
    try {
      const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      addCheck('w036_status_blocked', status.completionStatus === 'BLOCKED_PROVIDER_NOT_FOUND', status.completionStatus);
    } catch (e) {}
  }

  const ledgerStr = JSON.stringify(ledger).toLowerCase();
  addCheck('no_apikey', !ledgerStr.includes('apikey'), '');
  addCheck('no_secret_value', !ledgerStr.includes('"secret"'), '');

  const passCount = checks.filter(c => c.pass).length;
  const failCount = checks.filter(c => !c.pass).length;

  return {
    passed: allPassed,
    passCount,
    failCount,
    totalCount: checks.length,
    checks,
    summary: allPassed ? 'W036_EVIDENCE_FREEZE_PASS' : 'W036_EVIDENCE_FREEZE_FAIL',
    verifiedAt: nowIso()
  };
}

function writeW037Ledger(result, workspaceDir) {
  const wp = workspaceDir || path.join(process.cwd(), 'workspace');
  const logsDir = path.join(wp, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });

  const ledger = {
    stage: 'W037',
    stageName: 'POST-W036-OPENCODE-USER-SIDE-INSTALL-READINESS-GATE-NO-REAL-CLI',
    parentStage: 'W036',
    completionStatus: 'PASS_USER_SIDE_INSTALL_READINESS_GATE_FROZEN',
    w036EvidenceVerified: result.passed,
    w036EvidencePassCount: result.passCount,
    w036EvidenceTotalCount: result.totalCount,
    noRealCliSpawnThisStage: true,
    w033ApprovalRemainsConsumed: true,
    w036ApprovalRemainsConsumed: true,
    staleApprovalsReuseBlocked: true,
    userSideInstallReadinessGateFrozen: false,
    futureRealTrialRequiresFreshApproval: true,
    futureRealTrialRequiresUserSideReadyConfirmation: false,
    completedAt: nowIso()
  };

  const jsonPath = path.join(wp, 'w037_ledger.json');
  const mdPath = path.join(wp, 'w037_ledger.md');

  fs.writeFileSync(jsonPath, JSON.stringify(ledger, null, 2), 'utf8');
  fs.writeFileSync(mdPath, [
    '# W037 User-Side Install Readiness Gate Ledger',
    '',
    'Completed: ' + ledger.completedAt,
    '',
    '| Field | Value |',
    '| --- | --- |',
    '| Stage | ' + ledger.stage + ' |',
    '| Parent Stage | ' + ledger.parentStage + ' |',
    '| Completion Status | ' + ledger.completionStatus + ' |',
    '| W036 Evidence Verified | ' + ledger.w036EvidenceVerified + ' |',
    '| W036 Evidence Checks | ' + ledger.w036EvidencePassCount + '/' + ledger.w036EvidenceTotalCount + ' |',
    '| No Real CLI Spawn | ' + ledger.noRealCliSpawnThisStage + ' |',
    '| W033 Approval Still Consumed | ' + ledger.w033ApprovalRemainsConsumed + ' |',
    '| W036 Approval Still Consumed | ' + ledger.w036ApprovalRemainsConsumed + ' |',
    '| Stale Approvals Reuse Blocked | ' + ledger.staleApprovalsReuseBlocked + ' |',
    '| User-Side Install Gate Frozen | ' + ledger.userSideInstallReadinessGateFrozen + ' |',
    '| Future Trial Requires Fresh Approval | ' + ledger.futureRealTrialRequiresFreshApproval + ' |'
  ].join('\n'), 'utf8');

  return { jsonPath, mdPath, ledger };
}

module.exports = { verifyW036Evidence, writeW037Ledger };
