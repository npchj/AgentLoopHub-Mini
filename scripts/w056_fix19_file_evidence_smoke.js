const fs = require('fs');
const path = require('path');
const providerAdapter = require('../src/loop/providerAdapter');
const helper = require('../src/loop/fix19TargetEvidence');

const root = path.resolve(__dirname, '..');
const targetDir = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix19_file_evidence_target');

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
  return {
    role,
    provider: 'mock',
    providerId: 'mock',
    mode: 'mock_session',
    cwd: targetDir
  };
}

async function invoke(role, roundId, decision) {
  const sentinel = role === 'supervisor'
    ? `SUPERVISOR_FIX19_ROUND_${roundId}_DECISION=${decision || (roundId === 1 ? 'CONTINUE' : 'PASS')}`
    : `${role.toUpperCase()}_FIX19_ROUND_${roundId}_SENTINEL`;
  return providerAdapter.invokeRolePrompt(null, mockSession(role), 'fix19 targetDir evidence smoke', {
    role,
    roundId,
    stageId: 'W056-FIX19-SMOKE',
    targetDir,
    cwd: targetDir,
    decision: decision || (roundId === 1 ? 'CONTINUE' : 'PASS'),
    sentinel
  });
}

(async () => {
  console.log('\n=== W056 FIX19 FILE EVIDENCE SMOKE ===\n');
  fs.mkdirSync(targetDir, { recursive: true });

  const validation = helper.validateTargetDir(targetDir);
  check('targetDir is writable', validation.ok && validation.targetDir === targetDir);

  const round1Builder = await invoke('builder', 1);
  const round1Auditor = await invoke('auditor', 1);
  const round1Supervisor = await invoke('supervisor', 1, 'CONTINUE');
  const round2Builder = await invoke('builder', 2);
  const round2Auditor = await invoke('auditor', 2);
  const round2Supervisor = await invoke('supervisor', 2, 'PASS');

  const required = helper.hasRequiredFiles(targetDir);
  const testResult = helper.runTargetTests(targetDir);

  check('round 1 builder sentinel visible', round1Builder.output.includes('BUILDER_FIX19_ROUND_1_SENTINEL'));
  check('round 1 auditor sentinel visible', round1Auditor.output.includes('AUDITOR_FIX19_ROUND_1_SENTINEL'));
  check('round 1 supervisor continue visible', round1Supervisor.output.includes('SUPERVISOR_FIX19_ROUND_1_DECISION=CONTINUE'));
  check('round 2 builder sentinel visible', round2Builder.output.includes('BUILDER_FIX19_ROUND_2_SENTINEL'));
  check('round 2 auditor sentinel visible', round2Auditor.output.includes('AUDITOR_FIX19_ROUND_2_SENTINEL'));
  check('round 2 supervisor pass visible', round2Supervisor.output.includes('SUPERVISOR_FIX19_ROUND_2_DECISION=PASS'));
  check('agentloophub_evidence six files exist', required.ok && required.missing.length === 0);
  check('package.json exists in exact targetDir', fs.existsSync(path.join(targetDir, 'package.json')));
  check('src/normalizeTitle.js exists in exact targetDir', fs.existsSync(path.join(targetDir, 'src', 'normalizeTitle.js')));
  check('tests/run_all_tests.js exists in exact targetDir', fs.existsSync(path.join(targetDir, 'tests', 'run_all_tests.js')));
  check('README.md exists in exact targetDir', fs.existsSync(path.join(targetDir, 'README.md')));
  check('ROUND_LOG.md exists in exact targetDir', fs.existsSync(path.join(targetDir, 'ROUND_LOG.md')));
  check('node tests\\run_all_tests.js passes with cwd targetDir', testResult.passed && testResult.cwd === targetDir);
  check('ROUND_LOG records two-round decisions', fs.readFileSync(path.join(targetDir, 'ROUND_LOG.md'), 'utf8').includes('SUPERVISOR_FIX19_ROUND_2_DECISION=PASS'));

  console.log('\nTest command output:\n' + testResult.stdout + testResult.stderr);
  console.log(`TOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
  if (failed > 0) process.exit(1);
})().catch((error) => {
  console.error(error && error.stack || error);
  process.exit(1);
});
