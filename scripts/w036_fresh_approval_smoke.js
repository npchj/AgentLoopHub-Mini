const { createW036Approval, validateW036Approval, consumeW036Approval, revokeW036Approval, resetW036Approval, buildW036ApprovalAudit, W036_EXPECTED_APPROVAL_HASH } = require('../src/loop/w036FreshApproval');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

resetW036Approval();

// Test 1: Invalid hash
const bad = createW036Approval('0000000000000000000000000000000000000000000000000000000000000000');
check('Invalid hash blocked', bad.hashMatched === false);
check('Invalid hash reason', bad.reason === 'W036_APPROVAL_HASH_MISMATCH');
const badValid = validateW036Approval();
check('Invalid validation fails', badValid.valid === false);

resetW036Approval();

// Test 2: Valid hash
const valid = createW036Approval(W036_EXPECTED_APPROVAL_HASH);
check('Valid hash matches', valid.hashMatched === true);
check('Provider is opencode', valid.providerId === 'opencode');
check('Role is builder', valid.role === 'builder');
check('Scope is one-round', valid.scope === 'one-round');
check('TTL is 600', valid.ttlSeconds === 600);
check('Fresh for W036 only', valid.freshForW036Only === true);
check('Not W033 approval', valid.notW033Approval === true);
check('W033 remains consumed', valid.w033ApprovalRemainsConsumed === true);
check('Custom blocked', valid.customBlocked === true);
check('Infinite loop disabled', valid.infiniteLoopDisabled === true);
check('Auditor blocked', valid.auditorRealCliBlocked === true);
check('Plain text not stored', valid.approvalPlainTextStored === false);

const validResult = validateW036Approval();
check('Valid approval passes', validResult.valid === true);
check('Reason is W036 valid', validResult.reason === 'W036_APPROVAL_VALID_FOR_ONE_SHOT');

// Test 3: Consumed
consumeW036Approval();
check('Consumed approval blocked', validateW036Approval().valid === false);

resetW036Approval();
createW036Approval(W036_EXPECTED_APPROVAL_HASH);
revokeW036Approval();
check('Revoked approval blocked', validateW036Approval().valid === false);

// Test 4: Audit
resetW036Approval();
createW036Approval(W036_EXPECTED_APPROVAL_HASH);
const audit = buildW036ApprovalAudit();
check('Audit created', audit !== null);
check('Audit no plain text', audit.approvalPlainTextStored === false);
check('Audit hash recorded', audit.approvalHashRecorded.length > 0);
check('Audit fresh for W036', audit.freshForW036Only === true);
check('Audit not W033', audit.notW033Approval === true);

// Test 5: No secret leak
const auditStr = JSON.stringify(audit).toLowerCase();
check('No full hash in audit', !auditStr.includes(W036_EXPECTED_APPROVAL_HASH));
check('No apikey in audit', !auditStr.includes('apikey'));

console.log('\nW036 fresh approval smoke: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W036 fresh approval smoke PASS');
