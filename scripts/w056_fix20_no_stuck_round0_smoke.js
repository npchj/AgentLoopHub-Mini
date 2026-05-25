const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');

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

console.log('\n=== W056 FIX20 NO STUCK ROUND0 SMOKE ===\n');

const startLoopBody = functionBody(main, 'startLoop');
const dispatchBody = functionBody(main, 'runSupervisorDispatchPlanning');

check('round0 SUPERVISOR_DISPATCH is bounded', dispatchBody.includes('SUPERVISOR_DISPATCH_TIMEOUT_MS'));
check('round0 checkpoint has nextBuilderRound', dispatchBody.includes('nextBuilderRound'));
check('round0 blocked path has visible reason', dispatchBody.includes('BLOCKED_WITH_VISIBLE_REASON'));
check('round0 partial path has visible dispatch failure', dispatchBody.includes('PARTIAL_DISPATCH_FAILED'));
check('round0 success path returns nextRound', dispatchBody.includes("reason: 'DISPATCH_TO_BUILDER'") && dispatchBody.includes('nextRound: nextBuilderRound'));
check('startLoop exits early on dispatch blocked/partial', startLoopBody.includes('if (!dispatchResult.ok)') && startLoopBody.includes('lastResult: dispatchResult'));
check('startLoop then invokes runOneRound for Builder round 1', startLoopBody.includes('const maxAttempts = roundsToRun') && startLoopBody.includes('lastResult = await runOneRound'));
check('provider waits include phase labels', main.includes('[system] waiting provider: role=${role} phase=${phase} round=${roundId} elapsed=0'));
check('provider timeouts include role phase round', main.includes('[system] provider timeout: role=${role} phase=${phase} round=${roundId}'));
check('supervisor decision phase is explicit', main.includes("phase: 'SUPERVISOR_DECISION'") && main.includes('SUPERVISOR_DECISION: 0.82'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
