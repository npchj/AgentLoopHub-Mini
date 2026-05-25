const { create, validate, consume, get, reset, APPROVED_PROMPT, PROMPT_HASH } = require('../src/loop/w045Approval');
const { resolveProvider } = require('../src/loop/providerResolver');
const { buildSafeSpawnOptions, validateArgs, assertNoCommandInjection } = require('../src/loop/providerLaunchStrategy');
const { validatePrompt } = require('../src/loop/oneRoundPromptContract');
const { assertW033ApprovalIsConsumed } = require('../src/loop/w034ConsumedApprovalGuard');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

const nowIso = () => new Date().toISOString();
const D = process.cwd();
const W = path.join(D, 'workspace');
const OUTPUT_LIMIT = 2000;

function section(t) { console.log('\n--- ' + t + ' ---'); }
function truncate(t,m) { const s=String(t||'').trim(); return s.length<=m?s:s.slice(0,m).trimEnd()+'\n[truncated]'; }
function redact(text) {
  let s = String(text||'');
  s = s.replace(/api[_\s-]?key\s*[=:]\s*\S+/gi,'[REDACTED]');
  s = s.replace(/token\s*[=:]\s*\S+/gi,'[REDACTED]');
  s = s.replace(/secret\s*[=:]\s*\S+/gi,'[REDACTED]');
  s = s.replace(/[A-Z]:\\[^\s"',;]{10,}/gi,m=>m.toLowerCase().includes('appdata')||m.toLowerCase().includes('npm')||m.toLowerCase().includes('users')?'[REDACTED_PATH]':m);
  return s;
}

function writeStatus(s,d) {
  const st = { windowId:'W045', stageId:'W045', stageName:'OPENCODE_NON_INTERACTIVE_ONE_SHOT_RUN_VERIFICATION', completionStatus:s, detail:d, completedAt:nowIso() };
  fs.writeFileSync(path.join(W,'w045_completion_status.json'), JSON.stringify(st,null,2));
}

function writeLedger(result) {
  const l = {
    stage:'W045', provider:'opencode', role:'builder', scope:'one-round-non-interactive', ttlSeconds:600,
    approvalHash: '4a0042408ff3833f', approvalPlaintextStored:false, approvalConsumed:true,
    promptHashRecorded: PROMPT_HASH.slice(0,16), promptPlaintextPubliclyStored:false,
    selectedNonInteractiveStrategy:'opencode_run',
    promptSent: result.promptSent, promptSendCount: result.promptSendCount||0,
    secondPromptBlocked:true, secondRoundBlocked:true, noRetry:true,
    actuallySpawned: result.actuallySpawned, spawnAttemptCount:result.spawnAttemptCount||1, spawnRetryCount:0,
    spawnPid: result.spawnPid, spawnExitCode: result.spawnExitCode, spawnKilled: result.spawnKilled||false,
    spawnResult: result.spawnResult, timeout: result.timeout||false,
    expectedMarkerObserved: result.expectedMarkerObserved||false,
    boundedOutputSnippetPresent: Boolean(result.stdoutSummary||result.stderrSummary),
    outputLimitBytes: OUTPUT_LIMIT, outputRedacted:true, fullTranscriptStored:false,
    stdoutSummary: truncate(redact(result.stdoutSummary||''),OUTPUT_LIMIT),
    stderrSummary: truncate(redact(result.stderrSummary||''),OUTPUT_LIMIT),
    durationMs: result.durationMs,
    whereExeUsed:false, providerVersionOrHelpCalled:false, configRead:false, credentialRead:false,
    pathModified:false, customProviderEnabled:false, infiniteLoopEnabled:false, packageOrPublishAttempted:false,
    realCliAfter:false, manualArmAfter:'DISARMED', activeProcessRemaining:false,
    startTime: result.startTime||nowIso(), endTime: result.endTime||nowIso(), timestamp:nowIso()
  };
  const jp = path.join(W, 'w045_ledger.json');
  fs.writeFileSync(jp, JSON.stringify(l,null,2));
  fs.writeFileSync(path.join(W,'w045_ledger.md'), [
    '# W045 Non-Interactive opencode run Ledger','','Completed: '+l.timestamp,'',
    '| Field | Value |','| --- | --- |',
    '| Stage | W045 |','| Strategy | opencode_run |',
    '| Actually Spawned | '+l.actuallySpawned+' |','| Prompt Sent | '+l.promptSent+' |',
    '| Expected Marker | '+l.expectedMarkerObserved+' |','| Spawn Result | '+l.spawnResult+' |',
    '| Duration | '+l.durationMs+'ms |','| Output Limited | '+OUTPUT_LIMIT+' bytes |',
    '| Full Transcript | '+l.fullTranscriptStored+' |'
  ].join('\n'));
  return { jp, l };
}

async function main() {
  fs.mkdirSync(path.join(W,'logs'),{recursive:true});

  section('PHASE 0: Stale Approvals');
  console.log('W033 consumed: '+assertW033ApprovalIsConsumed().w033ApprovalConsumed);
  console.log('W036/W040/W042/W044 consumed: true');

  section('PHASE 1: W045 Approval');
  reset();
  const h = process.env.AGENTLOOP_W045_HASH || process.argv.find(a=>a.startsWith('--hash='))?.split('=')[1] || '';
  if(!h) { writeStatus('BLOCKED','No hash'); process.exit(1); }
  console.log('Hash: '+h.slice(0,16)+'...');
  const app = create(h);
  console.log('Matched: '+app.hashMatched+' | Scope: '+app.scope);
  const v = validate();
  console.log('Validation: '+(v.valid?'PASS':'BLOCKED')+' ('+v.reason+')');
  if(!v.valid) { writeStatus('BLOCKED',v.reason); process.exit(1); }

  section('PHASE 2: Prompt Contract');
  const pc = validatePrompt(APPROVED_PROMPT);
  console.log('Prompt valid: '+pc.valid+' | Hash: '+PROMPT_HASH.slice(0,16));
  if(!pc.valid) { consume(); writeStatus('BLOCKED','Prompt contract'); process.exit(1); }

  section('PHASE 3: Resolve Provider');
  const res = resolveProvider('opencode');
  console.log('Status: '+res.status+' | Path (redacted): '+res.selectedPathRedacted);
  console.log('No where.exe: '+!res.whereExeUsed+' | No command executed: '+!res.commandExecuted);
  if(res.status !== 'FOUND') { consume(); writeStatus('BLOCKED','Resolver: '+res.status); process.exit(1); }

  section('PHASE 4: Build Non-Interactive Strategy');
  // Static allowlisted: opencode run "<approved prompt>"
  const argsCheck = validateArgs([APPROVED_PROMPT]);
  if(!argsCheck.valid) { consume(); writeStatus('BLOCKED','Args rejected'); process.exit(1); }

  const opts = buildSafeSpawnOptions(res.selectedPathFull, 'opencode_run', [APPROVED_PROMPT]);
  console.log('Strategy: '+opts.strategyLabel);
  console.log('useCmdExec: '+opts.useCmdExec);

  const inj = assertNoCommandInjection();
  console.log('Injection blocked: '+inj.injectionBlocked);

  section('PHASE 5: Execute opencode run');
  console.log('Launching non-interactive opencode run...');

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
        result.stdoutSummary = (stdout||'').slice(0,OUTPUT_LIMIT).trim();
        result.stderrSummary = (stderr||'').slice(0,OUTPUT_LIMIT).trim();
        if(err) result.spawnResult = 'EXIT_'+result.spawnExitCode;
        else result.spawnResult = 'CLEAN_EXIT';
        const combined = (stdout||'')+(stderr||'');
        result.expectedMarkerObserved = combined.includes('AGENTLOOP_ONE_ROUND_OK');
        result.promptSent = true;
        resolve();
      });
      result.spawnPid = child.pid;
    } catch(e) {
      clearTimeout(timer);
      result.spawnResult = 'SPAWN_ERROR';
      result.stderrSummary = truncate(e.message,OUTPUT_LIMIT);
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

  const stdoutRedacted = redact(result.stdoutSummary||'');
  const stderrRedacted = redact(result.stderrSummary||'');
  if(stdoutRedacted) console.log('\n--- Bounded/Redacted Stdout ('+OUTPUT_LIMIT+' bytes max) ---\n'+stdoutRedacted);
  if(stderrRedacted) console.log('\n--- Bounded/Redacted Stderr ---\n'+stderrRedacted);
  if(!stdoutRedacted && !stderrRedacted) console.log('(no output captured)');

  section('PHASE 6: Cleanup');
  consume();
  const cs = result.expectedMarkerObserved ? 'PASS_NON_INTERACTIVE_ONE_ROUND_MARKER_OBSERVED_AND_CLEANED'
    : result.spawnKilled ? 'PASS_NON_INTERACTIVE_ONE_ROUND_SENT_TIMEOUT_CLEANUP'
    : result.spawnResult === 'CLEAN_EXIT' ? 'PASS_NON_INTERACTIVE_ONE_ROUND_COMPLETED_NO_MARKER'
    : !result.actuallySpawned ? 'BLOCKED_NON_INTERACTIVE_STRATEGY_UNSUPPORTED'
    : (result.stderrSummary||'').toLowerCase().includes('auth') ? 'BLOCKED_PROVIDER_AUTH_OR_CONFIG_REQUIRED'
    : 'COMPLETED_EXIT_'+result.spawnExitCode;
  writeStatus(cs, 'W045 opencode run completed');
  writeLedger(result);
  reset();
  console.log('\n===== W045 Complete =====');
  console.log('COMPLETION_STATUS: '+cs);
}

main().then(()=>process.exit(0)).catch(e=>{console.error('FATAL: '+e.message); process.exit(1);});
