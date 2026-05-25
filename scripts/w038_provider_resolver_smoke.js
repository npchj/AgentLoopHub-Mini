const { resolveProvider, resolveAllProviders, redactPath, SUPPORTED_PROVIDERS } = require('../src/loop/providerResolver');
const { assertNoBinaryExecutionForDetection } = require('../src/loop/providerLaunchStrategy');
const fs = require('fs');
const path = require('path');
const os = require('os');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

// Test 1: Mock always found
const mock = resolveProvider('mock');
check('Mock FOUND', mock.status === 'MOCK');
check('Mock strategy mock', mock.selectedStrategy === 'mock');
check('Mock no config read', mock.configRead === false);
check('Mock no command executed', mock.commandExecuted === false);

// Test 2: Custom always blocked
const custom = resolveProvider('custom');
check('Custom BLOCKED', custom.status === 'BLOCKED');
check('Custom strategy blocked', custom.selectedStrategy === 'blocked');
check('Custom not safe', custom.safeToLaunchAfterApproval === false);

// Test 3: Unsupported provider
const unknown = resolveProvider('nonexistent_provider_xyz');
check('Unknown UNSUPPORTED', unknown.status === 'UNSUPPORTED');

// Test 4: Resolve all providers
const all = resolveAllProviders();
check('All results exist', all !== null);
check('opencode in results', all.opencode !== undefined);
check('codex in results', all.codex !== undefined);
check('claude in results', all.claude !== undefined);
check('gemini in results', all.gemini !== undefined);
check('goose in results', all.goose !== undefined);
check('mock in results', all.mock !== undefined);
check('custom in results', all.custom !== undefined);

// Test 5: No binary execution
const binCheck = assertNoBinaryExecutionForDetection();
check('No binary executed', binCheck.binaryExecuted === false);
check('No where.exe', binCheck.whereExeUsed === false);
check('No --version', binCheck.providerVersionUsed === false);
check('FS checks only', binCheck.onlyFileSystemChecks === true);

// Test 6: No config/credential read in any resolution
for (const [name, r] of Object.entries(all)) {
  check(name + ' no config read', r.configRead === false);
  check(name + ' no credential read', r.credentialRead === false);
  check(name + ' no command executed', r.commandExecuted === false);
  check(name + ' no where.exe', r.whereExeUsed === false);
  check(name + ' no --version', r.providerVersionCommandUsed === false);
  check(name + ' no path modified', r.pathModified === false);
}

// Test 7: Path redaction
const testPath = 'C:\\Users\\test\\AppData\\Roaming\\npm\\opencode.cmd';
const redacted = redactPath(testPath);
check('Path redacted', redacted.includes('%APPDATA%'));
check('Path not raw', !redacted.includes('Users\\test'));

// Test 8: Resolver structure
const r = all.opencode;
check('Has candidatesCheckedCount', typeof r.candidatesCheckedCount === 'number');
check('Has resolvedAt', r.resolvedAt.length > 0);
check('Has selectedPathRedacted', typeof r.selectedPathRedacted === 'string');

// Test 9: No secrets in resolver output
const rStr = JSON.stringify(r).toLowerCase();
check('No api key', !rStr.includes('apikey'));
check('No token', !rStr.includes('"token"'));

console.log('\nW038 provider resolver smoke: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W038 provider resolver smoke PASS');
