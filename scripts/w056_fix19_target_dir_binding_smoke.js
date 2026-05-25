const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const stateManager = fs.readFileSync(path.join(root, 'src', 'state', 'stateManager.js'), 'utf8');
const promptBuilder = fs.readFileSync(path.join(root, 'src', 'loop', 'promptBuilder.js'), 'utf8');
const helperSource = fs.readFileSync(path.join(root, 'src', 'loop', 'fix19TargetEvidence.js'), 'utf8');
const helper = require('../src/loop/fix19TargetEvidence');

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

console.log('\n=== W056 FIX19 TARGET DIR BINDING SMOKE ===\n');

const tempTarget = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix19_target_binding_smoke_target');
fs.mkdirSync(tempTarget, { recursive: true });
const missingTarget = path.join(root, 'workspace', 'runtime_acceptance', 'missing_fix19_target_dir');
const valid = helper.validateTargetDir(tempTarget);
const missing = helper.validateTargetDir(missingTarget);

check('renderer syncs UI project directory before loop', renderer.includes('function syncProjectDirBeforeLoop') && renderer.includes('project_directory: projectDir') && renderer.includes('target_dir: projectDir'));
check('Start passes exact UI projectDir to backend', /api\.loop\.start\(\{[\s\S]*projectDir:\s*projectDir[\s\S]*targetDir:\s*projectDir/.test(renderer));
check('Run One Round passes exact UI projectDir to backend', /api\.loop\.runOneRound\(\{[\s\S]*projectDir:\s*projectDir[\s\S]*targetDir:\s*projectDir/.test(renderer));
check('Continue passes exact UI projectDir to backend', /api\.loop\.resume\(\{[\s\S]*projectDir:\s*projectDir[\s\S]*targetDir:\s*projectDir/.test(renderer));
check('main resolves targetDir from IPC options before state fallback', main.includes('options.targetDir || options.projectDir || state.project_directory'));
check('main validates missing and writable targetDir', main.includes('validateTargetDir') && helperSource.includes('TARGET_DIR_NOT_FOUND') && helperSource.includes('TARGET_DIR_NOT_WRITABLE') && valid.ok && missing.reason === 'TARGET_DIR_NOT_FOUND');
check('main writes targetDir into loopState', main.includes('projectDir: resolvedTargetDir') && main.includes('targetDir: resolvedTargetDir'));
check('checkpoint records targetDir', main.includes('checkpoint_at') && main.includes('targetDir,') && main.includes('projectDir: targetDir'));
check('role sessions use targetDir cwd', main.includes('ensureLoopRoleSession(role, providerId, targetDir)') && main.includes('cwd,') && main.includes('targetDir: targetDirDisplay(targetDir)'));
check('provider invocation receives targetDir cwd', main.includes('cwd: targetDir || session.cwd || appRootDir()') && main.includes('targetDir,'));
check('role prompts include mandatory execution context header', promptBuilder.includes('AGENTLOOPHUB_ROLE_EXECUTION_CONTEXT') && promptBuilder.includes('mustUseTargetDir=true') && promptBuilder.includes('noClarification=true'));
check('no deterministic fallback to C:\\MINICS in src/electron code', !/C:\\\\MINICS|C:\\MINICS/.test(main + renderer + promptBuilder + stateManager));
check('workspace fix18 target is not hardcoded as loop target', !main.includes('w056_fix18_real_control_loop_project') && !renderer.includes('w056_fix18_real_control_loop_project'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
