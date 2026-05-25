const fs = require('fs');

let passed = 0;
let failed = 0;

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

const renderer = read('src/renderer.js');
const main = read('electron/main.js');
const stateManager = read('src/state/stateManager.js');

console.log('\n=== W056 FIX18 STATUS BAR REAL LOOP STATE SMOKE ===\n');

check('state has loopState object', stateManager.includes('loopState: {'));
check('loopState.currentRound default exists', stateManager.includes('currentRound: 0'));
check('loopState.currentPhase default exists', stateManager.includes("currentPhase: '-'"));
check('loopState.recentAudit default exists', stateManager.includes("recentAudit: '-'"));
check('loopState.progress default exists', stateManager.includes('progress: 0'));

check('renderer status reads loopState.status', renderer.includes('loopState.status || state.loopStatus || state.status'));
check('renderer round reads loopState.currentRound', renderer.includes('loopState.currentRound'));
check('renderer phase reads loopState.currentPhase', renderer.includes('loopState.currentPhase'));
check('renderer audit reads loopState.recentAudit', renderer.includes('loopState.recentAudit'));
check('renderer failure reads loopState.failureCount', renderer.includes('loopState.failureCount'));
check('renderer progress reads loopState.progress', renderer.includes('loopState.progress'));
check('progress bar uses loop progress value', renderer.includes('updateProgressBar(progress)'));

check('main updates SUPERVISOR_DISPATCH phase', main.includes("phase: 'SUPERVISOR_DISPATCH'"));
check('main updates BUILDER phase', main.includes("phase: queuedTask && queuedTask.phase === 'BUILDER_RETRY' ? 'BUILDER_RETRY' : 'BUILDER'") || main.includes("phase: 'BUILDER'"));
check('main updates AUDITOR phase', main.includes("phase: 'AUDITOR'"));
check('main updates SUPERVISOR phase', main.includes("phase: 'SUPERVISOR_DECISION'") || main.includes("phase: 'SUPERVISOR'"));
check('main updates DECISION phase', main.includes("phase: 'DECISION'"));
check('main computes nonzero phase progress', main.includes('LOOP_PHASE_PROGRESS') && main.includes('phaseProgress'));
check('currentRound advances via loopStatePatch', main.includes('currentRound') && main.includes('round_id: currentRound'));
check('recentAudit is auditor result', main.includes('recentAudit: supervisorDecision') && main.includes('auditorPacket.auditResult'));
check('failure count comes from state patch', main.includes('failureCount: statePatch.fail_count'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
