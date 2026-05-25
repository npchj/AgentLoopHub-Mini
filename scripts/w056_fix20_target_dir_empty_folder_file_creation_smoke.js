const fs = require('fs');
const path = require('path');
const providerAdapter = require('../src/loop/providerAdapter');
const evidence = require('../src/loop/fix19TargetEvidence');

const root = path.resolve(__dirname, '..');
const defaultTargetDir = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix20_empty_folder_target');
const targetDir = path.resolve(process.env.FIX20_TARGET_DIR || defaultTargetDir);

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

function read(relativePath) {
  return fs.readFileSync(path.join(targetDir, relativePath), 'utf8');
}

function mockSession(role) {
  return { role, provider: 'mock', providerId: 'mock', mode: 'mock_session', cwd: targetDir };
}

async function invoke(role, roundId, decision) {
  return providerAdapter.invokeRolePrompt(null, mockSession(role), 'empty folder must not trigger clarification', {
    role,
    roundId,
    stageId: 'W056-FIX20-EMPTY-TARGET',
    targetDir,
    cwd: targetDir,
    decision,
    sentinel: role === 'supervisor'
      ? `SUPERVISOR_FIX19_ROUND_${roundId}_DECISION=${decision}`
      : `${role.toUpperCase()}_FIX19_ROUND_${roundId}_SENTINEL`
  });
}

(async () => {
  console.log('\n=== W056 FIX20 TARGET DIR EMPTY FOLDER FILE CREATION SMOKE ===\n');
  const runtimeAcceptanceRoot = path.join(root, 'workspace', 'runtime_acceptance') + path.sep;
  if (targetDir.startsWith(runtimeAcceptanceRoot)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });

  check('targetDir starts empty', fs.readdirSync(targetDir).length === 0);

  await invoke('builder', 1, 'CONTINUE');
  await invoke('auditor', 1, 'CONTINUE');
  await invoke('supervisor', 1, 'CONTINUE');
  await invoke('builder', 2, 'PASS');
  await invoke('auditor', 2, 'PASS');
  await invoke('supervisor', 2, 'PASS');

  const required = evidence.hasRequiredFiles(targetDir);
  const testResult = evidence.runTargetTests(targetDir);

  check('package.json created inside exact targetDir', fs.existsSync(path.join(targetDir, 'package.json')));
  check('src\\normalizeTitle.js created inside exact targetDir', fs.existsSync(path.join(targetDir, 'src', 'normalizeTitle.js')));
  check('tests\\run_all_tests.js created inside exact targetDir', fs.existsSync(path.join(targetDir, 'tests', 'run_all_tests.js')));
  check('README.md created inside exact targetDir', fs.existsSync(path.join(targetDir, 'README.md')));
  check('ROUND_LOG.md created inside exact targetDir', fs.existsSync(path.join(targetDir, 'ROUND_LOG.md')));
  check('six role evidence files exist', required.ok && required.missing.length === 0);
  check('builder evidence does not ask for clarification', !/could you clarify|what should i do|directory is empty/i.test(read(path.join('agentloophub_evidence', 'round1_builder.txt'))));
  check('tests pass from targetDir cwd', testResult.passed && testResult.cwd === targetDir);

  console.log('\nTarget test output:\n' + testResult.stdout + testResult.stderr);
  console.log(`TOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
  if (failed > 0) process.exit(1);
})().catch((error) => {
  console.error(error && error.stack || error);
  process.exit(1);
});
