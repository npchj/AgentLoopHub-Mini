const { generateApprovalPacket } = require('../src/loop/realCliApprovalPacket');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
const w = path.join(wp, 'logs');
fs.mkdirSync(w, { recursive: true });

const packet = generateApprovalPacket(wp);

check('Packet generated', packet !== null);
check('real_cli_enabled=false', packet.current_state.real_cli_integration_enabled === false);
check('manual_arm=DISARMED', packet.current_state.manual_arm_gate === 'DISARMED');
check('actually_armed=false', packet.current_state.actually_armed === false);
check('actually_spawned=false', packet.current_state.actually_spawned === false);
check('Has provider options', packet.available_providers.length >= 5);
check('Custom blocked', packet.blocked_providers.includes('custom'));
check('Has approval template', packet.exact_approval_phrase_template.length > 0);
check('Phrase redacted', packet.approval_phrase_redacted !== packet.exact_approval_phrase_template);
check('TTL present', packet.recommended_first_trial.ttl_minutes === 10);
check('One round scope', packet.recommended_first_trial.scope === 'one_round');
check('Actually arms=false', packet.actually_arms === false);
check('Actually spawns=false', packet.actually_spawns === false);

// Check JSON/MD files exist
const jsonP = path.join(wp, 'approval_packet.json');
const mdP = path.join(wp, 'approval_packet.md');
check('JSON exists', fs.existsSync(jsonP));
check('MD exists', fs.existsSync(mdP));

// No secrets
const jsonStr = JSON.stringify(packet).toLowerCase();
for (const k of ['apikey', 'token', 'cookie', 'secret', 'password', 'where.exe', '--version']) {
  check(`No ${k}`, !jsonStr.includes(k));
}

console.log(`\napproval packet smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('approval packet smoke PASS');
