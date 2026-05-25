const { getContract, getAllContracts, validateAllContracts } = require('../src/loop/realCliAdapterContract');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const all = getAllContracts();
check('Contracts exist', all.length >= 14);
check('Validation valid', validateAllContracts().valid);

const realIds = ['opencode', 'codex', 'claude', 'gemini', 'goose', 'custom'];
for (const id of realIds) {
  const c = getContract(id, 'builder');
  check(`${id} contract exists`, c !== null);
  if (c) {
    check(`${id} spawnAllowed=false`, c.spawnAllowed === false);
    check(`${id} dryRunOnly=true`, c.dryRunOnly === true);
    check(`${id} credentialReadAllowed=false`, c.credentialReadAllowed === false);
    check(`${id} globalConfigReadAllowed=false`, c.globalConfigReadAllowed === false);
    check(`${id} pathLookupAllowed=false`, c.pathLookupAllowed === false);
    check(`${id} versionProbeAllowed=false`, c.versionProbeAllowed === false);
    check(`${id} allowedWhenRealCliDisabled=false`, c.allowedWhenRealCliDisabled === false);
    check(`${id} manualArmRequired=true`, c.manualArmRequired === true);
    check(`${id} sessionLifecycleRequired=true`, c.sessionLifecycleRequired === true);
    check(`${id} freshContextGuardRequired=true`, c.freshContextGuardRequired === true);
    check(`${id} inputContractRequired=true`, c.inputContractRequired === true);
    check(`${id} providerGateRequired=true`, c.providerGateRequired === true);
  }
}

const custom = getContract('custom', 'builder');
check('Custom customAllowed=false', custom.customAllowed === false);

console.log(`\ncontract smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('real CLI adapter contract smoke PASS');
