const { getArmState, evaluateArmGate, assertManualArmGateCannotBeBypassed, ARM_STATES } = require('../src/loop/manualArmGate');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const state = getArmState();
check('Default DISARMED', state.realCliManualArmState === 'DISARMED');
check('realCliIntegrationEnabled=false', state.realCliIntegrationEnabled === false);
check('spawnAllowed=false', state.spawnAllowed === false);
check('dryRunOnly=true', state.dryRunOnly === true);
check('canBeArmed=false', state.canBeArmed === false);
check('fullPermissionCannotArm=true', state.fullPermissionCannotArm === true);

// Mock allowed
const mockResult = evaluateArmGate({ requestedProvider: 'mock' });
check('Mock allowed without arm', mockResult.allowed);
check('Mock actuallySpawned=false', mockResult.actuallySpawned === false);

// Real-like blocked
const realIds = ['opencode', 'codex', 'claude', 'gemini', 'goose'];
for (const id of realIds) {
  const r = evaluateArmGate({ requestedProvider: id });
  check(`${id} blocked when DISARMED`, !r.allowed);
  check(`${id} wouldSpawn=false`, r.wouldSpawn === false);
  check(`${id} actuallySpawned=false`, r.actuallySpawned === false);
}

// Custom blocked
const customResult = evaluateArmGate({ requestedProvider: 'custom' });
check('Custom blocked', !customResult.allowed);

// Full permission cannot arm
const fpResult = evaluateArmGate({ requestedProvider: 'opencode', fullPermissionEnabled: true, permissionMode: 'PROJECT_FULL_PERMISSION' });
check('PROJECT_FULL_PERMISSION cannot arm opencode', !fpResult.allowed);
check('Full permission bypassed=false', !fpResult.fullPermissionBypassed);

const fpResult2 = evaluateArmGate({ requestedProvider: 'opencode', fullPermissionEnabled: true, permissionMode: 'ALLOW_ONCE' });
check('ALLOW_ONCE cannot arm opencode', !fpResult2.allowed);

// Assertion
const assertion = assertManualArmGateCannotBeBypassed();
check('Assertion ok', assertion.ok);

check('ARM_STATES has 7 states', ARM_STATES.length === 7);

console.log(`\nmanual arm smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('real CLI manual arm smoke PASS');
