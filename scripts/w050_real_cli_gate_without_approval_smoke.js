const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function sha256(t) { return crypto.createHash('sha256').update(String(t || '')).digest('hex'); }

const W050_PHRASE = '我明确批准 AgentLoopHub Mini 在 W050 阶段仅启动一次真实 CLI：provider=opencode，role=builder，scope=one-round，TTL=10分钟。不得启用 Custom，不得无限循环，不得读取凭证，不得修改全局配置。';
const VALID_HASH = sha256(W050_PHRASE);
const INVALID_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

let passed = 0;
let failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

const gate = require('../src/loop/w050RealCliSafetyGate');

console.log('\n=== real_cli_gate_without_approval_smoke ===\n');

// Reset
gate.resetW050Approval();
gate.resetW050ProcessState();

// Test 1: Without any approval, gate should block
let v = gate.validateW050Approval();
check('No approval: gate blocks', !v.valid && v.reason === 'BLOCKED_NO_APPROVAL_CREATED');
check('No approval: approvalDetected=false', !v.approvalDetected);

// Test 2: Create with invalid hash
gate.createW050Approval(INVALID_HASH);
v = gate.validateW050Approval();
check('Invalid hash: gate blocks', !v.valid && v.reason === 'BLOCKED_APPROVAL_HASH_MISMATCH');
check('Invalid hash: approvalDetected=false', !v.approvalDetected);

// Test 3: Create with valid hash
gate.resetW050Approval();
gate.createW050Approval(VALID_HASH);
v = gate.validateW050Approval();
check('Valid hash: gate passes', v.valid);
check('Valid hash: approvalDetected=true', v.approvalDetected);

// Test 4: Consume then validate (should block)
gate.consumeW050Approval();
v = gate.validateW050Approval();
check('Consumed approval: gate blocks', !v.valid && v.reason === 'BLOCKED_APPROVAL_ALREADY_CONSUMED');

// Test 5: Revoke
gate.resetW050Approval();
gate.createW050Approval(VALID_HASH);
gate.revokeW050Approval();
v = gate.validateW050Approval();
check('Revoked approval: gate blocks', !v.valid && v.reason === 'BLOCKED_APPROVAL_REVOKED');

// Test 6: isW050ApprovalArmed
gate.resetW050Approval();
gate.createW050Approval(VALID_HASH);
check('isArmed returns true with valid approval', gate.isW050ApprovalArmed());
gate.consumeW050Approval();
check('isArmed returns false after consume', !gate.isW050ApprovalArmed());

// Test 7: Process state tracking
gate.resetW050Approval();
gate.createW050Approval(VALID_HASH);
gate.setW050ProcessState({
  started: true, provider: 'opencode', role: 'builder',
  roundCount: 1, ttlSeconds: 600, exitCode: 0,
  processCleanedUp: true, outputToBuilderTerminal: true,
  outputToSupervisorTerminal: true, result: 'CLEAN_EXIT'
});
const ps = gate.getW050ProcessState();
check('Process state: processStarted=true', ps.processStarted);
check('Process state: credentialsRead=false', !ps.credentialsRead);
check('Process state: customProviderUsed=false', !ps.customProviderUsed);
check('Process state: infiniteLoopDetected=false', !ps.infiniteLoopDetected);
check('Process state: globalConfigModified=false', !ps.globalConfigModified);

// Test 8: Write ledger
gate.resetW050Approval();
gate.createW050Approval(VALID_HASH);
gate.setW050ProcessState({ started: true, result: 'CLEAN_EXIT' });
const wsDir = path.join(__dirname, '..', 'workspace');
const ledger = gate.writeW050Ledger(wsDir);
const ledgerExists = fs.existsSync(path.join(wsDir, 'w050_real_cli_ledger.json'));
const mdExists = fs.existsSync(path.join(wsDir, 'w050_real_cli_ledger.md'));
check('Ledger JSON written', ledgerExists);
check('Ledger MD written', mdExists);

// Test 9: Custom blocked
gate.resetW050Approval();
gate.createW050Approval(VALID_HASH);
const a = gate.getW050Approval();
check('Custom provider blocked in approval', a.customProviderBlocked);
check('Infinite loop disabled in approval', a.infiniteLoopDisabled);
check('Auditor real CLI blocked', a.auditorRealCliBlocked);

// Test 10: Only opencode+builder allowed
check('Provider is opencode', a.providerId === 'opencode');
check('Role is builder', a.role === 'builder');

// Clean up
gate.resetW050Approval();
gate.resetW050ProcessState();

console.log(`\n  RESULTS: ${passed} PASS, ${failed} FAIL`);
if (failed > 0) process.exitCode = 1;
