const { verifyW036Evidence } = require('../src/loop/w037EvidenceFreeze');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const wp = path.join(process.cwd(), 'workspace');
const result = verifyW036Evidence(wp);

check('Verifier ran', result !== null);
check('W036 evidence frozen', result.passed === true);

// Core facts
check('Ledger exists', result.checks.find(c => c.item === 'w036_ledger_exists').pass);
check('Audit exists', result.checks.find(c => c.item === 'w036_audit_exists').pass);
check('Status exists', result.checks.find(c => c.item === 'w036_status_exists').pass);
check('Provider opencode', result.checks.find(c => c.item === 'provider_opencode').pass);
check('Role builder', result.checks.find(c => c.item === 'role_builder').pass);
check('Scope one-round', result.checks.find(c => c.item === 'scope_one_round').pass);
check('TTL 600', result.checks.find(c => c.item === 'ttl_600').pass);
check('Result blocked not found', result.checks.find(c => c.item === 'result_blocked_not_found').pass);
check('Fresh W036 approval', result.checks.find(c => c.item === 'fresh_w036_approval').pass);
check('W033 not reused', result.checks.find(c => c.item === 'w033_not_reused').pass);
check('Approval hash recorded', result.checks.find(c => c.item === 'approval_hash_recorded').pass);
check('Approval plaintext false', result.checks.find(c => c.item === 'approval_plaintext_false').pass);
check('Approval consumed', result.checks.find(c => c.item === 'approval_consumed_true').pass);
check('Spawn attempt 1', result.checks.find(c => c.item === 'spawn_attempt_1').pass);
check('Spawn retry 0', result.checks.find(c => c.item === 'spawn_retry_0').pass);
check('Actually spawned false', result.checks.find(c => c.item === 'actually_spawned_false').pass);
check('Real CLI after false', result.checks.find(c => c.item === 'real_cli_after_false').pass);
check('Manual arm DISARMED', result.checks.find(c => c.item === 'manual_arm_after_disarmed').pass);
check('Active process false', result.checks.find(c => c.item === 'active_process_false').pass);
check('Where.exe false', result.checks.find(c => c.item === 'where_exe_false').pass);
check('Provider version false', result.checks.find(c => c.item === 'provider_version_false').pass);
check('Binary detection false', result.checks.find(c => c.item === 'binary_detection_false').pass);
check('Config read false', result.checks.find(c => c.item === 'config_read_false').pass);
check('Credential read false', result.checks.find(c => c.item === 'credential_read_false').pass);
check('Full transcript false', result.checks.find(c => c.item === 'full_transcript_false').pass);
check('W033 ledger still consumed', result.checks.find(c => c.item === 'w033_ledger_still_consumed').pass);
check('No api key', result.checks.find(c => c.item === 'no_apikey').pass);
check('No secret value', result.checks.find(c => c.item === 'no_secret_value').pass);

console.log('\nW037 W036 evidence freeze: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W037 W036 evidence freeze PASS');
