const { getLaunchStrategy, buildWindowsCmdShimArgs, validateArgs, assertNoCommandInjection } = require('../src/loop/providerLaunchStrategy');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

// Test 1: Mock allowed
const mockRes = { provider: 'mock', status: 'MOCK', selectedStrategy: 'mock', safeToLaunchAfterApproval: true };
const mockStrat = getLaunchStrategy(mockRes);
check('Mock allowed', mockStrat.allowed === true);
check('Mock strategy mock', mockStrat.strategy === 'mock');

// Test 2: Custom blocked
const customRes = { provider: 'custom', status: 'BLOCKED', selectedStrategy: 'blocked', safeToLaunchAfterApproval: false };
const customStrat = getLaunchStrategy(customRes);
check('Custom blocked', customStrat.allowed === false);
check('Custom reason', customStrat.reason === 'CUSTOM_ALWAYS_BLOCKED');

// Test 3: Not found
const notFound = { provider: 'opencode', status: 'NOT_FOUND', selectedStrategy: 'none', safeToLaunchAfterApproval: false };
const nfStrat = getLaunchStrategy(notFound);
check('Not found blocked', nfStrat.allowed === false);
check('Not found strategy', nfStrat.strategy === 'user_action_required');

// Test 4: Found but requires approval
const found = { provider: 'opencode', status: 'FOUND', selectedStrategy: 'windows_cmd_shim_shell', selectedLaunchKind: 'cmd-shim', safeToLaunchAfterApproval: true, requiresFreshApproval: true };
const foundStrat = getLaunchStrategy(found);
check('Found requires approval', foundStrat.allowed === false);
check('Reason requires approval', foundStrat.reason === 'LAUNCH_STRATEGY_READY_BUT_REQUIRES_APPROVAL');
check('Strategy preserved', foundStrat.strategy === 'windows_cmd_shim_shell');

// Test 5: Args validation - clean
const clean = validateArgs(['-p', 'hello world']);
check('Clean args valid', clean.valid === true);

// Test 6: Args validation - version blocked
const version = validateArgs(['--version']);
check('Version blocked', version.valid === false);
check('Version in blocked', version.blocked.length > 0);

// Test 7: Args validation - where blocked
const where = validateArgs(['where']);
check('Where blocked', where.valid === false);

// Test 8: Args validation - shell injection blocked
const injection = validateArgs(['test; rm -rf /']);
check('Shell injection blocked', injection.valid === false);

// Test 9: Args validation - pipe blocked
const pipe = validateArgs(['test | cat']);
check('Pipe blocked', pipe.valid === false);

// Test 10: Windows cmd shim args - safe path
const args = buildWindowsCmdShimArgs('C:\\Users\\test\\AppData\\Roaming\\npm\\opencode.cmd', ['-p', 'test']);
check('Shim args cleaned', args.safeArgs.length === 2);
check('Path preserved', args.quotedPath.includes('opencode.cmd'));

// Test 11: No command injection assertion
const injAssert = assertNoCommandInjection();
check('Injection blocked', injAssert.injectionBlocked === true);
check('Shell operators blocked', injAssert.shellOperatorsBlocked === true);
check('Version probes blocked', injAssert.versionProbesBlocked === true);

// Test 12: Unsafe not allowed
const unsafe = { provider: 'opencode', status: 'FOUND', selectedStrategy: 'direct_exe', safeToLaunchAfterApproval: false };
const unsafeStrat = getLaunchStrategy(unsafe);
check('Unsafe blocked', unsafeStrat.allowed === false);

console.log('\nW038 launch strategy smoke: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W038 launch strategy smoke PASS');
