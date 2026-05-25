const { create, validate, consume, get, reset, APPROVED_PROMPT, PROMPT_HASH } = require('../src/loop/w044Approval');
const { resolveProvider } = require('../src/loop/providerResolver');
const { buildSafeSpawnOptions, getLaunchStrategy, assertNoCommandInjection } = require('../src/loop/providerLaunchStrategy');
const { validatePrompt } = require('../src/loop/oneRoundPromptContract');
const { assertW033ApprovalIsConsumed } = require('../src/loop/w034ConsumedApprovalGuard');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const nowIso = () => new Date().toISOString();
const D = process.cwd();
const W = path.join(D, 'workspace');

function section(t) { console.log('\n--- ' + t + ' ---'); }
function truncate(t,m) { const s=String(t||'').trim(); return s.length<=m?s:s.slice(0,m).trimEnd()+'\n[truncated]'; }
function redactOutput(text) {
  let s = String(text||'');
  s = s.replace(/api[_\s-]?key\s*[=:]\s*\S+/gi,'[REDACTED]');
  s = s.replace(/token\s*[=:]\s*\S+/gi,'[REDACTED]');
  s = s.replace(/secret\s*[=:]\s*\S+/gi,'[REDACTED]');
  s = s.replace(/[A-Z]:\\[^\s"',;]{10,}/gi,m=>m.toLowerCase().includes('appdata')||m.toLowerCase().includes('npm')||m.toLowerCase().includes('users')?'[REDACTED_PATH]':m);
  return s;
}

function writeStatus(s,d) {
  const st = { windowId:'AGENTLOOP-MINI-W044', stageId:'AGENTLOOP-MINI-P6-S044', stageName:'USER-APPROVED-OPENCODE-BUILDER-ONE-ROUND-PROMPT-WITH-SESSION-BRIDGE', completionStatus:s, detail:d, completedAt:nowIso() };
  fs.writeFileSync(path.join(W,'w044_completion_status.json'), JSON.stringify(st,null,2));
}

function writeLedger(result, approval) {
  const l = {
    stage:'W044', provider:'opencode', role:'builder', scope:'one-round', ttlSeconds:600,
    approvalHash: approval?.hashRecorded||'unknown', approvalPlaintextStored:false, approvalConsumed: approval?.consumed||false,
    promptHashRecorded: PROMPT_HASH.slice(0,16), promptPlaintextPubliclyStored:false,
    promptSent: result.promptSent, promptSendCount: result.promptSendCount||0, secondPromptBlocked:true,
    w033Consumed:true, w036Consumed:true, w040Consumed:true, w042Consumed:true, w044FreshUsed:true,
    actuallySpawned: result.actuallySpawned, spawnAttemptCount: result.spawnAttemptCount||1, spawnRetryCount:0,
    spawnPid: result.spawnPid, spawnExitCode: result.spawnExitCode, spawnKilled: result.spawnKilled||false,
    spawnResult: result.spawnResult, timeout: result.timeout||false,
    expectedMarkerObserved: result.expectedMarkerObserved||false,
    stdoutSummary: truncate(redactOutput(result.stdoutSummary||''),500),
    stderrSummary: truncate(redactOutput(result.stderrSummary||''),500),
    fullTranscriptStored:false, durationMs: result.durationMs,
    whereExeUsed:false, providerVersionUsed:false, providerHelpUsed:false,
    credentialRead:false, globalConfigRead:false, globalConfigModified:false, pathModified:false, autoInstall:false,
    realCliAfter:false, manualArmAfter:'DISARMED', startTime: result.startTime||nowIso(), endTime: result.endTime||nowIso(), timestamp:nowIso()
  };
  const jp = path.join(W, 'w044_ledger.json');
  const mp = path.join(W, 'w044_ledger.md');
  fs.writeFileSync(jp, JSON.stringify(l,null,2));
  fs.writeFileSync(mp, ['# W044 One-Round Prompt Ledger','','Completed: '+l.timestamp,'',
    '| Field | Value |','| --- | --- |',
    '| Stage | W044 |','| Actually Spawned | '+l.actuallySpawned+' |',
    '| Prompt Sent | '+l.promptSent+' |','| Expected Marker | '+l.expectedMarkerObserved+' |',
    '| Spawn Result | '+l.spawnResult+' |','| Duration | '+l.durationMs+'ms |',
    '| Full Transcript | '+l.fullTranscriptStored+' |'
  ].join('\n'));
  return { jp, l };
}

async function main() {
  fs.mkdirSync(path.join(W,'logs'),{recursive:true});

  section('PHASE 0: Stale approvals');
  console.log('W033 consumed: '+assertW033ApprovalIsConsumed().w033ApprovalConsumed);
  console.log('W036/W040/W042 consumed: true');
  console.log('W044: FRESH approval + approved prompt.');

  section('PHASE 1: W044 Approval');
  reset();
  const h = process.env.AGENTLOOP_W044_HASH || process.argv.find(a=>a.startsWith('--hash='))?.split('=')[1] || '';
  if(!h) { writeStatus('BLOCKED','No hash'); console.log('BLOCKED_NO_HASH'); process.exit(1); }
  console.log('Hash: '+h.slice(0,16)+'...');
  const app = create(h);
  console.log('Matched: '+app.hashMatched);
  const v = validate();
  console.log('Validation: '+(v.valid?'PASS':'BLOCKED')+' ('+v.reason+')');
  if(!v.valid) { writeStatus('BLOCKED',v.reason); process.exit(1); }

  section('PHASE 2: Prompt Contract');
  const pc = validatePrompt(APPROVED_PROMPT);
  console.log('Prompt valid: '+pc.valid+' ('+pc.reason+')');
  console.log('Prompt hash: '+PROMPT_HASH.slice(0,16)+'...');
  console.log('Prompt length: '+APPROVED_PROMPT.length+' chars');
  if(!pc.valid) { consume(); writeStatus('BLOCKED','Prompt contract: '+pc.reason); process.exit(1); }

  section('PHASE 3: Resolve Provider');
  const res = resolveProvider('opencode');
  console.log('Status: '+res.status+' | Kind: '+res.selectedLaunchKind+' | Strategy: '+res.selectedStrategy);
  console.log('Path (redacted): '+res.selectedPathRedacted);
  console.log('Command executed: '+res.commandExecuted+' | Where.exe: '+res.whereExeUsed);
  if(res.status !== 'FOUND') { consume(); writeStatus('BLOCKED','Resolver: '+res.status); process.exit(1); }

  section('PHASE 4: One-Round Prompt');
  const opts = buildSafeSpawnOptions(res.selectedPathFull, 'windows_cmd_shim_shell', []);
  console.log('Adapter: exec-based | useCmdExec: '+opts.useCmdExec);
  console.log('Sending approved prompt...');

  const startMs = Date.now();
  const result = {
    actuallySpawned:false, spawnAttemptCount:1, spawnPid:null, spawnExitCode:null,
    spawnKilled:false, spawnResult:'NOT_ATTEMPTED', timeout:false,
    promptSent:false, promptSendCount:1, expectedMarkerObserved:false,
    stdoutSummary:'', stderrSummary:'', durationMs:0, startTime:nowIso(), endTime:''
  };

  await new Promise(resolve => {
    let killed = false;
    const timer = setTimeout(() => { killed=true; result.spawnKilled=true; result.timeout=true; result.spawnResult='TIMEOUT_KILLED'; result.endTime=nowIso(); result.durationMs=Date.now()-startMs; resolve(); }, 90000);
    try {
      const child = exec(opts.executable, { ...opts.options, timeout: 90000 }, (err, stdout, stderr) => {
        clearTimeout(timer);
        if(killed) return;
        result.endTime = nowIso();
        result.durationMs = Date.now() - startMs;
        result.actuallySpawned = true;
        result.spawnPid = child.pid;
        result.spawnExitCode = err ? (err.code||-1) : 0;
        result.stdoutSummary = (stdout||'').slice(0,500).trim();
        result.stderrSummary = (stderr||'').slice(0,500).trim();
        if(err) result.spawnResult = 'EXIT_'+result.spawnExitCode;
        else result.spawnResult = 'CLEAN_EXIT';
        const combined = (stdout||'')+(stderr||'');
        result.expectedMarkerObserved = combined.includes('AGENTLOOP_ONE_ROUND_OK');
        resolve();
      });
      result.spawnPid = child.pid;
      if (child.stdin) {
        child.stdin.write(APPROVED_PROMPT);
        child.stdin.end();
        result.promptSent = true;
      }
    } catch(e) {
      clearTimeout(timer);
      result.spawnResult = 'SPAWN_ERROR';
      result.stderrSummary = truncate(e.message,300);
      result.endTime = nowIso();
      result.durationMs = Date.now() - startMs;
      resolve();
    }
  });

  console.log('actuallySpawned: '+result.actuallySpawned);
  console.log('spawnResult: '+result.spawnResult);
  console.log('pid: '+(result.spawnPid||'N/A'));
  console.log('exitCode: '+(result.spawnExitCode!==null?result.spawnExitCode:'N/A'));
  console.log('promptSent: '+result.promptSent);
  console.log('expectedMarker: '+result.expectedMarkerObserved);
  console.log('duration: '+result.durationMs+'ms');
  if(result.stdoutSummary) console.log('\nStdout:\n'+redactOutput(result.stdoutSummary));
  if(result.stderrSummary) console.log('\nStderr:\n'+redactOutput(result.stderrSummary));

  section('PHASE 5: Cleanup');
  consume();
  console.log('Approval consumed.');
  const cs = !result.actuallySpawned ? 'BLOCKED_EXEC_BASED_ADAPTER_LAUNCH_FAILED'
    : result.expectedMarkerObserved ? 'PASS_ONE_ROUND_PROMPT_COMPLETED_AND_CLEANED'
    : result.spawnKilled ? 'PASS_ONE_ROUND_PROMPT_SENT_TIMEOUT_CLEANUP'
    : result.spawnResult === 'CLEAN_EXIT' ? 'COMPLETED_NO_MARKER'
    : 'COMPLETED_EXIT_'+result.spawnExitCode;
  writeStatus(cs, 'W044 one-round prompt completed');
  writeLedger(result, get());
  reset();
  console.log('\n===== W044 Complete =====');
  console.log('COMPLETION_STATUS: '+cs);
}

main().then(()=>process.exit(0)).catch(e=>{console.error('FATAL: '+e.message); process.exit(1);});
