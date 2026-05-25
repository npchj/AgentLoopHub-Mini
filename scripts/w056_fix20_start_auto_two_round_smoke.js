const fs = require('fs');
const path = require('path');
const providerAdapter = require('../src/loop/providerAdapter');
const evidence = require('../src/loop/fix19TargetEvidence');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const targetDir = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix20_auto_two_round_target');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

function mockSession(role) {
  return { role, provider: 'mock', providerId: 'mock', mode: 'mock_session', cwd: targetDir };
}

async function invoke(role, roundId, decision) {
  const sentinel = role === 'supervisor'
    ? `SUPERVISOR_FIX19_ROUND_${roundId}_DECISION=${decision}`
    : `${role.toUpperCase()}_FIX19_ROUND_${roundId}_SENTINEL`;
  return providerAdapter.invokeRolePrompt(null, mockSession(role), 'w056 fix20 two-round smoke', {
    role,
    roundId,
    stageId: 'W056-FIX20-SMOKE',
    targetDir,
    cwd: targetDir,
    decision,
    sentinel
  });
}

(async () => {
  console.log('\n=== W056 FIX20 START AUTO TWO ROUND SMOKE ===\n');
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  check('Start button requests maxRounds=2', renderer.includes('api.loop.start({') && renderer.includes('maxRounds: 2'));
  check('startLoop has bounded two-round loop', main.includes('const roundsToRun = Math.max(1, Number(options.maxRounds || 2))') && main.includes('const maxAttempts = roundsToRun'));
  check('minRounds forces round1 CONTINUE before final', main.includes('minRounds: targetRound') && main.includes('supervisorDecisionFromOutput(supervisorOutput, auditorPacket.auditResult, roundId, minRounds)'));
  check('no real provider completion cannot become PASS', main.includes("deterministicFallbackUsed || !providerRealInvocation ? 'PARTIAL' : 'PASS'"));

  const r1b = await invoke('builder', 1, 'CONTINUE');
  const r1a = await invoke('auditor', 1, 'CONTINUE');
  const r1s = await invoke('supervisor', 1, 'CONTINUE');
  const r2b = await invoke('builder', 2, 'PASS');
  const r2a = await invoke('auditor', 2, 'PASS');
  const r2s = await invoke('supervisor', 2, 'PASS');
  const testResult = evidence.runTargetTests(targetDir);
  const required = evidence.hasRequiredFiles(targetDir);

  check('round 1 builder executed', r1b.ok && r1b.output.includes('BUILDER_FIX19_ROUND_1_SENTINEL'));
  check('round 1 auditor executed', r1a.ok && r1a.output.includes('AUDITOR_FIX19_ROUND_1_SENTINEL'));
  check('round 1 supervisor continues', r1s.ok && r1s.output.includes('SUPERVISOR_FIX19_ROUND_1_DECISION=CONTINUE'));
  check('round 2 builder executed', r2b.ok && r2b.output.includes('BUILDER_FIX19_ROUND_2_SENTINEL'));
  check('round 2 auditor executed', r2a.ok && r2a.output.includes('AUDITOR_FIX19_ROUND_2_SENTINEL'));
  check('round 2 supervisor passes in evidence path', r2s.ok && r2s.output.includes('SUPERVISOR_FIX19_ROUND_2_DECISION=PASS'));
  check('targetDir evidence files exist after two rounds', required.ok && required.missing.length === 0);
  check('node tests\\run_all_tests.js passes with cwd targetDir', testResult.passed && testResult.cwd === targetDir);

  console.log('\nTarget test output:\n' + testResult.stdout + testResult.stderr);
  console.log(`TOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
  if (failed > 0) process.exit(1);
})().catch((error) => {
  console.error(error && error.stack || error);
  process.exit(1);
});
