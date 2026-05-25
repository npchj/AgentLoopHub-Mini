const { createApproval, validateApproval, consumeApproval, revokeApproval, getApprovalSummary, buildApprovalAuditEvent, REQUIRED_PHRASE, hashPhrase } = require('../src/loop/manualApprovalProtocol');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log(`[PASS] ${l}`); p++; } else { console.error(`[FAIL] ${l}`); f++; } }

// Schema
const summary = getApprovalSummary();
check('Required phrase exists', summary.requiredPhrase.length > 0);
check('Phrase is redacted', summary.phraseRedacted !== summary.requiredPhrase);
check('Phrase is hashed (not plain)', summary.phraseRedacted.length > 0 && summary.phraseRedacted !== REQUIRED_PHRASE);
check('Dry run only', summary.dryRunOnly === true);
check('Actually armed false', summary.actuallyArmed === false);
check('Actually enabled false', summary.actuallyEnabledRealCli === false);

// Missing phrase blocked
const missingPhrase = createApproval({ providerId: 'opencode', role: 'builder', userPhrase: '' });
check('Missing phrase: approval created', missingPhrase !== null);
check('Missing phrase: not matched', missingPhrase.phraseMatched === false);
check('Missing phrase: not valid', missingPhrase.approvalValid === false);
check('Missing phrase: actuallyArmed=false', missingPhrase.actuallyArmed === false);
check('Missing phrase: actuallySpawned=false', missingPhrase.actuallySpawned === false);

// Wrong phrase blocked
const wrongPhrase = createApproval({ providerId: 'opencode', role: 'builder', userPhrase: 'wrong phrase' });
check('Wrong phrase: not matched', wrongPhrase.phraseMatched === false);
check('Wrong phrase: wouldArm=false', wrongPhrase.wouldArm === false);

// Correct phrase dry-run only
const correctPhrase = createApproval({ providerId: 'opencode', role: 'builder', userPhrase: REQUIRED_PHRASE });
check('Correct phrase: matched', correctPhrase.phraseMatched === true);
check('Correct phrase: wouldArm=true', correctPhrase.wouldArm === true);
check('Correct phrase: actuallyArmed=false', correctPhrase.actuallyArmed === false);
check('Correct phrase: actuallyEnabledRealCli=false', correctPhrase.actuallyEnabledRealCli === false);
check('Correct phrase: wouldSpawn=false', correctPhrase.wouldSpawn === false);
check('Correct phrase: actuallySpawned=false', correctPhrase.actuallySpawned === false);
check('Correct phrase: dryRunOnly=true', correctPhrase.dryRunOnly === true);

// Validation
const valid = validateApproval(correctPhrase.approvalId, { providerId: 'opencode', role: 'builder' });
check('Validate: valid', valid.valid);
check('Validate: wouldArm=true', valid.wouldArm === true);
check('Validate: actuallyArmed=false', valid.actuallyArmed === false);

// Provider mismatch
const providerMismatch = validateApproval(correctPhrase.approvalId, { providerId: 'codex', role: 'builder' });
check('Provider mismatch: blocked', !providerMismatch.valid);
check('Provider mismatch: reason', providerMismatch.reason === 'PROVIDER_MISMATCH');

// Role mismatch
const roleMismatch = validateApproval(correctPhrase.approvalId, { providerId: 'opencode', role: 'auditor' });
check('Role mismatch: blocked', !roleMismatch.valid);

// Consume
const consumed = consumeApproval(correctPhrase.approvalId);
check('Consumed', consumed !== null);
check('Consumed flag set', consumed.approvalConsumed === true);
const afterConsume = validateApproval(correctPhrase.approvalId, { providerId: 'opencode', role: 'builder' });
check('After consume: blocked', !afterConsume.valid);
check('After consume: reason', afterConsume.reason === 'APPROVAL_ALREADY_CONSUMED');

// Revoke
const revokeTest = createApproval({ providerId: 'codex', role: 'auditor', userPhrase: REQUIRED_PHRASE });
const revoked = revokeApproval(revokeTest.approvalId);
check('Revoked', revoked !== null);
check('Revoked flag set', revoked.approvalRevoked === true);
const afterRevoke = validateApproval(revokeTest.approvalId, { providerId: 'codex', role: 'auditor' });
check('After revoke: blocked', !afterRevoke.valid);

// Audit event
const evt = buildApprovalAuditEvent(correctPhrase);
check('Audit event created', evt !== null);
check('Audit: dryRunOnly=true', evt.dryRunOnly === true);
check('Audit: actuallyArmed=false', evt.actuallyArmed === false);
check('Audit: actuallyEnabledRealCli=false', evt.actuallyEnabledRealCli === false);
check('Audit: actuallySpawned=false', evt.actuallySpawned === false);
check('Audit: wouldSpawn=false', evt.wouldSpawn === false);
check('Audit: phrase redacted', evt.phraseRedacted !== REQUIRED_PHRASE);
check('Audit: no plain phrase', JSON.stringify(evt).indexOf(REQUIRED_PHRASE) === -1);
const sensitive = JSON.stringify(evt).toLowerCase();
check('Audit: no secret', !['apikey','token','cookie','secret','password','credential','global_config','path','shell_profile'].some(k => sensitive.includes(k)));

console.log(`\nmanual approval protocol smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1; else console.log('manual approval protocol smoke PASS');
