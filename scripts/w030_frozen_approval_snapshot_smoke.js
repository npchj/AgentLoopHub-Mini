const { generateFrozenSnapshot } = require('../src/loop/w030FrozenApprovalSnapshot');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

// Ensure approval packet, rollback, W030 draft exist (generate if needed)
try {
  const { generateApprovalPacket } = require('../src/loop/realCliApprovalPacket');
  generateApprovalPacket(wp);
  const { generateRollbackPlan } = require('../src/loop/realCliRollbackPlan');
  generateRollbackPlan(wp);
  const { generateDraftPrompt } = require('../src/loop/w030DraftPrompt');
  generateDraftPrompt(wp);
} catch (_) {}

const snapshot = generateFrozenSnapshot(wp);

check('Snapshot created', snapshot !== null);
check('Approval hash present', snapshot.approval_packet_hash !== 'missing');
check('Rollback hash present', snapshot.rollback_plan_hash !== 'missing');
check('W030 hash present', snapshot.w030_draft_hash !== 'missing');
check('real_cli_enabled=false', snapshot.current_state.real_cli_integration_enabled === false);
check('manual_arm=DISARMED', snapshot.current_state.manual_arm_gate === 'DISARMED');
check('actually_armed=false', snapshot.current_state.actually_armed === false);
check('actually_spawned=false', snapshot.current_state.actually_spawned === false);
check('requires external approval', snapshot.current_state.requires_external_chatgpt_approval === true);
check('no where.exe', snapshot.current_state.no_where_exe === true);
check('no credential read', snapshot.current_state.no_credential_config_read === true);
check('one provider', snapshot.next_stage_requirements.approval_scope_one_provider === true);
check('one role', snapshot.next_stage_requirements.approval_scope_one_role === true);
check('one round', snapshot.next_stage_requirements.approval_scope_one_round === true);
check('TTL required', snapshot.next_stage_requirements.approval_scope_ttl_required === true);
check('custom forbidden', snapshot.next_stage_requirements.custom_forbidden === true);
check('infinite loop forbidden', snapshot.next_stage_requirements.infinite_loop_forbidden === true);
check('full perm cannot substitute', snapshot.next_stage_requirements.full_permission_cannot_substitute_approval === true);
check('actually_arms=false', snapshot.actually_arms === false);
check('actually_spawns=false', snapshot.actually_spawns === false);

const jsonP = path.join(wp, 'w030_frozen_approval_snapshot.json');
const mdP = path.join(wp, 'w030_frozen_approval_snapshot.md');
check('JSON exists', fs.existsSync(jsonP));
check('MD exists', fs.existsSync(mdP));

const jsonStr = JSON.stringify(snapshot).toLowerCase();
for (const k of ['apikey', 'secret', 'password']) {
  check(`No ${k}`, !jsonStr.includes(k));
}

console.log(`\nfrozen snapshot smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('frozen approval snapshot smoke PASS');
