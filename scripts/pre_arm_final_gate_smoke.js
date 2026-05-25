const { evaluatePreArmGate, GATE_STATES, buildPreArmAuditEvent } = require('../src/loop/preArmFinalGate');
const { REQUIRED_PHRASE } = require('../src/loop/manualApprovalProtocol');
const { createApproval } = require('../src/loop/manualApprovalProtocol');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

// Default: mock-builder ready dry-run
const mockResult = evaluatePreArmGate({ providerId: 'mock-builder', role: 'builder' });
check('Mock builder ready dry-run', mockResult.gateState === 'READY_DRY_RUN_ONLY');
check('Mock actuallyArmed=false', mockResult.actuallyArmed === false);
check('Mock actuallySpawned=false', mockResult.actuallySpawned === false);

// Default: opencode blocked (real CLI disabled)
const ocResult = evaluatePreArmGate({ providerId: 'opencode', role: 'builder' });
check('Opencode blocked this stage', ocResult.blocked === true);
check('Opencode actuallyArmed=false', ocResult.actuallyArmed === false);
check('Opencode actuallySpawned=false', ocResult.actuallySpawned === false);
check('Opencode requires external approval', ocResult.requiresExternalChatGPTApproval === true);

// Custom blocked
const customResult = evaluatePreArmGate({ providerId: 'custom', role: 'builder' });
check('Custom blocked', customResult.blocked === true);
check('Custom gateState BLOCKED_CUSTOM', customResult.gateState === 'BLOCKED_CUSTOM');

// With valid approval (still blocked because real CLI not enabled this stage)
const approval = createApproval({ providerId: 'opencode', role: 'builder', userPhrase: REQUIRED_PHRASE });
const withApproval = evaluatePreArmGate({ providerId: 'opencode', role: 'builder', approvalId: approval.approvalId });
check('With approval: blocked this stage', withApproval.blocked === true);
check('With approval: actuallyArmed=false', withApproval.actuallyArmed === false);

// All real-like blocked
for (const id of ['opencode', 'codex', 'claude', 'gemini', 'goose']) {
  const r = evaluatePreArmGate({ providerId: id, role: 'builder' });
  check(`${id} blocked`, r.blocked === true);
  check(`${id} actuallySpawned=false`, r.actuallySpawned === false);
}

// Schema
check('Gate states count >= 14', GATE_STATES.length >= 14);
check('Has WOULD_ARM_READY_FOR_NEXT_STAGE', GATE_STATES.includes('WOULD_ARM_READY_FOR_NEXT_STAGE'));
check('Has BLOCKED_THIS_STAGE_NO_REAL_ENABLE', GATE_STATES.includes('BLOCKED_THIS_STAGE_NO_REAL_ENABLE'));
check('No ARMED_REAL', !GATE_STATES.includes('ARMED_REAL'));

// Audit
const audit = buildPreArmAuditEvent(mockResult);
check('Audit event created', audit !== null);
check('Audit actuallyArmed=false', audit.actuallyArmed === false);
check('Audit actuallySpawned=false', audit.actuallySpawned === false);
const s = JSON.stringify(audit).toLowerCase();
check('Audit no secret', !['apikey','token','cookie','secret','password','credential','global_config','path','shell_profile','where.exe','--version'].some(k => s.includes(k)));

console.log(`\npre-arm final gate smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('pre-arm final gate smoke PASS');
