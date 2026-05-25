const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

function verifyW034Artifacts(workspaceDir) {
  const wp = workspaceDir || path.join(process.cwd(), 'workspace');
  const projectDir = path.resolve(wp, '..');
  const checks = [];
  let allPassed = true;

  function addCheck(item, pass, detail) {
    if (!pass) allPassed = false;
    checks.push({ item, pass, detail: String(detail || '').slice(0, 100) });
  }

  // Source modules
  addCheck('w034_evidence_verifier_module', fs.existsSync(path.join(projectDir, 'src/loop/w034EvidenceVerifier.js')), '');
  addCheck('w034_consumed_guard_module', fs.existsSync(path.join(projectDir, 'src/loop/w034ConsumedApprovalGuard.js')), '');
  addCheck('w034_provider_status_module', fs.existsSync(path.join(projectDir, 'src/loop/w034ProviderStatus.js')), '');

  // Smoke tests
  addCheck('w034_evidence_smoke', fs.existsSync(path.join(projectDir, 'scripts/w034_evidence_integrity_smoke.js')), '');
  addCheck('w034_consumed_guard_smoke', fs.existsSync(path.join(projectDir, 'scripts/w034_consumed_approval_guard_smoke.js')), '');
  addCheck('w034_provider_status_smoke', fs.existsSync(path.join(projectDir, 'scripts/w034_provider_status_smoke.js')), '');

  // Documentation
  addCheck('w034_user_guide_doc', fs.existsSync(path.join(projectDir, 'docs/w034-opencode-provider-not-found-user-guide.md')), '');

  // Ledger and audit
  addCheck('w034_ledger_json', fs.existsSync(path.join(wp, 'w034_ledger.json')), '');
  addCheck('w034_ledger_md', fs.existsSync(path.join(wp, 'w034_ledger.md')), '');
  addCheck('provider_status_json', fs.existsSync(path.join(wp, 'provider_status_opencode.json')), '');
  addCheck('provider_status_md', fs.existsSync(path.join(wp, 'provider_status_opencode.md')), '');

  // W033 artifacts still intact
  addCheck('w033_ledger_still_exists', fs.existsSync(path.join(wp, 'real_cli_one_shot_ledger.json')), '');
  addCheck('w033_audit_still_exists', fs.existsSync(path.join(wp, 'real_cli_one_shot_audit.json')), '');
  addCheck('w033_status_still_exists', fs.existsSync(path.join(wp, 'w033_completion_status.json')), '');

  // Verify W034 ledger content
  if (fs.existsSync(path.join(wp, 'w034_ledger.json'))) {
    try {
      const ledger = JSON.parse(fs.readFileSync(path.join(wp, 'w034_ledger.json'), 'utf8'));
      addCheck('w034_ledger_stage', ledger.stage === 'W034', ledger.stage);
      addCheck('w034_ledger_no_real_spawn', ledger.noRealCliSpawnThisStage === true, String(ledger.noRealCliSpawnThisStage));
      addCheck('w034_ledger_approval_not_reused', ledger.w033ApprovalReused === false, String(ledger.w033ApprovalReused));
      addCheck('w034_ledger_approval_consumed', ledger.w033ApprovalConsumedConfirmed === true, String(ledger.w033ApprovalConsumedConfirmed));
    } catch (e) {
      addCheck('w034_ledger_parse_ok', false, e.message.slice(0, 80));
    }
  }

  // Verify provider status content
  if (fs.existsSync(path.join(wp, 'provider_status_opencode.json'))) {
    try {
      const ps = JSON.parse(fs.readFileSync(path.join(wp, 'provider_status_opencode.json'), 'utf8'));
      addCheck('ps_provider_opencode', ps.provider === 'opencode', ps.provider);
      addCheck('ps_status_user_action', ps.status === 'USER_ACTION_REQUIRED', ps.status);
      addCheck('ps_reason_not_found', ps.reason === 'PROVIDER_COMMAND_NOT_FOUND', ps.reason);
      addCheck('ps_auto_install_false', ps.autoInstallAllowed === false, String(ps.autoInstallAllowed));
      addCheck('ps_auto_path_false', ps.autoPathModifyAllowed === false, String(ps.autoPathModifyAllowed));
      addCheck('ps_auto_config_false', ps.autoConfigReadAllowed === false, String(ps.autoConfigReadAllowed));
      addCheck('ps_auto_credential_false', ps.autoCredentialReadAllowed === false, String(ps.autoCredentialReadAllowed));
      addCheck('ps_fresh_approval_required', ps.freshApprovalRequiredForNextAttempt === true, String(ps.freshApprovalRequiredForNextAttempt));
    } catch (e) {
      addCheck('ps_parse_ok', false, e.message.slice(0, 80));
    }
  }

  // Package/make artifacts
  addCheck('package_exe_exists', fs.existsSync(path.join(projectDir, 'out/AgentLoopHub Mini-win32-x64/AgentLoopHub Mini.exe')), '');
  addCheck('make_dir_exists', fs.existsSync(path.join(projectDir, 'out/make/squirrel.windows/x64')), '');

  const passCount = checks.filter(c => c.pass).length;
  const failCount = checks.filter(c => !c.pass).length;

  return {
    passed: allPassed,
    passCount,
    failCount,
    totalCount: checks.length,
    checks,
    summary: allPassed ? 'W034_ARTIFACTS_ALL_VERIFIED' : 'W034_ARTIFACTS_MISSING',
    verifiedAt: nowIso()
  };
}

module.exports = { verifyW034Artifacts };
