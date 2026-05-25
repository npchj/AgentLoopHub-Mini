const { createW040Approval, validateW040Approval, consumeW040, resetW040, W040_EXPECTED_HASH } = require('../src/loop/w040FreshApproval');

let p=0,f=0; function check(l,c){if(c){console.log('[PASS] '+l);p++}else{console.error('[FAIL] '+l);f++}}

resetW040();
const bad = createW040Approval('000000');
check('Bad hash blocked', !bad.hashMatched);
check('Bad validation fails', !validateW040Approval().valid);

resetW040();
const good = createW040Approval(W040_EXPECTED_HASH);
check('Good hash matches', good.hashMatched);
check('Provider opencode', good.providerId==='opencode');
check('Role builder', good.role==='builder');
check('Scope one-round', good.scope==='one-round');
check('TTL 600', good.ttlSeconds===600);
check('Fresh W040 only', good.freshForW040Only);
check('Not W033/W036', good.notW033OrW036);
check('Custom blocked', good.customBlocked);
check('Infinite loop disabled', good.infiniteLoopDisabled);
check('Auditor blocked', good.auditorBlocked);
check('Plain text not stored', !good.approvalPlainTextStored);

check('Valid passes', validateW040Approval().valid);
consumeW040();
check('Consumed blocked', !validateW040Approval().valid);

const str = JSON.stringify(good).toLowerCase();
check('No full hash in output', !str.includes(W040_EXPECTED_HASH));
check('No apikey', !str.includes('apikey'));

console.log('\nW040 approval smoke: '+p+' passed, '+f+' failed');
if(f)process.exitCode=1; else console.log('W040 approval smoke PASS');
