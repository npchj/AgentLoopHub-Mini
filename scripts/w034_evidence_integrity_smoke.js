const { verifyW033Evidence } = require('../src/loop/w034EvidenceVerifier');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

const result = verifyW033Evidence(wp);

check('Verifier ran successfully', result !== null);
check('W033 evidence integrity passed', result.passed === true);
check('Ledger exists check passed', result.checks.find(c => c.item === 'w033_ledger_exists').pass);
check('Audit exists check passed', result.checks.find(c => c.item === 'w033_audit_exists').pass);
check('Status exists check passed', result.checks.find(c => c.item === 'w033_status_exists').pass);
check('Provider is opencode', result.checks.find(c => c.item === 'provider_is_opencode').pass);
check('Role is builder', result.checks.find(c => c.item === 'role_is_builder').pass);
check('Scope is one-round', result.checks.find(c => c.item === 'scope_is_one_round').pass);
check('TTL is 600', result.checks.find(c => c.item === 'ttl_is_600').pass);
check('Approval hash present', result.checks.find(c => c.item === 'approval_hash_present').pass);
check('Approval plaintext stored false', result.checks.find(c => c.item === 'approval_plaintext_stored_false').pass);
check('Approval consumed true', result.checks.find(c => c.item === 'approval_consumed_true').pass);
check('Spawn attempt count 1', result.checks.find(c => c.item === 'spawn_attempt_count_1').pass);
check('Spawn retry count 0', result.checks.find(c => c.item === 'spawn_retry_count_0').pass);
check('Actually spawned false', result.checks.find(c => c.item === 'actually_spawned_false').pass);
check('Opencode command not found', result.checks.find(c => c.item === 'opencode_command_not_found').pass);
check('Approval reused false', result.checks.find(c => c.item === 'approval_reused_false').pass);
check('No active process', result.checks.find(c => c.item === 'no_active_process').pass);
check('Manual arm gate DISARMED', result.checks.find(c => c.item === 'manual_arm_gate_after_disarmed').pass);
check('Real CLI enabled false', result.checks.find(c => c.item === 'real_cli_enabled_after_false').pass);
check('Where.exe used false', result.checks.find(c => c.item === 'where_exe_used_false').pass);
check('Provider version used false', result.checks.find(c => c.item === 'provider_version_used_false').pass);
check('Config read false', result.checks.find(c => c.item === 'config_read_false').pass);
check('Credential read false', result.checks.find(c => c.item === 'credential_read_false').pass);
check('Full transcript stored false', result.checks.find(c => c.item === 'full_transcript_stored_false').pass);
check('Plaintext approval stored false', result.checks.find(c => c.item === 'plaintext_approval_stored_false').pass);
check('Infinite loop enabled false', result.checks.find(c => c.item === 'infinite_loop_enabled_false').pass);
check('Custom provider used false', result.checks.find(c => c.item === 'custom_provider_used_false').pass);
check('Binary detection used false', result.checks.find(c => c.item === 'binary_detection_used_false').pass);
check('Global config modified false', result.checks.find(c => c.item === 'global_config_modified_false').pass);

const resultStr = JSON.stringify(result.checks.map(c => c.detail)).toLowerCase();
check('No api key in result details', !resultStr.includes('apikey'));
check('No secret in result details', !resultStr.includes('secret'));
check('No full approval hash in result', !JSON.stringify(result).toLowerCase().includes('d5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95'));

console.log('\nW034 evidence integrity verifier: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W034 evidence integrity verifier PASS');
