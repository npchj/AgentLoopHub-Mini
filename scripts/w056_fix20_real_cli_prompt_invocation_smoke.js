const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const providerDoctor = fs.readFileSync(path.join(root, 'src', 'loop', 'providerDoctor.js'), 'utf8');
const providerAdapter = fs.readFileSync(path.join(root, 'src', 'loop', 'providerAdapter.js'), 'utf8');
const promptBuilder = fs.readFileSync(path.join(root, 'src', 'loop', 'promptBuilder.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');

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

console.log('\n=== W056 FIX20 REAL CLI PROMPT INVOCATION SMOKE ===\n');

check('OpenCode prompt is passed as CLI argument, not shell command', providerDoctor.includes("args = ['run', '--format', 'json', '--dir', cwd, prompt]"));
check('Claude prompt invocation uses --print argument', providerDoctor.includes("args = ['--print', prompt]"));
check('Codex prompt invocation uses exec argument', providerDoctor.includes("args = ['exec', '--skip-git-repo-check', prompt]"));
check('Gemini prompt invocation uses --prompt argument', providerDoctor.includes("args = ['--prompt', prompt]"));
check('Goose prompt invocation uses run argument', providerDoctor.includes("args = ['run', prompt]"));
check('Aider prompt invocation uses message argument', providerDoctor.includes("args = ['--message', prompt]"));
check('non-mock provider route goes through providerDoctor.invokePrompt', providerAdapter.includes('return invokeRealPrompt(providerDoctor, session, inputText, options)'));
check('prompt header lives in prompt text only', promptBuilder.includes('AGENTLOOPHUB_ROLE_EXECUTION_CONTEXT') && !providerDoctor.includes('AGENTLOOPHUB_ROLE_EXECUTION_CONTEXT'));
check('cmd/bat shim quotes prompt args safely', providerDoctor.includes('args.map(quote).join') && providerDoctor.includes("spawn('powershell.exe'"));
check('prompt invocation cwd is targetDir', main.includes('cwd: targetDir || session.cwd || appRootDir()') && providerDoctor.includes('spawnCli(commandPath, args, { cwd })'));
check('unsupported invocation mode has explicit PARTIAL reason', main.includes('PARTIAL_PROVIDER_INVOCATION_MODE_UNSUPPORTED'));
check('timeout produces visible PARTIAL_PROVIDER_TIMEOUT', main.includes('PARTIAL_PROVIDER_TIMEOUT') && main.includes('[system] provider timeout: role=${role} phase=${phase} round=${roundId}'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
