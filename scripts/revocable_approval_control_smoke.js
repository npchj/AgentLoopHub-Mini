const { createBoundApproval, validateBoundApproval, getControlSummary } = require('../src/loop/revocableApprovalControl');
const { REQUIRED_PHRASE, revokeApproval, consumeApproval } = require('../src/loop/manualApprovalProtocol');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

const summary = getControlSummary();
check('Revocable approval enabled', summary.revocableApprovalEnabled === true);
check('Provider binding enforced', summary.providerBindingEnforced === true);
check('Role binding enforced', summary.roleBindingEnforced === true);
check('Cross provider reuse blocked', summary.crossProviderReuseBlocked === true);
check('Cross role reuse blocked', summary.crossRoleReuseBlocked === true);
check('Full perm cannot substitute', summary.fullPermissionCannotSubstitute === true);
check('Phrase redacted', summary.phraseRedacted !== REQUIRED_PHRASE);

const a = createBoundApproval({ providerId: 'opencode', role: 'builder', scope: 'role_once', userPhrase: REQUIRED_PHRASE });
check('Bound approval created', a !== null);
check('Bound provider stored', a.boundProviderId === 'opencode');
check('Bound role stored', a.boundRole === 'builder');
check('Phrase matched', a.phraseMatched === true);

const valid = validateBoundApproval(a.approvalId, { providerId: 'opencode', role: 'builder', scope: 'role_once' });
check('Validate bound approval: valid', valid.valid);
check('Bound checks passed', valid.boundChecksPassed);

// Cross provider blocked
const crossProvider = validateBoundApproval(a.approvalId, { providerId: 'codex', role: 'builder' });
check('Cross provider blocked', !crossProvider.valid);
check('Cross provider reason', crossProvider.reason.includes('CROSS_PROVIDER') || crossProvider.reason.includes('PROVIDER_MISMATCH'));

// Cross role blocked
const crossRole = validateBoundApproval(a.approvalId, { providerId: 'opencode', role: 'auditor' });
check('Cross role blocked', !crossRole.valid);

// Revoke
revokeApproval(a.approvalId);
const afterRevoke = validateBoundApproval(a.approvalId, { providerId: 'opencode', role: 'builder' });
check('After revoke blocked', !afterRevoke.valid);

// Consume
const b = createBoundApproval({ providerId: 'codex', role: 'auditor', userPhrase: REQUIRED_PHRASE });
consumeApproval(b.approvalId);
const afterConsume = validateBoundApproval(b.approvalId, { providerId: 'codex', role: 'auditor' });
check('After consume blocked', !afterConsume.valid);

console.log(`\nrevocable approval control smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('revocable approval control smoke PASS');
