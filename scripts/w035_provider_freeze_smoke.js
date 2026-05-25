const { getFrozenProviderState, verifyFrozenState } = require('../src/loop/w035ProviderFreeze');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const frozen = getFrozenProviderState();

check('Provider is opencode', frozen.provider === 'opencode');
check('Status is USER_ACTION_REQUIRED', frozen.status === 'USER_ACTION_REQUIRED');
check('Reason is PROVIDER_COMMAND_NOT_FOUND', frozen.reason === 'PROVIDER_COMMAND_NOT_FOUND');
check('Real CLI enabled false', frozen.realCliIntegrationEnabled === false);
check('Manual arm gate DISARMED', frozen.manualArmGate === 'DISARMED');
check('Approval consumed true', frozen.approvalConsumed === true);
check('Approval not reusable', frozen.approvalReusable === false);
check('Fresh approval required', frozen.freshUserApprovalRequired === true);
check('Auto-install not allowed', frozen.autoInstallAllowed === false);
check('Auto PATH modify not allowed', frozen.autoPathModifyAllowed === false);
check('Auto config read not allowed', frozen.autoConfigReadAllowed === false);
check('Auto credential read not allowed', frozen.autoCredentialReadAllowed === false);
check('Next real spawn not allowed', frozen.nextRealSpawnAllowed === false);
check('Frozen at timestamp present', frozen.frozenAt.length > 0);

const verification = verifyFrozenState();
check('Freeze verification passed', verification.passed === true);
check('All 13 freeze checks pass', verification.passCount === 13);
check('No freeze checks fail', verification.failCount === 0);

const frozenStr = JSON.stringify(frozen).toLowerCase();
check('No api key in frozen state', !frozenStr.includes('apikey'));
check('No secret in frozen state', !frozenStr.includes('"secret"'));
check('No PATH content', !frozenStr.includes('c:\\windows'));
check('No credential value (field name only)', !frozenStr.includes('"credential"'));

console.log('\nW035 provider freeze: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W035 provider freeze smoke PASS');
