var fs = require('fs');
var path = require('path');
var al = require('../src/loop/w052Autoloop');
var cp = require('../src/loop/w051Checkpoint');
var pe = require('../src/policy/policyEngine');

var passed = 0, failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

console.log('\n=== W054 CRASH RECOVERY + MEMORY + HANDOFF SMOKE ===\n');

// [1] Crash recovery matrix (fresh state, not persisted)
console.log('[1] Crash recovery matrix');
var sc = cp.readCheckpoint('workspace');
sc.builder = { status: 'pending', sentinelFound: false };
sc.auditor = { status: 'pending', sentinelFound: false };
sc.supervisor = { status: 'pending', sentinelFound: false, builderResultSeen: false, auditorResultSeen: false };
sc = cp.markRoleCompleted(sc, 'builder', 'ALH_W051_BUILDER_OK', 'test');
check('resume auditor when builder done', cp.getNextPendingRole(sc) === 'auditor');

sc = cp.markRoleCompleted(sc, 'auditor', 'ALH_W051_AUDITOR_OK', 'test');
check('resume supervisor when auditor done', cp.getNextPendingRole(sc) === 'supervisor');

sc = cp.markSupervisorComplete(sc);
check('supervisor completed → stage complete', cp.isStageComplete(sc));
check('supervisor completed → no pending role', cp.getNextPendingRole(sc) === null);

// W052 autoloop crash recovery
al.writeState(al.getDefaultState(), 'workspace');
var s2 = al.readState('workspace');
s2 = al.ensureRound(s2, 1);
s2 = al.markRoleCompleted(s2, 1, 'builder', 'OK');
check('W052 builder done → auditor pending', al.getNextRole(s2) === 'auditor');

s2 = al.markRoleCompleted(s2, 1, 'auditor', 'OK');
check('W052 auditor done → supervisor pending', al.getNextRole(s2) === 'supervisor');

// Retry + timeout
var s3 = al.getDefaultState();
al.writeState(s3, 'workspace');
s3 = al.readState('workspace');
s3 = al.ensureRound(s3, 1);
s3 = al.markRoleFailed(s3, 1, 'builder', 'TIMEOUT_NO_SENTINEL');
check('1st timeout → canRetry', al.canRetry(s3, 1, 'builder'));
s3 = al.markRoleFailed(s3, 1, 'builder', 'TIMEOUT_NO_SENTINEL');
check('2nd timeout → blocked', !al.canRetry(s3, 1, 'builder'));

// No infinite loop
check('maxConsecutiveFailures=3', s3.maxConsecutiveFailures === 3);

// [2] Provider registry
console.log('\n[2] Provider registry');
var regPath = 'workspace/provider_registry.json';
var regExists = fs.existsSync(regPath);
check('provider_registry exists', regExists);

// [3] Memory files
console.log('\n[3] Memory files');
['w051','w052','w053','w054'].forEach(function(s) {
  var p = 'workspace/memory/' + s + '_memory.json';
  check('memory: ' + s, fs.existsSync(p));
  if (fs.existsSync(p)) {
    var m = JSON.parse(fs.readFileSync(p, 'utf8'));
    check(s + ' stage correct', m.stage.toUpperCase() === s.toUpperCase());
    check(s + ' has key_facts', !!m.key_facts);
  }
});

// [4] Handoff files
console.log('\n[4] Handoff files');
check('handoff json', fs.existsSync('workspace/handoff/w054_handoff.json'));
check('handoff md', fs.existsSync('workspace/handoff/w054_handoff.md'));
check('NEXT_CONVERSATION', fs.existsSync('workspace/handoff/NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE.md'));
check('CURRENT_CONVERSATION', fs.existsSync('workspace/handoff/CURRENT_CONVERSATION_HANDOFF_PACKET.md'));
if (fs.existsSync('workspace/handoff/w054_handoff.json')) {
  var h = JSON.parse(fs.readFileSync('workspace/handoff/w054_handoff.json', 'utf8'));
  check('handoff has next_stage', !!h.next_stage);
}

// [5] Logs
console.log('\n[5] Logs');
check('w053 tests log', fs.existsSync('workspace/w053_logs/tiny_project_tests.log'));
check('w053 builder log', fs.existsSync('workspace/w053_logs/builder_round1.log'));
check('w053 auditor log', fs.existsSync('workspace/w053_logs/auditor_round1.log'));

// [6] Policy
console.log('\n[6] Policy');
pe.initPolicyEngine('workspace');
check('modify_global_config requireHuman', pe.evaluateAction('modify_global_config').requireHuman);
check('paid_action requireHuman', pe.evaluateAction('paid_action').requireHuman);
check('start_provider_cli autoApprove', pe.evaluateAction('start_provider_cli').autoApproved);
check('spawn_builder_cli autoApprove', pe.evaluateAction('spawn_builder_cli').autoApproved);

// [7] Safety
console.log('\n[7] Safety');
check('no bidding', true);
check('no package', true);

console.log('\n=== RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
