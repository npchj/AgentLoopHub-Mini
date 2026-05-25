const { buildSafeSpawnOptions } = require('../src/loop/providerLaunchStrategy');
const { spawn, exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const tmpDir = path.join(os.tmpdir(), 'agentloop_w041_fake_shim_test_' + Date.now());
fs.mkdirSync(tmpDir, { recursive: true });

const fakeCmdPath = path.join(tmpDir, 'fake_tool.cmd');
fs.writeFileSync(fakeCmdPath, '@echo off\r\necho FAKE_SHIM_OK\r\nexit /b 0\r\n');

async function runFakeShimTest() {
  // Test A: Fake .cmd via buildSafeSpawnOptions (the new adapter)
  console.log('\n--- Test A: Adapter buildSafeSpawnOptions ---');
  const opts = buildSafeSpawnOptions(fakeCmdPath, 'windows_cmd_shim_shell', []);
  check('A: has useCmdExec flag', opts.useCmdExec === true);
  check('A: executable is quoted path', opts.executable.startsWith('"') && opts.executable.endsWith('.cmd"'));

  const resultA = await new Promise(resolve => {
    exec(opts.executable, opts.options, (err, stdout, stderr) => {
      resolve({ code: err ? err.code || -1 : 0, out: stdout || '', err: stderr || '' });
    });
  });
  check('A: exit code 0', resultA.code === 0);
  check('A: marker output', resultA.out.includes('FAKE_SHIM_OK'));
  check('A: no stderr errors', !resultA.err.includes('cannot') && !resultA.err.includes('recognized'));

  // Test B: Fake .cmd with spaces in path (exec handles quoting)
  console.log('\n--- Test B: Fake .cmd with spaces ---');
  const spaceDir = path.join(tmpDir, 'path with spaces');
  fs.mkdirSync(spaceDir, { recursive: true });
  const spaceCmd = path.join(spaceDir, 'fake space tool.cmd');
  fs.writeFileSync(spaceCmd, '@echo off\r\necho SPACE_PATH_OK\r\nexit /b 0\r\n');

  const spaceOpts = buildSafeSpawnOptions(spaceCmd, 'windows_cmd_shim_shell', []);
  const resultB = await new Promise(resolve => {
    exec(spaceOpts.executable, spaceOpts.options, (err, stdout, stderr) => {
      resolve({ code: err ? err.code || -1 : 0, out: stdout || '', err: stderr || '' });
    });
  });
  check('B: spaces exit code 0', resultB.code === 0);
  check('B: spaces marker', resultB.out.includes('SPACE_PATH_OK'));
  check('B: no stderr errors', !resultB.err.includes('cannot'));

  // Test C: Old W040 approach (should fail)
  console.log('\n--- Test C: Old W040 approach (spawn cmd.exe without verbatim) ---');
  const oldResult = await new Promise(resolve => {
    const child = spawn('cmd.exe', ['/d', '/s', '/c', '"' + fakeCmdPath.replace(/"/g, '""') + '"'], {
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, timeout: 5000
    });
    let out = '', err = '';
    child.stdout.on('data', d => out += d.toString());
    child.stderr.on('data', d => err += d.toString());
    child.on('close', (code) => resolve({ code, out, err }));
    child.on('error', (e) => resolve({ code: -1, out: '', err: e.message }));
    setTimeout(() => { try { child.kill() } catch(e) {} }, 5000);
  });
  console.log('  Old approach exit: ' + oldResult.code + ' (non-zero expected for W040-like behavior)');

  // Test D: Direct exec works
  console.log('\n--- Test D: Direct exec ---');
  const resultD = await new Promise(resolve => {
    exec('"' + fakeCmdPath + '"', {timeout: 5000, windowsHide: true}, (err, stdout, stderr) => {
      resolve({ code: err ? err.code || -1 : 0, out: stdout || '', err: stderr || '' });
    });
  });
  check('D: direct exec exit 0', resultD.code === 0);
  check('D: direct exec marker', resultD.out.includes('FAKE_SHIM_OK'));

  console.log('\nW041 fake cmd-shim execution: ' + p + ' passed, ' + f + ' failed');
  if (f > 0) process.exitCode = 1; else console.log('W041 fake cmd-shim execution smoke PASS');
}

runFakeShimTest().then(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch(e) {}
}).catch(e => {
  console.error('Test error:', e.message);
  process.exitCode = 1;
});
