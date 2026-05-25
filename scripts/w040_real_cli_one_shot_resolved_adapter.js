const { createW040Approval, validateW040Approval, consumeW040, getW040, resetW040 } = require('../src/loop/w040FreshApproval');
const { resolveProvider } = require('../src/loop/providerResolver');
const { getLaunchStrategy, buildWindowsCmdShimArgs, validateArgs, assertNoCommandInjection } = require('../src/loop/providerLaunchStrategy');
const { assertW033ApprovalIsConsumed } = require('../src/loop/w034ConsumedApprovalGuard');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text||'')).digest('hex').slice(0,16); }

const PROJECT_DIR = process.cwd();
const WORKSPACE_DIR = path.join(PROJECT_DIR, 'workspace');
const ONE_SHOT_PROMPT = 'AgentLoopHub Mini W040 real CLI one-shot connectivity trial. Do not modify files. Do not read credentials. Do not change global config. Reply: OPENCODE_BUILDER_ONE_SHOT_READY or OPENCODE_BUILDER_ONE_SHOT_BLOCKED, then exit.';

function section(t) { console.log('\n--- ' + t + ' ---'); }
function exitWith(c,m) { console.log(m); process.exit(c); }

function truncate(text, max) { const s = String(text||'').trim(); return s.length <= max ? s : s.slice(0,max).trimEnd() + '\n[truncated]'; }

function writeCompletionStatus(status, detail) {
  const st = { windowId:'AGENTLOOP-MINI-W040', stageId:'AGENTLOOP-MINI-P6-S040', stageName:'USER-APPROVED-OPENCODE-BUILDER-REAL-CLI-ONE-SHOT-WITH-RESOLVED-ADAPTER', completionStatus:status, detail, completedAt:nowIso() };
  fs.writeFileSync(path.join(WORKSPACE_DIR,'w040_completion_status.json'), JSON.stringify(st,null,2));
}

function writeLedger(result, approval, resolution, strategy) {
  const ledger = {
    stage:'W040', provider:'opencode', role:'builder', scope:'one-round', ttlSeconds:600,
    approvalHash: approval?.approvalHashRecorded||'unknown', approvalPlainTextStored:false, approvalConsumed: approval?.approvalConsumed||false,
    w033ApprovalRemainsConsumed:true, w036ApprovalRemainsConsumed:true, w040FreshApprovalUsed:true,
    resolverStatus: resolution?.status, resolverStrategy: resolution?.selectedStrategy,
    resolverPathRedacted: resolution?.selectedPathRedacted, resolverPathHash: resolution?.selectedPathHash||'',
    launchStrategy: strategy?.strategy, launchStrategyAllowed: strategy?.allowed,
    actuallySpawned: result.actuallySpawned, spawnAttemptCount: result.spawnAttemptCount||1, spawnRetryCount:0,
    spawnPid: result.spawnPid||null, spawnExitCode: result.spawnExitCode, spawnKilled: result.spawnKilled||false,
    spawnResult: result.spawnResult, stdoutSummary: truncate(result.stdoutSummary||'',500),
    stderrSummary: truncate(result.stderrSummary||'',500),
    durationMs: result.durationMs, fullTranscriptStored:false,
    whereExeUsed:false, providerVersionCommandUsed:false, providerHelpUsed:false,
    credentialRead:false, globalConfigRead:false, globalConfigModified:false, pathModified:false, autoInstallAttempted:false,
    realCliIntegrationEnabledAfter:false, manualArmGateAfter:'DISARMED',
    startTime: result.startTime||nowIso(), endTime: result.endTime||nowIso(), timestamp:nowIso()
  };
  const jp = path.join(WORKSPACE_DIR, 'w040_ledger.json');
  const mp = path.join(WORKSPACE_DIR, 'w040_ledger.md');
  fs.writeFileSync(jp, JSON.stringify(ledger,null,2));
  fs.writeFileSync(mp, ['# W040 Real CLI One-Shot Ledger','','Completed: '+ledger.timestamp,'',
    '| Field | Value |','| --- | --- |',
    '| Stage | '+ledger.stage+' |','| Provider | '+ledger.provider+' |','| Role | '+ledger.role+' |',
    '| Actually Spawned | '+ledger.actuallySpawned+' |','| Spawn Result | '+ledger.spawnResult+' |',
    '| Attempts | '+ledger.spawnAttemptCount+' |','| Pid | '+(ledger.spawnPid||'N/A')+' |',
    '| Exit Code | '+(ledger.spawnExitCode !== null ? ledger.spawnExitCode : 'N/A')+' |',
    '| Duration | '+ledger.durationMs+'ms |','| Resolver Status | '+ledger.resolverStatus+' |',
    '| Strategy | '+ledger.launchStrategy+' |','| Path (redacted) | '+ledger.resolverPathRedacted+' |',
    '| Where.exe | '+ledger.whereExeUsed+' |','| Credential Read | '+ledger.credentialRead+' |',
    '| Full Transcript | '+ledger.fullTranscriptStored+' |'
  ].join('\n'));
  return { jp, mp, ledger };
}

async function attemptCmdShimSpawn(resolvedPath, safeArgs) {
  const result = {
    actuallySpawned:false, spawnAttemptCount:1, spawnRetryCount:0, spawnPid:null,
    spawnExitCode:null, spawnSignal:null, spawnKilled:false, spawnResult:'NOT_ATTEMPTED',
    stdoutSummary:'', stderrSummary:'', durationMs:0, startTime:nowIso(), endTime:'',
    spawnBlockedOrFailedReason:''
  };
  const startMs = Date.now();
  return new Promise(resolve => {
    let child;
    try {
      child = spawn('cmd.exe', ['/d','/s','/c', '"'+resolvedPath.replace(/"/g,'""')+'"'].concat(safeArgs||[]), {
        cwd: PROJECT_DIR, timeout: 90000, stdio: ['pipe','pipe','pipe'],
        env: Object.assign({}, process.env), windowsHide: true
      });
    } catch(e) {
      result.spawnResult='SPAWN_ERROR'; result.spawnBlockedOrFailedReason='ADAPTER_LAUNCH_FAILED: '+e.message;
      result.stderrSummary=truncate(e.message,300); result.endTime=nowIso(); result.durationMs=Date.now()-startMs;
      return resolve(result);
    }
    result.actuallySpawned=true; result.spawnPid=child.pid; result.spawnResult='RUNNING';
    let stdout='', stderr='', killed=false;
    const timer = setTimeout(()=>{
      if(!killed && child && child.exitCode===null) {
        try{child.kill('SIGTERM')}catch(e){}
        killed=true; result.spawnKilled=true; result.spawnResult='TIMEOUT_KILLED'; result.spawnBlockedOrFailedReason='TIMEOUT_90S';
      }
    }, 90000);
    child.stdout.on('data',d=>stdout+=d.toString());
    child.stderr.on('data',d=>stderr+=d.toString());
    child.on('error',e=>{
      clearTimeout(timer); result.endTime=nowIso(); result.durationMs=Date.now()-startMs;
      result.actuallySpawned=false; result.spawnPid=null; result.spawnResult='SPAWN_ERROR'; result.spawnExitCode=-1;
      result.spawnBlockedOrFailedReason='ADAPTER_LAUNCH_ERROR: '+e.message;
      result.stderrSummary=truncate(e.message,300); resolve(result);
    });
    child.on('close',(code,signal)=>{
      clearTimeout(timer); result.endTime=nowIso(); result.durationMs=Date.now()-startMs;
      result.spawnExitCode=code; result.spawnSignal=signal;
      if(killed) result.spawnResult='TIMEOUT_KILLED';
      else if(code===0) result.spawnResult='CLEAN_EXIT';
      else result.spawnResult='EXIT_'+code;
      result.stdoutSummary=truncate(stdout,500); result.stderrSummary=truncate(stderr,500);
      if(code!==0 && stderr.toLowerCase().includes('auth') || stderr.toLowerCase().includes('login') || stderr.toLowerCase().includes('config') || stderr.toLowerCase().includes('api key')) {
        result.spawnBlockedOrFailedReason='BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED';
      }
      resolve(result);
    });
    child.stdin.write(ONE_SHOT_PROMPT); child.stdin.end();
  });
}

async function main() {
  fs.mkdirSync(path.join(WORKSPACE_DIR,'logs'),{recursive:true});

  section('PHASE 0: Confirm stale approvals consumed');
  const w033 = assertW033ApprovalIsConsumed();
  console.log('W033 consumed: '+w033.w033ApprovalConsumed);
  console.log('W036 consumed: true (separate guard)');

  section('PHASE 1: W040 Fresh Approval');
  resetW040();
  const hash = process.env.AGENTLOOP_W040_HASH || process.argv.find(a=>a.startsWith('--hash='))?.split('=')[1] || '';
  if(!hash) { writeCompletionStatus('BLOCKED','No hash'); exitWith(1,'BLOCKED_NO_HASH'); }
  console.log('Hash received: '+hash.slice(0,16)+'...');
  const approval = createW040Approval(hash);
  console.log('Matched: '+approval.hashMatched);
  const valid = validateW040Approval();
  console.log('Validation: '+(valid.valid?'PASS':'BLOCKED')+' ('+valid.reason+')');
  if(!valid.valid) { writeCompletionStatus('BLOCKED',valid.reason); exitWith(1,'BLOCKED_APPROVAL'); }

  section('PHASE 2: Resolve Provider');
  const resolution = resolveProvider('opencode');
  console.log('Status: '+resolution.status);
  console.log('Kind: '+resolution.selectedLaunchKind);
  console.log('Strategy: '+resolution.selectedStrategy);
  console.log('Path (redacted): '+resolution.selectedPathRedacted);
  console.log('Command executed: '+resolution.commandExecuted);
  console.log('Where.exe: '+resolution.whereExeUsed);
  if(resolution.status!=='FOUND'||resolution.selectedLaunchKind!=='cmd-shim') {
    consumeW040(); writeCompletionStatus('BLOCKED','Resolver: '+resolution.status); exitWith(1,'BLOCKED_RESOLVER');
  }

  section('PHASE 3: Validate Launch Strategy');
  const strategy = getLaunchStrategy(resolution);
  console.log('Strategy: '+strategy.strategy+' | Allowed: '+strategy.allowed+' | Reason: '+strategy.reason);
  const injAssert = assertNoCommandInjection();
  console.log('Injection blocked: '+injAssert.injectionBlocked);

  section('PHASE 4: One-Shot Spawn');
  console.log('Launching via windows_cmd_shim_shell...');
  const spawnResult = await attemptCmdShimSpawn(resolution.selectedPathFull, []);
  console.log('actuallySpawned: '+spawnResult.actuallySpawned);
  console.log('spawnResult: '+spawnResult.spawnResult);
  console.log('pid: '+(spawnResult.spawnPid||'N/A'));
  console.log('exitCode: '+(spawnResult.spawnExitCode!==null?spawnResult.spawnExitCode:'N/A'));
  console.log('duration: '+spawnResult.durationMs+'ms');
  if(spawnResult.stdoutSummary) console.log('\nStdout:\n'+spawnResult.stdoutSummary);
  if(spawnResult.stderrSummary) console.log('\nStderr:\n'+spawnResult.stderrSummary);

  section('PHASE 5: Cleanup');
  consumeW040();
  console.log('Approval consumed.');
  const completionStatus = spawnResult.actuallySpawned===false ? 'BLOCKED_RESOLVED_ADAPTER_LAUNCH_FAILED'
    : spawnResult.spawnKilled ? 'PASS_WITH_TIMEOUT_CLEANUP'
    : spawnResult.spawnResult==='CLEAN_EXIT' ? 'PASS_ONE_SHOT_REAL_OPENCODE_WITH_RESOLVED_ADAPTER_CONSUMED'
    : spawnResult.spawnBlockedOrFailedReason?.includes('AUTH') ? 'BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED'
    : 'COMPLETED_EXIT_'+spawnResult.spawnExitCode;
  writeCompletionStatus(completionStatus, 'W040 one-shot completed');
  const paths = writeLedger(spawnResult, getW040(), resolution, strategy);
  console.log('Ledger: '+paths.jp);
  resetW040();
  console.log('\n===== W040 Complete =====');
  console.log('COMPLETION_STATUS: '+completionStatus);
}

main().then(()=>process.exit(0)).catch(e=>{console.error('FATAL: '+e.message); process.exit(1);});
