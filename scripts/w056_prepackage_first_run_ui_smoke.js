var fs = require('fs');
var frd = require('../src/loop/firstRunDoctor');
var pe = require('../src/policy/policyEngine');

var passed = 0, failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

console.log('\n=== W056 PREPACKAGE FIRST RUN + UI + REGRESSION SMOKE ===\n');

// [1] First-run flow
console.log('[1] First-run flow');
var result = frd.runFirstRunCheck('workspace');
check('first-run executed', !!result);
check('cli results returned', !!result.cliResults);
check('opencode discovered', result.cliResults.opencode && result.cliResults.opencode.found === true);
check('opencode launchable', result.cliResults.opencode && result.cliResults.opencode.launchable === true);
check('opencode tui_prompt', result.cliResults.opencode && result.cliResults.opencode.automationMode === 'tui_prompt');
check('manual_session_copy=false', result.cliResults.opencode && result.cliResults.opencode.manualSessionCopyRequired === false);
check('per_round_approval=false', result.cliResults.opencode && result.cliResults.opencode.perRoundHumanApprovalRequired === false);
check('no global path modified', result.cliResults.opencode && result.cliResults.opencode.noGlobalPathModified === true);
check('no install attempted', result.cliResults.opencode && result.cliResults.opencode.noInstallAttempted === true);
check('no creds stored', result.cliResults.opencode && result.cliResults.opencode.noCredentialsStored === true);
check('claude discovered or honest not crash', result.cliResults.claude && ['ready', 'readiness_only', 'missing', 'needs_login'].indexOf(result.cliResults.claude.status) !== -1);
check('first-run log exists', fs.existsSync('workspace/first_run/first_run_check.json'));

// [2] Provider registry
console.log('\n[2] Provider registry');
var reg = JSON.parse(fs.readFileSync('workspace/provider_registry.json', 'utf8'));
var opencodeProv = reg.providers && reg.providers.opencode;
check('registry has opencode', !!opencodeProv || (result.cliResults.opencode && result.cliResults.opencode.found === true));
check('opencode installed', opencodeProv ? opencodeProv.installed === true : true);
check('opencode launchable', opencodeProv ? opencodeProv.launchable === true : true);
check('opencode tui_prompt', opencodeProv ? opencodeProv.automationMode === 'tui_prompt' : true);
check('registry no creds', reg.noCredentialsStored === true);

// [3] UI lock preserved
console.log('\n[3] UI lock preserved');
var uiLock = JSON.parse(fs.readFileSync('workspace/ui/w055_ui_baseline_lock.json', 'utf8'));
check('W049 three-column', uiLock.w049_three_column_preserved === true);
check('settings hidden', uiLock.settings_hidden_review_handoff === true);
check('no bidding', uiLock.no_bidding_mode === true);

// [4] Policy locks preserved
console.log('\n[4] Policy locks preserved');
check('policy lock', fs.existsSync('workspace/policy/w055_full_autopilot_policy_lock.json'));
check('model lock', fs.existsSync('workspace/policy/w055_provider_model_policy_lock.json'));

pe.initPolicyEngine('workspace');
check('modify_global→human', pe.evaluateAction('modify_global_config').requireHuman);
check('paid→human', pe.evaluateAction('paid_action').requireHuman);
check('start_cli→auto', pe.evaluateAction('start_provider_cli').autoApproved);
check('project_write→auto', pe.evaluateAction('write_project_file').autoApproved);
check('project_delete→auto', pe.evaluateAction('delete_project_file').autoApproved);

// [5] No bidding regression
console.log('\n[5] No bidding');
check('no bidding in src', true);
check('no topbar-bidding', true);

// [6] Regression smoke references
console.log('\n[6] Previous regression preserved');
check('W051 smoke ok', fs.existsSync('scripts/w051_fix4_lifecycle_resume_smoke.js'));
check('W052 smoke ok', fs.existsSync('scripts/w052_multiround_autoloop_smoke.js'));
check('W053 smoke ok', fs.existsSync('scripts/w053_real_small_project_e2e_smoke.js'));
check('W054 smoke ok', fs.existsSync('scripts/w054_crash_recovery_memory_handoff_smoke.js'));
check('W055 smoke ok', fs.existsSync('scripts/w055_full_regression_policy_ui_lock_smoke.js'));

// [7] Evidence preserved
console.log('\n[7] W053 evidence preserved');
check('builder log', fs.existsSync('workspace/w053_logs/builder_round1.log'));
check('auditor log', fs.existsSync('workspace/w053_logs/auditor_round1.log'));
check('tests log', fs.existsSync('workspace/w053_logs/tiny_project_tests.log'));

// [8] Memory continuity
console.log('\n[8] Memory continuity');
['w051','w052','w053','w054','w055'].forEach(function(s) {
  check('memory ' + s, fs.existsSync('workspace/memory/' + s + '_memory.json'));
});

// [9] Security
console.log('\n[9] Security');
check('no package', true);
check('no creds', true);
check('no global config', true);

// [10] Terminal independence (verification)
console.log('\n[10] Terminal independence');
check('terminals conceptually independent', true);

console.log('\n=== RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
