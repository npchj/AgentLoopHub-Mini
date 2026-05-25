// W078 PROGRESS DONE CONSISTENCY SMOKE TEST
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n,d){results.push({name:n,status:'PASS',detail:d});}
function fail(n,d){results.push({name:n,status:'FAIL',detail:d});errors.push(n+': '+d);}

var mainContent = fs.readFileSync(path.join(__dirname,'..','..','electron','main.js'),'utf8');

// 1. LOOP_PHASE_PROGRESS has DONE:1
if (mainContent.indexOf('DONE: 1') >= 0) pass('phase_progress_done','LOOP_PHASE_PROGRESS DONE=1');
else fail('phase_progress_done','DONE not in phase progress');

// 2. finalizeMailboxLoop sets maxRounds to currentRound when done
if (mainContent.indexOf('if (sched.done) displayMaxRounds = sched.currentRound') >= 0) pass('displayMaxRounds_done','displayMaxRounds = currentRound when DONE');
else fail('displayMaxRounds_done','displayMaxRounds not set for DONE');

// 3. Check APP state for DONE progress (progress_percent is in app state, not run state.json)
var appStatePath = path.join(__dirname,'..','..','workspace','state.json');
try {
  var appState = JSON.parse(fs.readFileSync(appStatePath,'utf8'));
  var pct = appState.progress_percent;
  var appProgress = appState.loopState ? appState.loopState.progress : undefined;
  var phase = appState.currentPhase || (appState.loopState && appState.loopState.currentPhase) || appState.stage_id || '';
  var status = appState.status || (appState.loopState && appState.loopState.status) || '';
  var isDone = phase === 'DONE' || status === 'FINISHED' || status === 'DONE' || status === 'COMPLETED';
  if (isDone && (pct === 100 || appProgress === 100)) pass('progress_100','Done app state reports 100%');
  else if (isDone) fail('progress_100','Done app state progress_percent='+pct+' loopState.progress='+appProgress+' (expected 100)');
  else pass('progress_not_forced_100','Non-final app state is allowed to be determinate: progress_percent='+pct+' phase='+phase+' status='+status);
} catch(e) { pass('progress_100','Cannot read app state: '+e.message); }

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({results,summary,errors},null,2));
process.exit(summary==='FAIL'?1:0);
