const { generateRollbackPlan } = require('../src/loop/realCliRollbackPlan');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

const plan = generateRollbackPlan(wp);

check('Plan generated', plan !== null);
check('Includes revoke', plan.rollback_actions.some(a => a.action === 'revoke_approval'));
check('Includes expire', plan.rollback_actions.some(a => a.action === 'expire_approval'));
check('Includes consume', plan.rollback_actions.some(a => a.action === 'consume_approval'));
check('Includes DISARMED reset', plan.rollback_actions.some(a => a.action === 'reset_manual_arm_gate'));
check('Includes real CLI disabled reset', plan.rollback_actions.some(a => a.action === 'set_real_cli_integration_enabled_false'));
check('Includes future process kill plan', plan.rollback_actions.some(a => a.action === 'kill_active_cli_process'));
check('Includes audit preservation', plan.rollback_actions.some(a => a.action === 'preserve_logs_for_review'));
check('Kills real process this stage=false', plan.kills_real_process_this_stage === false);
check('Spawns real CLI this stage=false', plan.spawns_real_cli_this_stage === false);

const jsonP = path.join(wp, 'rollback_plan.json');
const mdP = path.join(wp, 'rollback_plan.md');
check('JSON exists', fs.existsSync(jsonP));
check('MD exists', fs.existsSync(mdP));

const jsonStr = JSON.stringify(plan).toLowerCase();
for (const k of ['apikey', 'token', 'cookie', 'secret', 'password', 'where.exe', '--version']) {
  check(`No ${k}`, !jsonStr.includes(k));
}

console.log(`\nrollback smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('rollback kill-switch smoke PASS');
