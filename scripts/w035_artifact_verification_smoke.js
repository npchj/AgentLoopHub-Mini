const { verifyW034Artifacts } = require('../src/loop/w035ArtifactVerifier');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const wp = path.join(process.cwd(), 'workspace');
const result = verifyW034Artifacts(wp);

check('Artifact verifier ran', result !== null);
check('All artifacts verified', result.passed === true);

for (const c of result.checks) {
  if (!c.pass) console.error('  MISSING: ' + c.item + ' - ' + c.detail);
}

check('w034 modules exist', result.checks.filter(c => c.item.includes('_module') && c.pass).length >= 3);
check('w034 smoke scripts exist', result.checks.filter(c => c.item.includes('_smoke') && c.pass).length >= 3);
check('w034 doc exists', result.checks.find(c => c.item === 'w034_user_guide_doc').pass);
check('w034 ledger exists', result.checks.find(c => c.item === 'w034_ledger_json').pass);
check('provider status exists', result.checks.find(c => c.item === 'provider_status_json').pass);
check('W033 ledger still intact', result.checks.find(c => c.item === 'w033_ledger_still_exists').pass);
check('W033 audit still intact', result.checks.find(c => c.item === 'w033_audit_still_exists').pass);
check('W034 ledger stage correct', result.checks.find(c => c.item === 'w034_ledger_stage').pass);
check('W034 ledger no real spawn', result.checks.find(c => c.item === 'w034_ledger_no_real_spawn').pass);
check('W034 ledger approval not reused', result.checks.find(c => c.item === 'w034_ledger_approval_not_reused').pass);
check('PS provider is opencode', result.checks.find(c => c.item === 'ps_provider_opencode').pass);
check('PS status user action', result.checks.find(c => c.item === 'ps_status_user_action').pass);
check('PS auto-install false', result.checks.find(c => c.item === 'ps_auto_install_false').pass);
check('PS auto-path false', result.checks.find(c => c.item === 'ps_auto_path_false').pass);
check('PS auto-config false', result.checks.find(c => c.item === 'ps_auto_config_false').pass);
check('PS auto-credential false', result.checks.find(c => c.item === 'ps_auto_credential_false').pass);
check('PS fresh approval required', result.checks.find(c => c.item === 'ps_fresh_approval_required').pass);
check('Package exe exists', result.checks.find(c => c.item === 'package_exe_exists').pass);
check('Make dir exists', result.checks.find(c => c.item === 'make_dir_exists').pass);

console.log('\nW034 artifact verification: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W034 artifact verification smoke PASS');
