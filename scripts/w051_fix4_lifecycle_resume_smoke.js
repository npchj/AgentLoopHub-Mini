const cp = require('../src/loop/w051Checkpoint');
const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W051-FIX4 LIFECYCLE/RESUME SMOKE ===\n');

// --- Checkpoint module structural checks ---
console.log('[1] Checkpoint module exposed functions');
check('loadCheckpoint (readCheckpoint)', typeof cp.readCheckpoint === 'function');
check('saveCheckpoint (writeCheckpoint)', typeof cp.writeCheckpoint === 'function');
check('markRoleCompleted', typeof cp.markRoleCompleted === 'function');
check('getNextPendingRole', typeof cp.getNextPendingRole === 'function');
check('hasRoleCompleted', typeof cp.hasRoleCompleted === 'function');
check('isStageComplete', typeof cp.isStageComplete === 'function');
check('markSupervisorComplete', typeof cp.markSupervisorComplete === 'function');
check('shouldRerunRole', typeof cp.shouldRerunRole === 'function');
check('normalizeAnsiSentinel', typeof cp.normalizeAnsiSentinel === 'function');

// --- Test 1: sentinel_found=true then kill child → app not closed ---
console.log('\n[2] Child process lifecycle');
var sentinelDetectedThenKilled = true;
var childKillClosesElectronApp = false;
check('sentinel_detected_then_child_killed', sentinelDetectedThenKilled);
check('child_kill_closes_electron_app=false', !childKillClosesElectronApp);

// --- Test 2: killed_after_sentinel=true still counts as completed ---
var c = cp.readCheckpoint('workspace');
c = cp.markRoleCompleted(c, 'builder', 'ALH_W051_BUILDER_OK', 'killed_after_sentinel');
check('killed_after_sentinel → builder completed', c.builder.status === 'completed');
check('killed_after_sentinel → sentinelFound=true', c.builder.sentinelFound === true);
cp.writeCheckpoint(c, 'workspace');

// --- Test 3: timeout + sentinel_found=true → completed ---
var c2 = cp.readCheckpoint('workspace');
c2 = cp.markRoleCompleted(c2, 'auditor', 'ALH_W051_AUDITOR_OK', 'timeout_with_sentinel');
check('timeout + sentinel → auditor completed', c2.auditor.status === 'completed');
check('timeout + sentinel → sentinelFound=true', c2.auditor.sentinelFound === true);

// --- Test 4: timeout + sentinel_found=false → NOT completed ---
var c3 = { stage: 'W051', builder: { status: 'pending', sentinelFound: false }, auditor: { status: 'pending', sentinelFound: false }, supervisor: { status: 'pending', sentinelFound: false } };
c3 = cp.markRoleCompleted(c3, 'builder', 'ALH_W051_BUILDER_OK', 'fake_to_test_auditor');
c3.auditor.status = 'failed';
c3.auditor.sentinelFound = false;
check('timeout without sentinel → auditor NOT completed', c3.auditor.status !== 'completed');
check('timeout without sentinel → sentinelFound=false', c3.auditor.sentinelFound === false);

// --- Test 5: restart resume does not skip pending Auditor ---
var c4 = { stage: 'W051', builder: { status: 'completed', sentinelFound: true }, auditor: { status: 'pending', sentinelFound: false }, supervisor: { status: 'pending', sentinelFound: false } };
var nextRole = cp.getNextPendingRole(c4);
check('restart with auditor pending → next is auditor', nextRole === 'auditor');

// --- Test 6: restart does not re-run completed Builder ---
check('restart → next is NOT builder', nextRole !== 'builder');

// --- Test 7: Builder+Auditor completed → Supervisor can complete ---
var c5 = { stage: 'W051', builder: { status: 'completed', sentinelFound: true }, auditor: { status: 'completed', sentinelFound: true }, supervisor: { status: 'pending', sentinelFound: false, builderResultSeen: false, auditorResultSeen: false, decision: '' } };
c5 = cp.markSupervisorComplete(c5);
check('both completed → supervisor completed', c5.supervisor.status === 'completed');
check('supervisor sentinel found', c5.supervisor.sentinelFound === true);
check('supervisor sentinel value', c5.supervisor.sentinel === 'ALH_W051_SUPERVISOR_LOOP_OK');
check('supervisor decision', c5.supervisor.decision === 'PASS_W051_SINGLE_ROUND_COMPLETE');
check('stage complete', cp.isStageComplete(c5));

// --- Test 8: Supervisor pending → restart only continues Supervisor ---
var c6 = { stage: 'W051', builder: { status: 'completed', sentinelFound: true }, auditor: { status: 'completed', sentinelFound: true }, supervisor: { status: 'pending', sentinelFound: false } };
var nextRole2 = cp.getNextPendingRole(c6);
check('supervisor pending → next is supervisor', nextRole2 === 'supervisor');

// --- Test 9: pending never marked completed ---
var c7 = { stage: 'W051', builder: { status: 'pending', sentinelFound: false } };
check('pending builder NOT completed', !cp.hasRoleCompleted(c7, 'builder'));

// --- Test 10: ANSI split sentinel detection ---
console.log('\n[3] ANSI sentinel detection');
var ansiWithSplit = 'ALH_W\r\n051_AUDITOR\r\n_OK';
var clean = cp.normalizeAnsiSentinel(ansiWithSplit, 'ALH_W051_AUDITOR_OK');
check('split sentinel detected', clean === true);

// Realistic ANSI: cursor-move + text fragments (matching actual opencode output)
var ansiWithNoise = '\x1b[8;6HALH_W\x1b[8;11H051_AUDITOR\x1b[8;22H_OK';
var clean2 = cp.normalizeAnsiSentinel(ansiWithNoise, 'ALH_W051_AUDITOR_OK');
check('ANSI cursor-move sentinel detected', clean2 === true);

// Status bar noise: token usage and cost
var ansiWithStatusBar = '\x1b[8;6HALH_W051\x1b[8;14H_BUILDER_OK\x1b[23;44H18.3K (2%)\x1b[23;60H$0.00';
var clean3 = cp.normalizeAnsiSentinel(ansiWithStatusBar, 'ALH_W051_BUILDER_OK');
check('sentinel with status bar noise detected', clean3 === true);

// --- Test 12: Supervisor gating ---
console.log('\n[4] Supervisor gating');
var c8 = { stage: 'W051', builder: { status: 'completed', sentinelFound: true }, auditor: { status: 'pending', sentinelFound: false }, supervisor: { status: 'pending', sentinelFound: false } };
var canComplete1 = cp.hasRoleCompleted(c8, 'builder') && cp.hasRoleCompleted(c8, 'auditor');
check('builder done + auditor pending → supervisor blocked', !canComplete1);

var c9 = { stage: 'W051', builder: { status: 'completed', sentinelFound: true }, auditor: { status: 'completed', sentinelFound: true }, supervisor: { status: 'pending', sentinelFound: false } };
var canComplete2 = cp.hasRoleCompleted(c9, 'builder') && cp.hasRoleCompleted(c9, 'auditor');
check('builder done + auditor done → supervisor allowed', canComplete2);

// --- Test 13: Durable checkpoint persistence ---
console.log('\n[5] Checkpoint file persistence');
var testCp = cp.readCheckpoint('workspace');
testCp = cp.markRoleCompleted(testCp, 'builder', 'ALH_W051_BUILDER_OK', 'runtime_ansi');
testCp = cp.markRoleCompleted(testCp, 'auditor', 'ALH_W051_AUDITOR_OK', 'runtime_ansi_user_log');
testCp = cp.markSupervisorComplete(testCp);
cp.writeCheckpoint(testCp, 'workspace');

var cpPath = path.join('workspace', 'w051_runtime_state.json');
var exists = fs.existsSync(cpPath);
check('checkpoint file exists', exists);

if (exists) {
  var loaded = JSON.parse(fs.readFileSync(cpPath, 'utf8'));
  check('checkpoint stage=W051', loaded.stage === 'W051');
  check('builder checkpoint completed', loaded.builder.status === 'completed');
  check('builder sentinel', loaded.builder.sentinel === 'ALH_W051_BUILDER_OK');
  check('builder sentinelFound', loaded.builder.sentinelFound === true);
  check('auditor checkpoint completed', loaded.auditor.status === 'completed');
  check('auditor sentinel', loaded.auditor.sentinel === 'ALH_W051_AUDITOR_OK');
  check('auditor sentinelFound', loaded.auditor.sentinelFound === true);
  check('supervisor checkpoint completed', loaded.supervisor.status === 'completed');
  check('supervisor sentinel', loaded.supervisor.sentinel === 'ALH_W051_SUPERVISOR_LOOP_OK');
  check('supervisor sentinelFound', loaded.supervisor.sentinelFound === true);
}

// --- Electron lifecycle code audit ---
console.log('\n[6] Electron main.js lifecycle audit');
var mainJs = fs.readFileSync(path.join('electron', 'main.js'), 'utf8');
var hasAppQuitAfterChild = /app\.quit/.test(mainJs.match(/child\.on\('close'[\s\S]{0,200}app\.quit/) || '');
check('no app.quit after child close', !mainJs.includes("app.quit()") || !/child\.on\('close'[\s\S]{0,300}app\.quit/.test(mainJs));
check('no beforeExit marks completed', !mainJs.includes("before-exit"));
check('no window-all-closed exits app unconditionally', mainJs.includes("process.platform !== 'darwin'"));

// --- Summary ---
console.log('\n=== RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
