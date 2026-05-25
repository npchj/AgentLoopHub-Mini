const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const wp = path.join(process.cwd(), 'workspace');
const ledgerPath = path.join(wp, 'w042_ledger.json');
const statusPath = path.join(wp, 'w042_completion_status.json');

let ledger = null;
try { if (fs.existsSync(ledgerPath)) ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')); } catch(e) {}

check('W042 ledger exists', ledger !== null);

if (ledger) {
  const L = ledger;
  check('Stage W042', L.stage === 'W042');
  check('Actually spawned true', L.actuallySpawned === true);
  check('Spawn result TIMEOUT_KILLED', L.spawnResult === 'TIMEOUT_KILLED');
  check('Duration 90s', L.durationMs >= 89000);
  check('Approval consumed', L.approvalConsumed === true);
  check('Approval plaintext false', L.approvalPlaintextStored === false);
  check('Spawn attempt 1', L.spawnAttemptCount === 1);
  check('Spawn retry 0', L.spawnRetryCount === 0);
  check('W033 consumed', L.w033Consumed === true);
  check('W036 consumed', L.w036Consumed === true);
  check('W040 consumed', L.w040Consumed === true);
  check('W042 fresh used', L.w042FreshUsed === true);
  check('Real CLI after false', L.realCliAfter === false);
  check('Manual arm DISARMED', L.manualArmAfter === 'DISARMED');
  check('Where.exe false', L.whereExeUsed === false);
  check('Provider version false', L.providerVersionUsed === false);
  check('Credential read false', L.credentialRead === false);
  check('Full transcript false', L.fullTranscriptStored === false);
  check('Adapter exec-based', L.adapter === 'exec-based-cmd-shim');
  check('Resolver found', L.resolverStatus === 'FOUND');
  check('Path redacted', L.resolverPathRedacted && L.resolverPathRedacted.includes('%APPDATA%'));

  const str = JSON.stringify(ledger).toLowerCase();
  check('No api key', !str.includes('apikey'));
  check('No raw user path', !str.includes('ssjy'));
}

if (fs.existsSync(statusPath)) {
  const st = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  check('Completion status timeout', st.completionStatus === 'PASS_WITH_TIMEOUT_CLEANUP');
}

console.log('\nW043 W042 evidence verifier: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W043 W042 evidence verifier PASS');
