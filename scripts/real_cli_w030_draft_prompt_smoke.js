const { generateDraftPrompt } = require('../src/loop/w030DraftPrompt');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

const draft = generateDraftPrompt(wp);

check('Draft generated', draft !== null);
check('Requires external user approval', draft.requires_external_user_approval === true);
check('One provider only', draft.provider_constraints.one_provider_only === true);
check('One role only', draft.role_constraints.one_role_only === true);
check('One round only', draft.round_constraints.one_round_only === true);
check('TTL required', draft.round_constraints.ttl_required === true);
check('Custom forbidden', draft.provider_constraints.forbidden.includes('custom'));
check('Infinite loop forbidden', draft.forbidden_actions.includes('infinite loop'));
check('No default binary detection', draft.no_default_binary_detection === true);
check('No default global config read', draft.no_default_global_config_read === true);
check('No default spawn without approval', draft.no_default_spawn_without_approval === true);
check('Actually arms=false', draft.actually_arms === false);
check('Actually spawns=false', draft.actually_spawns === false);
check('Draft only', draft.draft_only === true);

const jsonP = path.join(wp, 'w030_draft_prompt.json');
const mdP = path.join(wp, 'w030_draft_prompt.md');
check('JSON exists', fs.existsSync(jsonP));
check('MD exists', fs.existsSync(mdP));

const jsonStr = JSON.stringify(draft).toLowerCase();
for (const k of ['apikey', 'secret', 'password']) {
  check(`No ${k}`, !jsonStr.includes(k));
}
check('No plain phrase', !jsonStr.includes('i-explicitly-approve'));

console.log(`\nW030 draft smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('W030 draft prompt smoke PASS');
