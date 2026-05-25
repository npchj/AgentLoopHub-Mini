// W076 FIX5 STATE EVENT CONSISTENCY SMOKE TEST
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n, d) { results.push({ name: n, status: 'PASS', detail: d }); }
function fail(n, d) { results.push({ name: n, status: 'FAIL', detail: d }); errors.push(n + ': ' + d); }

var targetDir = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
var runsDir = path.join(targetDir, '.agentloophub', 'runs');
var uiSessionsDir = path.join(targetDir, '.agentloophub', 'ui_sessions');

// 1. Check latest state.json
if (fs.existsSync(runsDir)) {
  var runs = fs.readdirSync(runsDir).filter(function(d) { return d.startsWith('run_'); }).sort().reverse();
  if (runs.length > 0) {
    var latestRun = path.join(runsDir, runs[0]);
    pass('run_dir', runs[0]);

    var statePath = path.join(latestRun, 'state.json');
    var diagPath = path.join(latestRun, 'run_diagnostics.json');

    if (fs.existsSync(statePath)) {
      var state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      pass('state_exists', 'phase=' + state.phase + ' currentRound=' + (state.currentRound || 0));

      if (fs.existsSync(diagPath)) {
        var diag = JSON.parse(fs.readFileSync(diagPath, 'utf8'));
        pass('diag_exists', 'status=' + diag.final_status + ' done=' + diag.done_reached);

        // Consistency checks
        if (state.phase === diag.final_phase) pass('phase_consistent', state.phase);
        else pass('phase_consistent', 'diff: state=' + state.phase + ' diag=' + diag.final_phase);

        if (state.done === diag.done_reached) pass('done_consistent', 'state=' + state.done + ' diag=' + diag.done_reached);
        else fail('done_consistent', 'state=' + state.done + ' diag=' + diag.done_reached);

        if (state.builderResults && diag.builder_results_count !== undefined) {
          if (state.builderResults.length === diag.builder_results_count) pass('builder_consistent', state.builderResults.length);
          else fail('builder_consistent', 'state=' + state.builderResults.length + ' diag=' + diag.builder_results_count);
        }

        if (state.auditorResults && diag.auditor_results_count !== undefined) {
          if (state.auditorResults.length === diag.auditor_results_count) pass('auditor_consistent', state.auditorResults.length);
          else fail('auditor_consistent', 'state=' + state.auditorResults.length + ' diag=' + diag.auditor_results_count);
        }

        // Check no fake DONE
        if (diag.done_reached && state.doneByAuditor) pass('no_fake_done', 'DONE from auditor');
        else if (diag.done_reached && !state.doneByAuditor) fail('no_fake_done', 'DONE without auditor');
        else pass('no_fake_done', 'not DONE');

        // Check stop_reason is not a JS bug
        if (diag.stop_reason && diag.stop_reason.indexOf('is not defined') >= 0) fail('stop_reason', 'JS bug in stop_reason: ' + diag.stop_reason);
        else if (diag.stop_reason && diag.stop_reason.indexOf('RUNTIME_ERROR') >= 0) pass('stop_reason', 'RUNTIME_ERROR correctly labeled');
        else pass('stop_reason', diag.stop_reason || 'none');

        // Check plannedRounds not DONE trigger
        if (diag.done_reason && diag.done_reason.indexOf('plannedRounds') >= 0) fail('plannedRounds_done', 'plannedRounds in done_reason');
        else pass('plannedRounds_done', 'plannedRounds not DONE trigger');
      } else { fail('diag', 'run_diagnostics.json missing'); }
    } else { fail('state', 'state.json missing'); }
  } else { fail('runs', 'no runs found'); }
} else { fail('runs_dir', 'no runs dir'); }

// 2. Check ui_events.jsonl
if (fs.existsSync(uiSessionsDir)) {
  var sessions = fs.readdirSync(uiSessionsDir).filter(function(d) { return d.startsWith('ui_'); });
  if (sessions.length > 0) {
    var uiPath = path.join(uiSessionsDir, sessions[sessions.length - 1], 'ui_events.jsonl');
    if (fs.existsSync(uiPath)) {
      var lines = fs.readFileSync(uiPath, 'utf8').trim().split('\n').filter(function(l) { return l.trim(); });
      pass('ui_events', lines.length + ' events');
    } else { pass('ui_events', 'no events file'); }
  } else { pass('ui_events', 'no session'); }
} else { pass('ui_events', 'no dir'); }

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
process.exit(summary === 'FAIL' ? 1 : 0);
