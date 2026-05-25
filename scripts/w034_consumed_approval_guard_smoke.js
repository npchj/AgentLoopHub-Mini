const { assertConsumedApprovalCannotReArm, assertProviderNotAllowed, assertInfiniteLoopBlocked, assertW033ApprovalIsConsumed, W033_CONSUMED_APPROVAL_HASH } = require('../src/loop/w034ConsumedApprovalGuard');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

// Test 1: W033 consumed approval is confirmed consumed
const consumedState = assertW033ApprovalIsConsumed();
check('W033 approval is consumed', consumedState.w033ApprovalConsumed === true);
check('W033 approval cannot be reused', consumedState.w033ApprovalCannotBeReused === true);

// Test 2: Original approval hash cannot re-arm
const fullHash = 'd5a7ccbe7cdc3d3480c2b90348690c423056f1ba2bfbaf5cdcb9229c0ec9dd95';
const hashReuse = assertConsumedApprovalCannotReArm(fullHash);
check('Full hash reuse blocked', hashReuse.allowed === false);
check('Full hash reason CONSUMED', hashReuse.reason === 'CONSUMED_APPROVAL_HASH_CANNOT_BE_REUSED');

// Test 3: Recorded hash cannot re-arm
const recordedReuse = assertConsumedApprovalCannotReArm(W033_CONSUMED_APPROVAL_HASH);
check('Recorded hash reuse blocked', recordedReuse.allowed === false);

// Test 4: Any other hash also blocked
const otherReuse = assertConsumedApprovalCannotReArm('some_other_hash_12345');
check('Other hash also blocked', otherReuse.allowed === false);

// Test 5: Provider not allowed - opencode/builder/one-round blocked
const opencodeBuild = assertProviderNotAllowed({
  providerId: 'opencode',
  role: 'builder',
  scope: 'one-round',
  providedHash: fullHash
});
check('Opencode builder one-round blocked', opencodeBuild.allowed === false);
check('Reason W033_CONSUMED', opencodeBuild.reason === 'W033_CONSUMED_CANNOT_REARM');

// Test 6: Custom always blocked
const customCheck = assertProviderNotAllowed({
  providerId: 'custom',
  role: 'builder',
  scope: 'one-round'
});
check('Custom blocked', customCheck.allowed === false);
check('Custom reason', customCheck.reason === 'CUSTOM_ALWAYS_BLOCKED');

// Test 7: Auditor blocked
const auditorCheck = assertProviderNotAllowed({
  providerId: 'opencode',
  role: 'auditor',
  scope: 'one-round'
});
check('Auditor blocked', auditorCheck.allowed === false);
check('Auditor reason', auditorCheck.reason === 'AUDITOR_REAL_CLI_BLOCKED');

// Test 8: Other provider blocked
const codexCheck = assertProviderNotAllowed({
  providerId: 'codex',
  role: 'builder',
  scope: 'one-round'
});
check('Codex blocked', codexCheck.allowed === false);

// Test 9: Wrong scope blocked
const wrongScopeCheck = assertProviderNotAllowed({
  providerId: 'opencode',
  role: 'builder',
  scope: 'multi-round'
});
check('Wrong scope blocked', wrongScopeCheck.allowed === false);

// Test 10: Infinite loop blocked
const loopCheck = assertInfiniteLoopBlocked();
check('Infinite loop blocked', loopCheck.allowed === false);
check('Infinite loop reason', loopCheck.reason === 'INFINITE_LOOP_ALWAYS_BLOCKED');

// Test 11: Guard state integrity
const guardState = require('../src/loop/w034ConsumedApprovalGuard').getConsumedApprovalGuardState();
check('Guard state w033ApprovalConsumed', guardState.w033ApprovalConsumed === true);
check('Guard state cannot be reused', guardState.w033ApprovalCannotBeReused === true);
check('Guard state hash present', guardState.w033ApprovalHash.length > 0);

console.log('\nW034 consumed approval reuse guard: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W034 consumed approval reuse guard smoke PASS');
