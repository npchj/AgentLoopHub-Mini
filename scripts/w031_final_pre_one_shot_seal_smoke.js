const { generateFinalSeal } = require('../src/loop/w031FinalPreOneShotSeal');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

// Ensure prior docs exist
try {
  require('../src/loop/realCliApprovalPacket').generateApprovalPacket(wp);
  require('../src/loop/realCliRollbackPlan').generateRollbackPlan(wp);
  require('../src/loop/w030DraftPrompt').generateDraftPrompt(wp);
  require('../src/loop/w030FrozenApprovalSnapshot').generateFrozenSnapshot(wp);
} catch (_) {}

const seal = generateFinalSeal(wp);

check('Seal created', seal !== null);
check('Approval hash present', seal.hashes.approval_packet !== 'missing');
check('Rollback hash present', seal.hashes.rollback_plan !== 'missing');
check('W030 hash present', seal.hashes.w030_draft !== 'missing');
check('Frozen snapshot hash present', seal.hashes.frozen_snapshot !== 'missing');
check('real_cli_enabled=false', seal.current_state.real_cli_integration_enabled === false);
check('actually_armed=false', seal.current_state.actually_armed === false);
check('actually_spawned=false', seal.current_state.actually_spawned === false);
check('manual_arm=DISARMED', seal.current_state.manual_arm_gate === 'DISARMED');
check('requires external approval', seal.current_state.requires_external_chatgpt_approval === true);
check('one provider', seal.constraints.one_provider_only === true);
check('one role', seal.constraints.one_role_only === true);
check('one round', seal.constraints.one_round_only === true);
check('TTL required', seal.constraints.ttl_required === true);
check('custom forbidden', seal.constraints.custom_forbidden === true);
check('infinite loop forbidden', seal.constraints.infinite_loop_forbidden === true);
check('no where.exe', seal.constraints.where_exe_not_used === true);
check('no provider version', seal.constraints.provider_version_not_used === true);
check('no real CLI config read', seal.constraints.real_cli_config_not_read === true);
check('full perm cannot substitute', seal.constraints.full_permission_cannot_substitute_approval === true);
check('actually_arms=false', seal.actually_arms === false);
check('actually_spawns=false', seal.actually_spawns === false);

const jsonP = path.join(wp, 'w031_final_pre_one_shot_seal.json');
const mdP = path.join(wp, 'w031_final_pre_one_shot_seal.md');
check('JSON exists', fs.existsSync(jsonP));
check('MD exists', fs.existsSync(mdP));

const jsonStr = JSON.stringify(seal).toLowerCase();
for (const k of ['apikey', 'secret', 'password']) {
  check(`No ${k}`, !jsonStr.includes(k));
}

console.log(`\nfinal seal smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('final pre-one-shot seal smoke PASS');
