const { getProviderStatusState, writeProviderStatus } = require('../src/loop/w034ProviderStatus');
const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(path.join(wp, 'logs'), { recursive: true });

const state = getProviderStatusState();

check('Provider is opencode', state.provider === 'opencode');
check('Status is USER_ACTION_REQUIRED', state.status === 'USER_ACTION_REQUIRED');
check('Reason is PROVIDER_COMMAND_NOT_FOUND', state.reason === 'PROVIDER_COMMAND_NOT_FOUND');
check('Next user action defined', state.nextUserAction.length > 0);
check('Auto-install not allowed', state.autoInstallAllowed === false);
check('Auto PATH modify not allowed', state.autoPathModifyAllowed === false);
check('Auto config read not allowed', state.autoConfigReadAllowed === false);
check('Auto credential read not allowed', state.autoCredentialReadAllowed === false);
check('Real spawn without new approval not allowed', state.realSpawnAllowedWithoutNewApproval === false);
check('W033 result recorded', state.w033Result === 'BLOCKED_PROVIDER_NOT_FOUND');
check('W033 spawn attempt count 1', state.w033SpawnAttemptCount === 1);
check('W033 spawn retry count 0', state.w033SpawnRetryCount === 0);
check('W033 approval consumed', state.w033ApprovalConsumed === true);
check('Fresh approval required', state.freshApprovalRequiredForNextAttempt === true);
check('Real CLI currently disabled', state.realCliCurrentlyEnabled === false);
check('Manual arm gate DISARMED', state.manualArmGateCurrently === 'DISARMED');

const paths = writeProviderStatus(wp);
check('JSON written', fs.existsSync(paths.jsonPath));
check('MD written', fs.existsSync(paths.mdPath));

const jsonContent = JSON.stringify(state).toLowerCase();
check('No api key in state', !jsonContent.includes('apikey'));
check('No secret in state', !jsonContent.includes('"secret"'));
check('No credential value (only field name)', !jsonContent.includes('"credential"'));
check('No PATH content', !jsonContent.includes('c:\\windows'));
check('No global config content', !jsonContent.includes('open code config'));

console.log('\nW034 provider status state smoke: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W034 provider status state smoke PASS');
