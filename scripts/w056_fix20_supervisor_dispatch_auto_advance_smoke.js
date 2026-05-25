const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const promptBuilder = fs.readFileSync(path.join(root, 'src', 'loop', 'promptBuilder.js'), 'utf8');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

function functionBody(source, name) {
  const idx = source.indexOf('function ' + name);
  if (idx < 0) return '';
  const next = source.indexOf('\nfunction ', idx + 1);
  return source.slice(idx, next < 0 ? source.length : next);
}

console.log('\n=== W056 FIX20 SUPERVISOR DISPATCH AUTO ADVANCE SMOKE ===\n');

const startLoopBody = functionBody(main, 'startLoop');
const dispatchBody = functionBody(main, 'runSupervisorDispatchPlanning');

check('deterministic dispatch planner exists', dispatchBody.includes('runSupervisorDispatchPlanning'));
check('dispatch timeout is capped at 10000ms', main.includes('SUPERVISOR_DISPATCH_TIMEOUT_MS = 10000'));
check('dispatch records no supervisor provider invocation', dispatchBody.includes('supervisorProviderInvokedForDispatch: false'));
check('dispatch checkpoint is written before builder', dispatchBody.includes("writeLoopCheckpoint('supervisor_dispatch'"));
check('dispatch selects BUILDER as next phase', dispatchBody.includes("nextPhase: 'BUILDER'") && dispatchBody.includes('nextBuilderRound'));
check('startLoop runs dispatch before runOneRound', startLoopBody.indexOf('runSupervisorDispatchPlanning') > -1 && startLoopBody.indexOf('runSupervisorDispatchPlanning') < startLoopBody.indexOf('runOneRound'));
check('startLoop no longer waits in round0 before runOneRound', !startLoopBody.includes("await waitForLoopResumeOrStop(event.sender, 'SUPERVISOR_DISPATCH')"));
check('SUPERVISOR_DISPATCH heartbeat includes role phase round elapsed', dispatchBody.includes('[system] waiting provider: role=supervisor phase=${phase} round=${currentRound} elapsed=0'));
check('SUPERVISOR_DISPATCH timeout is visible if exceeded', dispatchBody.includes('[system] provider timeout: role=supervisor phase=${phase} round=${currentRound}'));
check('renderer syncs prompt text before Start IPC', renderer.includes('project_plan: controls.projectPlan') && renderer.includes('decompose_prompt: controls.decomposePrompt'));
check('builder prompt forbids empty-folder clarification', promptBuilder.includes('Do not stop because the workspace looks empty') && promptBuilder.includes('Do not ask the user what to do'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
