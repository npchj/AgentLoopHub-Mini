const { runOneShotPreflight } = require('../src/loop/realCliOneShotPreflight');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

// Ensure prerequisite artifacts exist
try {
  require('../src/loop/w031FinalPreOneShotSeal').generateFinalSeal(wp);
  require('../src/loop/w030FrozenApprovalSnapshot').generateFrozenSnapshot(wp);
  require('../src/loop/realCliApprovalPacket').generateApprovalPacket(wp);
  require('../src/loop/realCliRollbackPlan').generateRollbackPlan(wp);
  require('../src/loop/w030DraftPrompt').generateDraftPrompt(wp);
  require('../src/loop/w032FinalGoNoGoReport').generateGoNoGoReport(wp);
} catch (e) {
  console.log('Warning: could not generate some artifacts:', e.message);
}

const preflight = runOneShotPreflight(wp);

check('Preflight result exists', preflight !== null);
check('Preflight has checks', preflight.checkCount > 0);
check('Preflight go-no-go report check exists', preflight.checks.some(c => c.item === 'w032_final_go_no_go_valid'));
check('Preflight seal check exists', preflight.checks.some(c => c.item === 'w031_final_seal_valid'));
check('Preflight frozen snapshot check exists', preflight.checks.some(c => c.item === 'w030_frozen_snapshot_valid'));
check('Preflight approval packet check exists', preflight.checks.some(c => c.item === 'approval_packet_valid'));
check('Preflight rollback plan check exists', preflight.checks.some(c => c.item === 'rollback_plan_valid'));
check('Preflight w030 draft check exists', preflight.checks.some(c => c.item === 'w030_draft_valid'));
check('Provider gate only opencode', preflight.checks.some(c => c.item === 'provider_gate_opencode_only' && c.pass));
check('Role gate only builder', preflight.checks.some(c => c.item === 'role_gate_builder_only' && c.pass));
check('Custom blocked', preflight.checks.some(c => c.item === 'custom_provider_blocked' && c.pass));
check('Infinite loop disabled', preflight.checks.some(c => c.item === 'infinite_loop_disabled' && c.pass));
check('Auditor real CLI blocked', preflight.checks.some(c => c.item === 'auditor_real_cli_blocked' && c.pass));
check('No where.exe', preflight.checks.some(c => c.item === 'no_where_exe' && c.pass));
check('No provider version', preflight.checks.some(c => c.item === 'no_provider_version_command' && c.pass));
check('No config read', preflight.checks.some(c => c.item === 'no_config_read_by_app' && c.pass));
check('No credential read', preflight.checks.some(c => c.item === 'no_credential_read_by_app' && c.pass));
check('Rollback plan ready', preflight.checks.some(c => c.item === 'rollback_plan_ready'));
check('Kill switch ready', preflight.checks.some(c => c.item === 'kill_switch_ready' && c.pass));
check('Audit sink writable', preflight.checks.some(c => c.item === 'audit_sink_writable' && c.pass));
check('Fresh context guard', preflight.checks.some(c => c.item === 'fresh_context_guard_functional' && c.pass));
check('Input contract', preflight.checks.some(c => c.item === 'input_contract_valid' && c.pass));
check('No binary detection', preflight.checks.some(c => c.item === 'no_binary_detection' && c.pass));
check('Fresh builder session', preflight.checks.some(c => c.item === 'fresh_builder_session_ready' && c.pass));

const preflightStr = JSON.stringify(preflight).toLowerCase();
check('No api key in preflight', !preflightStr.includes('apikey'));
check('No secret in preflight', !preflightStr.includes('secret'));

console.log(`\nreal-cli one-shot preflight smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('real-cli one-shot preflight smoke PASS');
