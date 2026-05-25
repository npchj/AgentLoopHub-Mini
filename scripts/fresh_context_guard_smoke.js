const { freshContextGuard, createSession, destroySession, getAllActiveSessions, assertFreshContextGuardDoesNotBypassForFullPermission } = require('../src/loop/sessionLifecycle');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) { console.log(`[PASS] ${label}`); passed++; }
  else { console.error(`[FAIL] ${label}`); failed++; }
}

// Clean state before test
for (const s of getAllActiveSessions()) { destroySession(s.sessionId); }

// Test 1: Fresh round allowed (no previous sessions)
const guard1 = freshContextGuard({ role: 'builder', roundId: 1, providerId: 'mock', contextId: 'ctx-1' });
check('Fresh round 1 builder allowed', guard1.allowed);
check('Reason is FRESH_CONTEXT_ALLOWED', guard1.reason === 'FRESH_CONTEXT_ALLOWED');

// Test 2: Create session, destroy, then new round should be allowed
const s2 = createSession({ role: 'builder', roundId: 1, providerId: 'mock' });
destroySession(s2.sessionId);
const guard2 = freshContextGuard({ role: 'builder', roundId: 2, providerId: 'mock', contextId: 'ctx-2' });
check('Round 2 allowed after Round 1 destroyed', guard2.allowed);
check('Previous sessions marked destroyed', guard2.previousSessionsMarkedDestroyedBeforeCreate);

// Test 3: Previous session NOT destroyed → blocked
for (const s of getAllActiveSessions()) { destroySession(s.sessionId); }
const s3 = createSession({ role: 'builder', roundId: 1, providerId: 'mock' });
const guard3 = freshContextGuard({ role: 'builder', roundId: 2, providerId: 'mock', contextId: 'ctx-3' });
check('Reused session blocked', !guard3.allowed);
check('Reason is PREVIOUS_SESSION_NOT_DESTROYED', guard3.reason === 'PREVIOUS_SESSION_NOT_DESTROYED');
destroySession(s3.sessionId);

// Test 4: Same round double-create blocked
for (const s of getAllActiveSessions()) { destroySession(s.sessionId); }
const s4 = createSession({ role: 'builder', roundId: 3, providerId: 'mock' });
const guard4 = freshContextGuard({ role: 'builder', roundId: 3, providerId: 'mock', contextId: 'ctx-4' });
check('Same round double create blocked', !guard4.allowed);
check('Reason is SESSION_ALREADY_EXISTS', guard4.reason === 'SESSION_ALREADY_EXISTS_FOR_THIS_ROLE_AND_ROUND');
destroySession(s4.sessionId);

// Test 5: Full permission assertion
const fpAssert = assertFreshContextGuardDoesNotBypassForFullPermission();
check('Full permission guard assertion allows', fpAssert.allowed);
check('Full permission does not bypass', fpAssert.reason === 'FULL_PERMISSION_DOES_NOT_BYPASS_FRESH_CONTEXT_GUARD');

// Test 6: Auditor independent of builder
for (const s of getAllActiveSessions()) { destroySession(s.sessionId); }
const s6b = createSession({ role: 'builder', roundId: 5, providerId: 'mock' });
const auditorGuard6 = freshContextGuard({ role: 'auditor', roundId: 6, providerId: 'mock', contextId: 'ctx-a6' });
check('Auditor not blocked by builder session', auditorGuard6.allowed);
destroySession(s6b.sessionId);

// Test 7: Clean state
for (const s of getAllActiveSessions()) { destroySession(s.sessionId); }
check('All sessions cleaned', getAllActiveSessions().length === 0);

console.log(`\nfresh context guard smoke: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
else console.log('fresh context guard smoke PASS');
