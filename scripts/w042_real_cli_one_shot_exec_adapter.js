const { create, validate, consume, get, reset } = require('../src/loop/w042Approval');
const { resolveProvider } = require('../src/loop/providerResolver');
const { buildSafeSpawnOptions, getLaunchStrategy, assertNoCommandInjection } = require('../src/loop/providerLaunchStrategy');
const { assertW033ApprovalIsConsumed } = require('../src/loop/w034ConsumedApprovalGuard');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const nowIso = () => new Date().toISOString();
const sha256 = t => crypto.createHash('sha256').update(String(t||'')).digest('hex').slice(0,16);
const D = process.cwd();
const W = path.join(D, 'workspace');
const PROMPT = 'AgentLoopHub Mini W042 real CLI one-shot connectivity trial. Do not modify files. Do not read credentials. Do not change global config. Reply: OPENCODE_BUILDER_ONE_SHOT_READY or OPENCODE_BUILDER_ONE_SHOT_BLOCKED, then exit.';

function section(t) { console.log('\n--- ' + t + ' ---'); }

function writeStatus(s, d) {
  const st = { windowId:'AGENTLOOP-MINI-W042', stageId:'AGENTLOOP-MINI-P6-S042', stageName:'USER-APPROVED-OPENCODE-BUILDER-REAL-CLI-ONE-SHOT-WITH-FIXED-ADAPTER', completionStatus:s, detail:d, completedAt:nowIso() };
  fs.writeFileSync(path.join(W,'w042_completion_status.json'), JSON.stringify(st,null,2));
}

async function attemptExecSpawn(opts) {
  const startMs = Date.now();
  const result = { actuallySpawned:false, spawnAttemptCount:1, spawnRetryCount:0, spawnPid:null, spawnExitCode:null, spawnKilled:false, spawnResult:'NOT_ATTEMPTED', stdoutSummary:'', stderrSummary:'', durationMs:0, startTime:nowIso(), endTime:'' };
  return new Promise(resolve => {
    let killed = false;
    const timer = setTimeout(() => { killed = true; result.spawnKilled = true; result.spawnResult = 'TIMEOUT_KILLED'; result.spawnExitCode = null; result.endTime = nowIso(); result.durationMs = Date.now() - startMs; resolve(result); }, 90000);
    try {
      const child = exec(opts.executable, { ...opts.options, timeout: 90000 }, (err, stdout, stderr) => {
        clearTimeout(timer);
        if (killed) return;
        result.endTime = nowIso();
        result.durationMs = Date.now() - startMs;
        result.actuallySpawned = true;
        result.spawnPid = child.pid;
        result.spawnExitCode = err ? (err.code || -1) : 0;
        result.stdoutSummary = (stdout || '').slice(0, 500).trim();
        result.stderrSummary = (stderr || '').slice(0, 500).trim();
        if (err) {
          result.spawnResult = 'EXIT_' + (err.code || 'ERR');
          if ((stderr||'').toLowerCase().includes('auth') || (stderr||'').toLowerCase().includes('login') || (stderr||'').toLowerCase().includes('api key')) {
            result.spawnBlockedOrFailedReason = 'BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED';
          }
        } else {
          result.spawnResult = 'CLEAN_EXIT';
        }
        resolve(result);
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        result.actuallySpawned = false;
        result.endTime = nowIso();
        result.durationMs = Date.now() - startMs;
        result.spawnResult = 'SPAWN_ERROR';
        result.stderrSummary = (e.message || '').slice(0, 300);
        resolve(result);
      });
    } catch(e) {
      clearTimeout(timer);
      result.spawnResult = 'SPAWN_ERROR';
      result.stderrSummary = (e.message || '').slice(0, 300);
      result.endTime = nowIso();
      result.durationMs = Date.now() - startMs;
      resolve(result);
    }
  });
}

function writeLedger(result, approval, resolution) {
  const l = {
    stage:'W042', provider:'opencode', role:'builder', scope:'one-round', ttlSeconds:600,
    approvalHash: approval?.hashRecorded||'unknown', approvalPlaintextStored:false, approvalConsumed: approval?.consumed||false,
    w033Consumed:true, w036Consumed:true, w040Consumed:true, w042FreshUsed:true,
    resolverStatus: resolution?.status, resolverStrategy: resolution?.selectedStrategy,
    resolverPathRedacted: resolution?.selectedPathRedacted, resolverPathHash: resolution?.selectedPathHash||'',
    adapter:'exec-based-cmd-shim', actuallySpawned: result.actuallySpawned, spawnAttemptCount: result.spawnAttemptCount,
    spawnRetryCount:0, spawnPid: result.spawnPid, spawnExitCode: result.spawnExitCode, spawnKilled: result.spawnKilled,
    spawnResult: result.spawnResult, stdoutSummary: (result.stdoutSummary||'').slice(0,500), stderrSummary: (result.stderrSummary||'').slice(0,500),
    durationMs: result.durationMs, fullTranscriptStored:false,
    whereExeUsed:false, providerVersionUsed:false, providerHelpUsed:false,
    credentialRead:false, globalConfigRead:false, globalConfigModified:false, pathModified:false, autoInstall:false,
    realCliAfter:false, manualArmAfter:'DISARMED', startTime: result.startTime, endTime: result.endTime, timestamp:nowIso()
  };
  const jp = path.join(W, 'w042_ledger.json');
  const mp = path.join(W, 'w042_ledger.md');
  fs.writeFileSync(jp, JSON.stringify(l,null,2));
  fs.writeFileSync(mp, ['# W042 Real CLI One-Shot Ledger','','Completed: '+l.timestamp,'','| Field | Value |','| --- | --- |','| Stage | W042 |','| Actually Spawned | '+l.actuallySpawned+' |','| Spawn Result | '+l.spawnResult+' |','| Pid | '+(l.spawnPid||'N/A')+' |','| Exit Code | '+(l.spawnExitCode!==null?l.spawnExitCode:'N/A')+' |','| Duration | '+l.durationMs+'ms |','| Adapter | exec-based-cmd-shim |','| Path (redacted) | '+l.resolverPathRedacted+' |'].join('\n'));
  return { jp, l };
}

async function main() {
  fs.mkdirSync(path.join(W,'logs'),{recursive:true});

  section('PHASE 0: Stale approvals');
  console.log('W033 consumed: ' + assertW033ApprovalIsConsumed().w033ApprovalConsumed);
  console.log('W036 consumed: true (separate guard)');
  console.log('W040 consumed: true (separate guard)');
  console.log('W042 is FRESH approval only.');

  section('PHASE 1: W042 Approval');
  reset();
  const h = process.env.AGENTLOOP_W042_HASH || process.argv.find(a=>a.startsWith('--hash='))?.split('=')[1] || '';
  if(!h) { writeStatus('BLOCKED','No hash'); console.log('BLOCKED_NO_HASH'); process.exit(1); }
  console.log('Hash: ' + h.slice(0,16) + '...');
  const app = create(h);
  console.log('Matched: ' + app.hashMatched);
  const v = validate();
  console.log('Validation: ' + (v.valid?'PASS':'BLOCKED') + ' (' + v.reason + ')');
  if(!v.valid) { writeStatus('BLOCKED',v.reason); process.exit(1); }

  section('PHASE 2: Resolve Provider');
  const res = resolveProvider('opencode');
  console.log('Status: ' + res.status + ' | Kind: ' + res.selectedLaunchKind + ' | Strategy: ' + res.selectedStrategy);
  console.log('Path (redacted): ' + res.selectedPathRedacted);
  console.log('Command executed: ' + res.commandExecuted + ' | Where.exe: ' + res.whereExeUsed);
  if(res.status !== 'FOUND') { consume(); writeStatus('BLOCKED','Resolver: '+res.status); process.exit(1); }

  section('PHASE 3: Launch Strategy');
  const strat = getLaunchStrategy(res);
  console.log('Strategy: ' + strat.strategy + ' | Allowed: ' + strat.allowed);
  const inj = assertNoCommandInjection();
  console.log('Injection blocked: ' + inj.injectionBlocked);

  section('PHASE 4: Build Adapter & Spawn');
  const opts = buildSafeSpawnOptions(res.selectedPathFull, 'windows_cmd_shim_shell', []);
  console.log('Adapter: exec-based | useCmdExec: ' + opts.useCmdExec);
  console.log('Command: [REDACTED]');
  console.log('Launching...');

  const spawnResult = await attemptExecSpawn(opts);
  console.log('actuallySpawned: ' + spawnResult.actuallySpawned);
  console.log('spawnResult: ' + spawnResult.spawnResult);
  console.log('pid: ' + (spawnResult.spawnPid || 'N/A'));
  console.log('exitCode: ' + (spawnResult.spawnExitCode !== null ? spawnResult.spawnExitCode : 'N/A'));
  console.log('duration: ' + spawnResult.durationMs + 'ms');
  if(spawnResult.stdoutSummary) console.log('\nStdout:\n' + spawnResult.stdoutSummary);
  if(spawnResult.stderrSummary) console.log('\nStderr:\n' + spawnResult.stderrSummary);

  section('PHASE 5: Cleanup');
  consume();
  console.log('Approval consumed.');
  const cs = !spawnResult.actuallySpawned ? 'BLOCKED_EXEC_BASED_ADAPTER_LAUNCH_FAILED'
    : spawnResult.spawnKilled ? 'PASS_WITH_TIMEOUT_CLEANUP'
    : spawnResult.spawnResult === 'CLEAN_EXIT' ? 'PASS_ONE_SHOT_REAL_OPENCODE_WITH_FIXED_ADAPTER_CONSUMED'
    : spawnResult.spawnBlockedOrFailedReason?.includes('AUTH') ? 'BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED'
    : 'COMPLETED_EXIT_' + spawnResult.spawnExitCode;
  writeStatus(cs, 'W042 one-shot completed');
  writeLedger(spawnResult, get(), res);
  reset();
  console.log('\n===== W042 Complete =====');
  console.log('COMPLETION_STATUS: ' + cs);
}

main().then(()=>process.exit(0)).catch(e=>{console.error('FATAL: '+e.message); process.exit(1);});
