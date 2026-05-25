const cliDiscovery = require('../src/cli/cliDiscovery');

let passed = 0, failed = 0;
function check(label, condition) { if (condition) { passed++; console.log('  PASS: ' + label); } else { failed++; console.error('  FAIL: ' + label); } }

console.log('\n=== w050_cli_discovery_smoke ===\n');

const r = cliDiscovery.resolveOpenCodeExecutable();
check('found = true', r.found);
check('resolvedPath non-empty', r.resolvedPath.length > 0);
check('commandKind = cmd', r.commandKind === 'cmd');
check('launchable = true', r.launchable);
check('versionCheckResult non-empty', r.versionCheckResult && r.versionCheckResult.length > 0);
check('spawnCommand = cmd.exe', r.spawnCommand === 'cmd.exe');
check('discoverySource defined', r.discoverySource.length > 0);
check('noGlobalPathMutation = true', r.noGlobalPathMutation);
check('noInstallAttempted = true', r.noInstallAttempted);
check('noCredentialRead = true', r.noCredentialRead);
check('noFullDiskScan = true', r.noFullDiskScan);
check('noGlobalConfigRead = true', r.noGlobalConfigRead);

const spawnOpts = cliDiscovery.buildSpawnOptionsForWindows(r);
check('buildSpawnOptionsForWindows returns valid options', spawnOpts !== null);
check('spawn command is cmd.exe for .cmd files', spawnOpts.command === 'cmd.exe');
check('spawn args include /d /s /c', spawnOpts.args[0] === '/d');

console.log(`\nDiagnostics:\n${r.diagnostics}`);

console.log(`\nRESULTS: ${passed} PASS, ${failed} FAIL`);
if (failed > 0) process.exitCode = 1;
