const { createOneShotApproval, validateApproval, consumeApproval, revokeApproval, resetApproval, buildApprovalAuditEntry } = require('../src/loop/realCliOneShotApproval');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

resetApproval();

// Test 1: Invalid hash creates blocked approval
const bad = createOneShotApproval({
  providedHash: '0000000000000000000000000000000000000000000000000000000000000000',
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 600
});
check('Invalid hash creates blocked approval', bad !== null && bad.hashMatched === false);
check('Invalid hash reason is BLOCKED', bad.reason.startsWith('BLOCKED'));
const badValid = validateApproval();
check('Invalid hash validation fails', badValid.valid === false);

resetApproval();

// Test 2: Valid hash creates valid approval
const valid = createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 600
});
check('Valid hash creates approval', valid !== null && valid.hashMatched === true);
check('Provider is opencode', valid.providerId === 'opencode');
check('Role is builder', valid.role === 'builder');
check('Scope is one-round', valid.scope === 'one-round');
const validResult = validateApproval();
check('Valid hash validation passes', validResult.valid === true);
check('Approval reason is VALID', validResult.reason === 'APPROVAL_VALID_FOR_ONE_SHOT');

// Test 3: Wrong provider should still be caught (pre-validated by constraints)
resetApproval();
const wrongProvider = createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'codex',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 600
});
check('Wrong provider detected', wrongProvider.validProvider === false);
const wrongProvResult = validateApproval();
check('Wrong provider validation fails', wrongProvResult.valid === false);

// Test 4: Wrong role
resetApproval();
const wrongRole = createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'opencode',
  role: 'auditor',
  scope: 'one-round',
  ttlSeconds: 600
});
check('Wrong role detected', wrongRole.validRole === false);
const wrongRoleResult = validateApproval();
check('Wrong role validation fails', wrongRoleResult.valid === false);

// Test 5: Wrong scope
resetApproval();
const wrongScope = createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'opencode',
  role: 'builder',
  scope: 'multi-round',
  ttlSeconds: 600
});
check('Wrong scope detected', wrongScope.validScope === false);

// Test 6: Wrong TTL
resetApproval();
const wrongTtl = createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 9999
});
check('Wrong TTL detected', wrongTtl.validTtl === false);

// Test 7: Approval consumed
resetApproval();
createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 600
});
consumeApproval();
const consumedResult = validateApproval();
check('Consumed approval fails validation', consumedResult.valid === false);
check('Consumed reason', consumedResult.reason === 'BLOCKED_APPROVAL_ALREADY_CONSUMED');

// Test 8: Approval revoked
resetApproval();
createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 600
});
revokeApproval();
check('Revoked approval fails validation', validateApproval().valid === false);

// Test 9: Audit entry
resetApproval();
createOneShotApproval({
  providedHash: 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95',
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  ttlSeconds: 600
});
const audit = buildApprovalAuditEntry();
check('Audit entry created', audit !== null);
check('Audit plain text not stored', audit.approvalPlainTextStored === false);
check('Audit hash recorded', typeof audit.approvalHashRecorded === 'string' && audit.approvalHashRecorded.length > 0);
check('Audit custom blocked', audit.customBlocked === true);
check('Audit infinite loop disabled', audit.infiniteLoopDisabled === true);
check('Audit auditor blocked', audit.auditorRealCliBlocked === true);

// Test 10: Hash only, no plain text
const auditStr = JSON.stringify(audit).toLowerCase();
check('No api key in audit', !auditStr.includes('apikey'));
check('No secret in audit', !auditStr.includes('secret'));
check('No full hash in audit', !auditStr.includes('d5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95'));

console.log(`\nreal-cli one-shot approval smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('real-cli one-shot approval smoke PASS');
