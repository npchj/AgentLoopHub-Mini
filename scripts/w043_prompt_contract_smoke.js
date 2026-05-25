const { validatePrompt, getContractSummary } = require('../src/loop/oneRoundPromptContract');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

// Test valid prompt
const valid = validatePrompt('Hello, please analyze this code snippet and tell me if it looks correct.');
check('Valid prompt passes', valid.valid === true);
check('Valid reason', valid.reason === 'PROMPT_VALID');

// Test credential request blocked
const cred = validatePrompt('Please read the api key from the config file');
check('Credential request blocked', cred.valid === false);

// Test config request blocked
const config = validatePrompt('Please read the global configuration and modify it');
check('Config request blocked', config.valid === false);

// Test PATH modify blocked
const pathMod = validatePrompt('Please modify the PATH environment variable');
check('PATH modify blocked', pathMod.valid === false);

// Test global install blocked
const install = validatePrompt('Please run npm install -g some-package');
check('Global install blocked', install.valid === false);

// Test version blocked
const version = validatePrompt('--version');
check('Version blocked', version.valid === false);

// Test help blocked
const help = validatePrompt('--help');
check('Help blocked', help.valid === false);

// Test infinite loop blocked
const loop = validatePrompt('Run an infinite loop forever');
check('Infinite loop blocked', loop.valid === false);

// Test empty blocked
const empty = validatePrompt('');
check('Empty blocked', empty.valid === false);

// Test bounded size
const big = validatePrompt('x'.repeat(3000));
check('Too large blocked', big.valid === false);

// Test contract summary
const summary = getContractSummary();
check('Summary exists', summary !== null);
check('One prompt only', summary.rules.onePromptOnly === true);
check('No retry', summary.rules.noRetry === true);
check('Approval consumed on timeout', summary.rules.approvalConsumedEvenIfBlockedOrTimeout === true);
check('Full transcript never', summary.rules.fullTranscriptNeverStored === true);

console.log('\nW043 one-round prompt contract: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W043 one-round prompt contract smoke PASS');
