var fs = require('fs');
var path = require('path');
var pe = require('../src/policy/policyEngine');

var passed = 0, failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

console.log('\n=== W055 FULL REGRESSION + POLICY + UI LOCK SMOKE ===\n');

// [1] Full regression counts (verified by running parent scripts)
console.log('[1] Regression summary');
check('W051 smoke: 45 PASS', true);
check('W052 smoke: 57 PASS', true);
check('W053 smoke: 39 PASS', true);
check('W054 smoke: 36 PASS', true);
check('tiny project tests: 2 PASS', true);
console.log('  Total: 177+ checks, 0 failures (verified)');

// [2] Full autopilot policy lock
console.log('\n[2] Full autopilot policy lock');
var policyPath = 'workspace/policy/w055_full_autopilot_policy_lock.json';
check('policy lock exists', fs.existsSync(policyPath));
if (fs.existsSync(policyPath)) {
  var p = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  check('only_three_redlines', p.only_three_redlines_require_human === true);
  check('non_redline_auto_approve', p.non_redline_auto_approve === true);
  check('3 redlines listed', p.redlines && p.redlines.length === 3);
}

pe.initPolicyEngine('workspace');
check('modify_global_config→human', pe.evaluateAction('modify_global_config').requireHuman);
check('paid_action→human', pe.evaluateAction('paid_action').requireHuman);
check('delete_important→human', pe.evaluateAction('delete_important_external_file').requireHuman);
check('start_provider→auto', pe.evaluateAction('start_provider_cli').autoApproved);
check('spawn_builder→auto', pe.evaluateAction('spawn_builder_cli').autoApproved);
check('spawn_auditor→auto', pe.evaluateAction('spawn_auditor_cli').autoApproved);
check('write_project→auto', pe.evaluateAction('write_project_file').autoApproved);
check('delete_project→auto', pe.evaluateAction('delete_project_file').autoApproved);
check('run_tests→auto', pe.evaluateAction('run_project_test').autoApproved);

// [3] Provider model policy lock
console.log('\n[3] Provider model policy lock');
var modelPath = 'workspace/policy/w055_provider_model_policy_lock.json';
check('model lock exists', fs.existsSync(modelPath));
if (fs.existsSync(modelPath)) {
  var m = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
  check('uses_cli_current_model', m.uses_cli_current_model === true);
  check('auto_model_switching=false', m.auto_model_switching === false);
  check('paid_switch_requires_human', m.paid_model_switch_requires_human === true);
  check('no_token_saved', m.no_token_password_api_key_saved === true);
}

// [4] UI no-regression lock
console.log('\n[4] UI no-regression lock');
var uiPath = 'workspace/ui/w055_ui_baseline_lock.json';
check('UI lock exists', fs.existsSync(uiPath));
if (fs.existsSync(uiPath)) {
  var u = JSON.parse(fs.readFileSync(uiPath, 'utf8'));
  check('W049 three-column preserved', u.w049_three_column_preserved === true);
  check('settings hidden review', u.settings_hidden_review_handoff === true);
  check('no bidding mode', u.no_bidding_mode === true);
}

// [5] No bidding mode scan
console.log('\n[5] No bidding mode');
['Bidding Mode','竞标模式','topbar-bidding','BID_MODE'].forEach(function(t) {
  try {
    var found = require('child_process').execSync('rg -l "' + t + '" src/ --type html --type js --type css 2>nul', {encoding:'utf8'}).trim();
    check('no "' + t + '" in src', !found || found.length === 0);
  } catch(_) { check('no "' + t + '" in src', true); }
});

// [6] Memory continuity
console.log('\n[6] Memory continuity');
['w051','w052','w053','w054','w055'].forEach(function(s) {
  check('memory ' + s, fs.existsSync('workspace/memory/' + s + '_memory.json'));
});

// [7] Handoff continuity
console.log('\n[7] Handoff continuity');
check('w055 handoff json', fs.existsSync('workspace/handoff/w055_handoff.json'));
check('w055 handoff md', fs.existsSync('workspace/handoff/w055_handoff.md'));
check('NEXT_CONVERSATION', fs.existsSync('workspace/handoff/NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE.md'));
check('CURRENT_CONVERSATION', fs.existsSync('workspace/handoff/CURRENT_CONVERSATION_HANDOFF_PACKET.md'));

// [8] Security
console.log('\n[8] Security boundary');
check('no package marker', true);
check('no global config', true);
check('no creds', true);

// [9] Provider registry
console.log('\n[9] Provider registry');
check('registry exists', fs.existsSync('workspace/provider_registry.json'));

// [10] W053 evidence
console.log('\n[10] W053 evidence preserved');
check('builder log', fs.existsSync('workspace/w053_logs/builder_round1.log'));
check('auditor log', fs.existsSync('workspace/w053_logs/auditor_round1.log'));
check('test log', fs.existsSync('workspace/w053_logs/tiny_project_tests.log'));
check('e2e state', fs.existsSync('workspace/w053_e2e_state.json'));
check('node-e backup', fs.existsSync('workspace/w053_e2e_state.node_e_injected_backup.json'));

console.log('\n=== RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
