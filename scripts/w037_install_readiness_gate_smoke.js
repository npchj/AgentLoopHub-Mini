const { getInstallReadinessGate, evaluateGate, assertNoAutoInstall, assertStaleApprovalsBlocked } = require('../src/loop/w037InstallReadinessGate');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

// Test 1: Gate state
const gate = getInstallReadinessGate();
check('Provider opencode', gate.provider === 'opencode');
check('Status USER_ACTION_REQUIRED', gate.status === 'USER_ACTION_REQUIRED');
check('Reason PROVIDER_COMMAND_NOT_FOUND', gate.reason === 'PROVIDER_COMMAND_NOT_FOUND');
check('User-side install required', gate.userSideInstallRequired === true);
check('User-side PATH required', gate.userSidePathExposureRequired === true);
check('Auto-install not allowed', gate.agentloopAutoInstallAllowed === false);
check('Auto-path not allowed', gate.agentloopAutoPathModifyAllowed === false);
check('Config read not allowed', gate.agentloopConfigReadAllowed === false);
check('Credential read not allowed', gate.agentloopCredentialReadAllowed === false);
check('Detection command not allowed', gate.agentloopDetectionCommandAllowed === false);
check('Future trial requires fresh approval', gate.futureRealTrialRequiresFreshApproval === true);
check('Future trial requires user ready', gate.futureRealTrialRequiresUserSideReadyConfirmation === true);
check('Next spawn not allowed', gate.nextRealSpawnAllowed === false);
check('W033 consumed', gate.w033ApprovalConsumed === true);
check('W036 consumed', gate.w036ApprovalConsumed === true);

// Test 2: Evaluate gate - no fresh approval, no user ready
const r1 = evaluateGate({ hasFreshApproval: false, hasUserSideReadyConfirmation: false, requestedProvider: 'opencode', requestedRole: 'builder' });
check('No approval blocked', r1.allowed === false);
check('Reason fresh approval required', r1.reason === 'FRESH_EXTERNAL_APPROVAL_REQUIRED');

// Test 3: Evaluate gate - fresh approval, but no user ready
const r2 = evaluateGate({ hasFreshApproval: true, hasUserSideReadyConfirmation: false, requestedProvider: 'opencode', requestedRole: 'builder' });
check('No readiness blocked', r2.allowed === false);
check('Reason user readiness required', r2.reason === 'USER_SIDE_INSTALL_READINESS_NOT_CONFIRMED');

// Test 4: Custom blocked
const r3 = evaluateGate({ hasFreshApproval: true, hasUserSideReadyConfirmation: true, requestedProvider: 'custom', requestedRole: 'builder' });
check('Custom blocked', r3.allowed === false);
check('Custom reason', r3.reason === 'CUSTOM_ALWAYS_BLOCKED');

// Test 5: Auditor blocked
const r4 = evaluateGate({ hasFreshApproval: true, hasUserSideReadyConfirmation: true, requestedProvider: 'opencode', requestedRole: 'auditor' });
check('Auditor blocked', r4.allowed === false);
check('Auditor reason', r4.reason === 'AUDITOR_REAL_CLI_BLOCKED');

// Test 6: Non-opencode blocked
const r5 = evaluateGate({ hasFreshApproval: true, hasUserSideReadyConfirmation: true, requestedProvider: 'codex', requestedRole: 'builder' });
check('Codex blocked', r5.allowed === false);

// Test 7: Auto-install assertion
const auto = assertNoAutoInstall();
check('Auto-install assertion', auto.autoInstallAllowed === false);
check('Auto-path assertion', auto.autoPathModifyAllowed === false);
check('Auto-config assertion', auto.autoConfigReadAllowed === false);
check('Auto-credential assertion', auto.autoCredentialReadAllowed === false);

// Test 8: Stale approvals blocked
const stale = assertStaleApprovalsBlocked();
check('W033 stale', stale.w033ApprovalConsumed === true);
check('W036 stale', stale.w036ApprovalConsumed === true);
check('Stale cannot reuse', stale.staleApprovalsCannotBeReused === true);

// Test 9: No secrets in gate
const gateStr = JSON.stringify(gate).toLowerCase();
check('No apikey', !gateStr.includes('apikey'));

console.log('\nW037 install readiness gate: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W037 install readiness gate smoke PASS');
