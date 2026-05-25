const { buildSafeSpawnOptions, buildCmdShimSpawnArgsDescription, validateArgs, buildWindowsCmdShimArgs, assertNoCommandInjection } = require('../src/loop/providerLaunchStrategy');
const { resolveProvider } = require('../src/loop/providerResolver');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

// ====== PART A: Command construction tests ======

// Test 1: buildSafeSpawnOptions for cmd-shim
const opts1 = buildSafeSpawnOptions('C:\\Users\\Test\\AppData\\Roaming\\npm\\opencode.cmd', 'windows_cmd_shim_shell', []);
check('Cmd-shim uses exec approach', opts1.useCmdExec === true);
check('Cmd-shim executable is quoted path', opts1.executable.includes('opencode.cmd"'));
check('Cmd-shim has timeout option', opts1.options.timeout === 90000);

// Test 2: buildSafeSpawnOptions for direct_exe
const opts2 = buildSafeSpawnOptions('C:\\Program Files\\claude\\claude.exe', 'direct_exe', []);
check('Direct_exe uses shell:false', opts2.options.shell === false);
check('Direct_exe executable is provider path', opts2.executable.includes('claude.exe'));
check('Direct_exe no useCmdExec', !opts2.useCmdExec);

// Test 3: Path with spaces
const opts3 = buildSafeSpawnOptions('C:\\Program Files\\Some Provider\\tool.cmd', 'windows_cmd_shim_shell', []);
check('Path with spaces quoted', opts3.executable.startsWith('"') && opts3.executable.includes('Program Files'));

// Test 4: Args validation - clean
const clean = validateArgs(['-p', 'hello']);
check('Clean args valid', clean.valid === true);

// Test 5: Version blocked
const v = validateArgs(['--version']);
check('Version blocked', !v.valid);

// Test 6: Shell injection blocked
const inj = validateArgs(['test; rm -rf /']);
check('Shell injection blocked', !inj.valid);

// Test 7: Pipe blocked
const pipe = validateArgs(['test | cat']);
check('Pipe blocked', !pipe.valid);

// Test 8: Ampersand blocked
const amp = validateArgs(['test && whoami']);
check('Ampersand blocked', !amp.valid);

// Test 9: Backtick blocked
const bt = validateArgs(['test `id`']);
check('Backtick blocked', !bt.valid);

// Test 10: Dollar sign blocked
const dol = validateArgs(['test $HOME']);
check('Dollar sign blocked', !dol.valid);

// Test 11: Where blocked
const w = validateArgs(['where op encode']);
check('Where blocked', !w.valid);

// Test 12: Help blocked
const h = validateArgs(['--help']);
check('Help blocked', !h.valid);

// Test 13: Empty args valid
const empty = validateArgs([]);
check('Empty args valid', empty.valid === true);

// Test 14: buildWindowsCmdShimArgs
const shim = buildWindowsCmdShimArgs('C:\\Users\\Test\\npm\\tool.cmd', ['-p', 'test']);
check('Shim args cleaned', shim.safeArgs.length === 2);
check('Shim path preserved', shim.quotedPath.includes('tool.cmd'));

// Test 15: Injection assertion
const injAssert = assertNoCommandInjection();
check('Injection blocked', injAssert.injectionBlocked);
check('Version probes blocked', injAssert.versionProbesBlocked);
check('Where blocked', injAssert.whereBlocked);

// Test 16: buildCmdShimSpawnArgsDescription
const desc = buildCmdShimSpawnArgsDescription('C:\\Users\\Test\\AppData\\Roaming\\npm\\tool.cmd', []);
check('Description wrapper true', desc.wrapper === true);
check('Description path redacted', desc.pathRedacted.includes('...'));

// Test 17: Resolver still finds providers
const r = resolveProvider('opencode');
check('Resolver opencode status', r.status === 'FOUND' || r.status === 'NOT_FOUND');
check('Resolver no where.exe', r.whereExeUsed === false);
check('Resolver no command', r.commandExecuted === false);

// Test 18: Resolver path redacted
check('Resolver path redacted', !r.selectedPathRedacted.includes('Users\\'));

console.log('\nW041 cmd-shim construction smoke: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W041 cmd-shim construction smoke PASS');
