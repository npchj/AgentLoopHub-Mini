const fs = require('fs');
const path = require('path');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

const wp = path.join(process.cwd(), 'workspace');
const ledgerPath = path.join(wp, 'w040_ledger.json');
const statusPath = path.join(wp, 'w040_completion_status.json');

let ledger = null;
try { if (fs.existsSync(ledgerPath)) ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')); } catch(e) {}

check('W040 ledger exists', ledger !== null);

if (ledger) {
  const L = ledger;
  check('Stage is W040', L.stage === 'W040');
  check('Actually spawned true', L.actuallySpawned === true);
  check('Pid recorded', L.spawnPid !== null && L.spawnPid > 0);
  check('Exit code 1', L.spawnExitCode === 1);
  check('Duration > 0', L.durationMs > 0);
  check('Approval consumed', L.approvalConsumed === true);
  check('Approval plaintext false', L.approvalPlainTextStored === false);
  check('Spawn attempt 1', L.spawnAttemptCount === 1);
  check('Spawn retry 0', L.spawnRetryCount === 0);
  check('W033 consumed still', L.w033ApprovalRemainsConsumed === true);
  check('W036 consumed still', L.w036ApprovalRemainsConsumed === true);
  check('W040 fresh used', L.w040FreshApprovalUsed === true);
  check('Real CLI after false', L.realCliIntegrationEnabledAfter === false);
  check('Manual arm DISARMED', L.manualArmGateAfter === 'DISARMED');
  check('Where.exe false', L.whereExeUsed === false);
  check('Provider version false', L.providerVersionCommandUsed === false);
  check('Provider help false', L.providerHelpUsed === false);
  check('Credential read false', L.credentialRead === false);
  check('Global config read false', L.globalConfigRead === false);
  check('Config modified false', L.globalConfigModified === false);
  check('Path modified false', L.pathModified === false);
  check('Auto install false', L.autoInstallAttempted === false);
  check('Full transcript false', L.fullTranscriptStored === false);
  check('Resolver found', L.resolverStatus === 'FOUND');
  check('Path redacted %APPDATA%', L.resolverPathRedacted && L.resolverPathRedacted.includes('%APPDATA%'));
  check('No raw path in stderr summary', !(L.stderrSummary || '').includes('C:\\Users\\'));
  
  const ledgerStr = JSON.stringify(ledger).toLowerCase();
  check('No api key', !ledgerStr.includes('apikey'));
  check('No secret', !ledgerStr.includes('"secret"'));
  check('No token', !ledgerStr.includes('"token"'));
}

console.log('\nW041 W040 evidence verifier: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W041 W040 evidence verifier PASS');
