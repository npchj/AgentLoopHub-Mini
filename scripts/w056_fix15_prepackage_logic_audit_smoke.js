const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const main = read('electron/main.js');
const w051 = read('src/loop/w051Checkpoint.js');
const w052 = read('src/loop/w052Autoloop.js');
const stateManager = read('src/state/stateManager.js');
const packetParser = read('src/loop/packetParser.js');
const policyEngine = read('src/policy/policyEngine.js');
const jsonPath = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix15_prepackage_logic_audit.json');
const mdPath = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix15_prepackage_logic_audit.md');
const w057Path = path.join(root, 'workspace', 'runtime_acceptance', 'w057_prepackage_small_project_test_plan.md');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

let audit = {};
try { audit = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch (_) {}

check('logic audit json/md exists', fs.existsSync(jsonPath) && fs.existsSync(mdPath));
check('supervisor dispatch path', audit.checks?.tri_terminal_loop?.supervisor_dispatches_builder === true && main.includes('buildBuilderPrompt'));
check('builder execution path', audit.checks?.tri_terminal_loop?.builder_executes_prompt === true && main.includes('builderOutput'));
check('auditor review path', audit.checks?.tri_terminal_loop?.auditor_reviews_builder === true && main.includes('buildAuditorPrompt'));
check('supervisor decision path', audit.checks?.tri_terminal_loop?.supervisor_reads_results_decides === true && main.includes('nextStateFromAudit'));
check('checkpoint durable', audit.checks?.long_running_support?.checkpoint_durable === true && w051.includes('writeCheckpoint'));
check('memory rolling', audit.checks?.long_running_support?.memory_rolling === true && main.includes('memory_latest.md'));
check('handoff continuity', audit.checks?.long_running_support?.handoff_packet === true && main.includes('handoff_latest.md'));
check('next conversation memory package', audit.checks?.long_running_support?.next_conversation_memory_package === true && packetParser.includes('NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE'));
check('current conversation handoff packet', audit.checks?.long_running_support?.current_conversation_handoff_packet === true && fs.existsSync(path.join(root, 'workspace', 'handoff', 'CURRENT_CONVERSATION_HANDOFF_PACKET.md')));
check('new CLI process/new context rotation documented', audit.checks?.long_running_support?.new_cli_process_context_rotation === true && stateManager.includes('fresh_builder_context_each_round'));
check('retry guard', audit.checks?.long_running_support?.retry_guard === true && w052.includes('retryLimit'));
check('failure guard', audit.checks?.long_running_support?.consecutive_failure_guard === true && w052.includes('maxConsecutiveFailures') && stateManager.includes('max_fail_count'));
check('maxRounds configurable', audit.checks?.long_running_support?.max_rounds_configurable === true && w052.includes('maxRounds'));
check('resume from checkpoint', audit.checks?.long_running_support?.resume_from_checkpoint === true && w051.includes('readCheckpoint'));
check('disk/token budget documented', audit.checks?.long_running_support?.resource_budget_guard_documented === true && /disk|token|budget/i.test(JSON.stringify(audit)));
check('W057 small project plan exists', audit.checks?.prepackage_small_project?.w057_small_project_e2e_plan_exists === true && fs.existsSync(w057Path));
check('safety redlines preserved', audit.checks?.safety_boundaries?.redlines_require_human === true && (w052.includes('paid_action') || policyEngine.includes('paid')));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
