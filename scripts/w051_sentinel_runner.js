const { execSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const npmBinDir = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'npm')
  : path.join(os.homedir(), 'AppData', 'Roaming', 'npm');
const cmdPath = process.env.OPENCODE_CMD || path.join(npmBinDir, 'opencode.cmd');
const projectDir = process.cwd();
const SENTINEL = process.argv[2] || 'ALH_W051_BUILDER_OK';
const PROMPT = '只输出这一行: ' + SENTINEL;

console.log('Sentinel:', SENTINEL);

(async function runVerifiedPromptInvocation() {
  const providerDoctor = require('../src/loop/providerDoctor');
  const { normalizeProviderOutput } = require('../src/terminal/outputRenderer.cjs');
  const provider = { providerId: 'opencode', commandPath: cmdPath, supportsPromptMode: true };
  let result = null;
  let clean = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    result = await providerDoctor.invokePrompt(provider, PROMPT, {
      cwd: projectDir,
      timeoutMs: 120000,
      sentinel: SENTINEL
    });
    clean = normalizeProviderOutput('opencode', result.output || '').cleanOutput;
    if (clean.includes(SENTINEL)) break;
  }
  console.log('\n=== Verified prompt invocation ===');
  console.log('COMMAND:', result.command);
  console.log('EXIT:', result.exitCode);
  console.log('SENTINEL:', clean.includes(SENTINEL));
  console.log('RAW:', JSON.stringify((result.output || '').slice(-500)));
  console.log('CLEAN:', clean.slice(-500));
  process.exit(clean.includes(SENTINEL) ? 0 : 1);
})().catch(function(error) {
  console.error('FATAL:', error.message);
  process.exit(1);
});

if (false) {
// Test 1: execSync approach (waits for completion)
console.log('\n=== Attempt execSync ===');
try {
  const cmd = '"' + cmdPath + '" run --dir "' + projectDir + '" "' + PROMPT + '"';
  const result = execSync(cmd, { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 10*1024*1024 });
  const found = result.includes(SENTINEL);
  console.log('EXIT: 0');
  console.log('SENTINEL:', found);
  console.log('CLEAN:', result.replace(/[\x1b][[0-9;]*[a-zA-Z]/g, '').slice(-500));
  if (found) process.exit(0);
} catch (e) {
  console.log('execSync exit:', e.status);
  const out = (e.stdout || '').toString();
  console.log('SENTINEL in stdout:', out.includes(SENTINEL));
  console.log('CLEAN stdout:', out.replace(/[\x1b][[0-9;]*[a-zA-Z]/g, '').slice(-500));
}

// Test 2: spawn with pipe approach (monitor stdout for sentinel)
console.log('\n=== Attempt spawn+detect ===');
const child = spawn('cmd.exe', ['/d', '/c', cmdPath, 'run', '--dir', projectDir, PROMPT], {
  shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
  cwd: projectDir, env: Object.assign({}, process.env)
});

let output = '';
let sentinelFound = false;
const startTime = Date.now();

child.stdout.on('data', function(d) {
  output += d.toString();
  if (!sentinelFound && output.includes(SENTINEL)) {
    sentinelFound = true;
    console.log('SENTINEL FOUND at ' + (Date.now() - startTime) + 'ms');
    try { child.kill('SIGTERM'); } catch (_) {}
  }
});
child.stderr.on('data', function(d) { output += d.toString(); });

setTimeout(function() {
  if (!sentinelFound) { console.log('TIMEOUT 300s'); try { child.kill(); } catch (_) {} }
}, 300000);

child.on('close', function(code) {
  console.log('Exit:', code, 'Duration:', (Date.now()-startTime)+'ms', 'Sentinel:', sentinelFound);
  process.exit(sentinelFound ? 0 : 1);
});
}
