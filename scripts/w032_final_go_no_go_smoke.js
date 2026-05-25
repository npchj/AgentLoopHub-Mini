const { generateGoNoGoReport } = require('../src/loop/w032FinalGoNoGoReport');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

try {
  require('../src/loop/w031FinalPreOneShotSeal').generateFinalSeal(wp);
  require('../src/loop/w030FrozenApprovalSnapshot').generateFrozenSnapshot(wp);
  require('../src/loop/realCliApprovalPacket').generateApprovalPacket(wp);
  require('../src/loop/realCliRollbackPlan').generateRollbackPlan(wp);
  require('../src/loop/w030DraftPrompt').generateDraftPrompt(wp);
} catch (_) {}

const report = generateGoNoGoReport(wp);

check('Report created', report !== null);
check('Status READY_FOR_USER_APPROVAL_ONLY', report.status === 'READY_FOR_USER_APPROVAL_ONLY');
check('NOT ready to spawn', report.not_ready_to_spawn === true);
check('All docs present', report.all_documents_present === true);
check('real_cli_enabled=false', report.current_state.real_cli_integration_enabled === false);
check('actually_armed=false', report.current_state.actually_armed === false);
check('actually_spawned=false', report.current_state.actually_spawned === false);
check('manual_arm=DISARMED', report.current_state.manual_arm_gate === 'DISARMED');
check('requires external approval', report.current_state.requires_external_chatgpt_approval === true);
check('seal valid', report.current_state.final_seal_valid === true);
check('one provider', report.constraints.one_provider_only === true);
check('TTL required', report.constraints.ttl_required === true);
check('custom forbidden', report.constraints.custom_forbidden === true);
check('actually_arms=false', report.actually_arms === false);
check('actually_spawns=false', report.actually_spawns === false);
check('next stage requires approval', report.next_stage_requirements.requires_explicit_user_approval_phrase === true);

const jsonP = path.join(wp, 'w032_final_go_no_go_report.json');
const mdP = path.join(wp, 'w032_final_go_no_go_report.md');
check('JSON exists', fs.existsSync(jsonP));
check('MD exists', fs.existsSync(mdP));

const jsonStr = JSON.stringify(report).toLowerCase();
for (const k of ['apikey', 'secret', 'password']) {
  check(`No ${k}`, !jsonStr.includes(k));
}

console.log(`\ngo/no-go smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('final go/no-go report smoke PASS');
