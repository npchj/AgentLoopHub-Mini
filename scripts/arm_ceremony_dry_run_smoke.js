const { getCeremonyState, requestApproval, validateCeremonyForProvider, consumeCurrentApproval, revokeCurrentApproval, resetCeremony, CEREMONY_STATES } = require('../src/loop/armCeremonyDryRun');
const { REQUIRED_PHRASE } = require('../src/loop/manualApprovalProtocol');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

// Default state
let state = getCeremonyState();
check('Default NOT_REQUESTED', state.ceremonyState === 'NOT_REQUESTED');
check('Actually armed false', state.actuallyArmed === false);
check('Actually enabled false', state.actuallyEnabledRealCli === false);
check('Actually spawned false', state.actuallySpawned === false);
check('Dry run only', state.dryRunOnly === true);
check('No real enable this stage', state.noRealEnableThisStage === true);
check('Approval required', state.approvalRequired === true);
check('Manual arm gate DISARMED', state.manualArmGateState === 'DISARMED');
check('Real CLI enabled false', state.realCliIntegrationEnabled === false);

// Missing phrase
resetCeremony();
const missing = requestApproval({ providerId: 'opencode', role: 'builder', userPhrase: '' });
check('Missing phrase: BLOCKED', missing.reason === 'PHRASE_REQUIRED');
check('Missing phrase: actuallyArmed=false', missing.actuallyArmed === false);

// Wrong phrase
resetCeremony();
const wrong = requestApproval({ providerId: 'opencode', role: 'builder', userPhrase: 'wrong' });
check('Wrong phrase: PHRASE_MISMATCH', wrong.reason === 'PHRASE_MISMATCH');
check('Wrong phrase: wouldArm=false', wrong.wouldArm === false);

// Correct phrase: dry-run only
resetCeremony();
const correct = requestApproval({ providerId: 'opencode', role: 'builder', userPhrase: REQUIRED_PHRASE });
check('Correct phrase: PHRASE_MATCHED', correct.reason === 'PHRASE_MATCHED_BUT_REAL_CLI_NOT_ENABLED_THIS_STAGE');
check('Correct phrase: wouldArm=true', correct.wouldArm === true);
check('Correct phrase: actuallyArmed=false', correct.actuallyArmed === false);
check('Correct phrase: actuallySpawned=false', correct.actuallySpawned === false);
check('Correct phrase: ceremonyState', correct.ceremonyState === 'PHRASE_MATCHED_DRY_RUN');

// Validate ceremony
const val = validateCeremonyForProvider({ providerId: 'opencode', role: 'builder' });
check('Validate: allowed=true', val.allowed === true);
check('Validate: wouldArm=true', val.wouldArm === true);
check('Validate: actuallyArmed=false', val.actuallyArmed === false);

// Validate provider mismatch
const valMismatch = validateCeremonyForProvider({ providerId: 'codex', role: 'builder' });
check('Provider mismatch: blocked', !valMismatch.allowed);

// Consume
consumeCurrentApproval();
const afterConsume = getCeremonyState();
check('After consume: CONSUMED', afterConsume.ceremonyState === 'CONSUMED');

// Revoke
resetCeremony();
requestApproval({ providerId: 'claude', role: 'auditor', userPhrase: REQUIRED_PHRASE });
revokeCurrentApproval();
const afterRevoke = getCeremonyState();
check('After revoke: REVOKED', afterRevoke.ceremonyState === 'REVOKED');
check('After revoke: actuallyArmed=false', afterRevoke.actuallyArmed === false);

// State machine
check('Has 9 ceremony states', CEREMONY_STATES.length === 9);
check('Includes NOT_REQUESTED', CEREMONY_STATES.includes('NOT_REQUESTED'));
check('Includes WOULD_ARM_DRY_RUN', CEREMONY_STATES.includes('WOULD_ARM_DRY_RUN'));
check('Includes BLOCKED_NO_REAL_ENABLE_THIS_STAGE', CEREMONY_STATES.includes('BLOCKED_NO_REAL_ENABLE_THIS_STAGE'));
check('No ARMED_REAL state', !CEREMONY_STATES.includes('ARMED_REAL'));

// Final: not armed
resetCeremony();
const final = getCeremonyState();
check('Final NOT_REQUESTED after reset', final.ceremonyState === 'NOT_REQUESTED');
check('Final actuallyArmed=false', final.actuallyArmed === false);

console.log(`\narm ceremony dry-run smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('arm ceremony dry-run smoke PASS');
