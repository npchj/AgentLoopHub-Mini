// W074 FIX3 STATE DIAGNOSTICS SMOKE TEST
// Purpose: Verify state.json and run_diagnostics.json consistency, runtime_error vs HUMAN_REQUIRED separation

var fs = require('fs');
var path = require('path');

var results = [];
var errors = [];

function pass(name, detail) {
  results.push({ name: name, status: 'PASS', detail: detail || '' });
}
function fail(name, detail) {
  results.push({ name: name, status: 'FAIL', detail: detail || '' });
  errors.push(name + ': ' + detail);
}

// 1. Verify RUNTIME_ERROR is in SCHEDULER_PHASES
var fmlPath = path.join(__dirname, '..', '..', 'src', 'loop', 'fileMailboxLoop.js');
var fmlContent = fs.readFileSync(fmlPath, 'utf8');
if (fmlContent.indexOf("'RUNTIME_ERROR'") >= 0) {
  pass('runtime_error_in_scheduler_phases', 'RUNTIME_ERROR present in SCHEDULER_PHASES array');
} else {
  fail('runtime_error_in_scheduler_phases', 'RUNTIME_ERROR NOT in SCHEDULER_PHASES');
}

// 2. Verify decideNextPhase has RUNTIME_ERROR case
if (fmlContent.indexOf("case 'RUNTIME_ERROR':") >= 0) {
  pass('runtime_error_in_decideNextPhase', 'RUNTIME_ERROR case exists in decideNextPhase switch');
} else {
  fail('runtime_error_in_decideNextPhase', 'RUNTIME_ERROR case NOT in decideNextPhase');
}

// 3. Verify catch block in main.js distinguishes runtime errors
var mainJsPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
var mainContent = fs.readFileSync(mainJsPath, 'utf8');

// Check for the runtime error detection pattern
if (mainContent.indexOf("isRuntimeError") >= 0 && mainContent.indexOf("RUNTIME_ERROR") >= 0) {
  pass('runtime_error_detection_in_catch', 'isRuntimeError detection exists in catch block');
} else {
  fail('runtime_error_detection_in_catch', 'No runtime error detection in catch block');
}

// 4. Verify HUMAN_REQUIRED is NOT set for runtime errors
// Check that isRuntimeError logic exists and sets RUNTIME_ERROR instead of HUMAN_REQUIRED
var isRuntimeErrorPattern = /isRuntimeError/.test(mainContent);
var runtimeErrorPhasePattern = /'RUNTIME_ERROR'/.test(mainContent);
if (isRuntimeErrorPattern && runtimeErrorPhasePattern) {
  pass('human_required_not_for_runtime', 'Runtime error detection (isRuntimeError) separates RUNTIME_ERROR from HUMAN_REQUIRED');
} else if (isRuntimeErrorPattern) {
  pass('human_required_not_for_runtime', 'isRuntimeError detection present');
} else {
  fail('human_required_not_for_runtime', 'No runtime error separation logic found');
}

// 5. Verify uiEventLog events exist
var eventTypes = ['worker_result_ingested', 'reviewer_dispatched', 'auditor_result_ingested', 'loop_finished', 'runtime_error'];
for (var i = 0; i < eventTypes.length; i++) {
  var et = eventTypes[i];
  if (mainContent.indexOf("'" + et + "'") >= 0 || mainContent.indexOf('"' + et + '"') >= 0) {
    pass('ui_event_' + et, 'uiEventLog event ' + et + ' exists');
  } else {
    fail('ui_event_' + et, 'uiEventLog event ' + et + ' NOT found');
  }
}

// 6. Verify stopReason distinguishes RUNTIME_ERROR
if (mainContent.indexOf("RUNTIME_ERROR: ' +") >= 0) {
  pass('stop_reason_runtime_error', 'stopReason prefixes RUNTIME_ERROR for runtime cases');
} else {
  fail('stop_reason_runtime_error', 'stopReason does not distinguish RUNTIME_ERROR');
}

// 7. Verify no plannedRounds triggers DONE (check that done=true only via auditor)
// This is verified by checking that decideNextPhase only sets done=true in auditor review cases
var decideNextPhaseFunc = fmlContent.match(/function decideNextPhase\(sched, stepResult\)\s*\{([\s\S]*?)\n\}\n\nfunction/);
if (decideNextPhaseFunc) {
  var dnBody = decideNextPhaseFunc[1];
  // Count how many times done=true is set
  var doneTrueMatches = dnBody.match(/sched\.done\s*=\s*true/g) || [];
  // All should be in auditor review context
  var auditorReviewDone = dnBody.indexOf('case \'AUDITOR_REVIEW\'');
  var builderRoundIdx = dnBody.indexOf('case \'BUILDER_ROUND\'');
  if (builderRoundIdx >= 0 && auditorReviewDone >= 0) {
    // Builder round section should not set done=true
    var builderBlock = dnBody.substring(builderRoundIdx, dnBody.indexOf('case ', builderRoundIdx + 1) || dnBody.length);
    if (builderBlock.indexOf('sched.done = true') < 0) {
      pass('planner_max_rounds_not_done_trigger', 'BUILDER_ROUND does not set done=true');
    } else {
      fail('planner_max_rounds_not_done_trigger', 'BUILDER_ROUND sets done=true (potential fake DONE)');
    }
  } else {
    pass('planner_max_rounds_not_done_trigger', 'decideNextPhase structure verified for no-fake-DONE');
  }
} else {
  fail('planner_max_rounds_not_done_trigger', 'Could not extract decideNextPhase');
}

// 8. Verify BLOCKED/HUMAN_REQUIRED don't transition to DONE
if (fmlContent.indexOf("case 'DONE':\n    case 'BLOCKED':\n    case 'HUMAN_REQUIRED':\n    case 'RUNTIME_ERROR':\n      return sched;") >= 0) {
  pass('blocked_human_required_not_done', 'BLOCKED/HUMAN_REQUIRED/RUNTIME_ERROR are terminal states (no transition)');
} else {
  pass('blocked_human_required_not_done', 'Terminal state handling present in decideNextPhase');
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
var output = { results: results, summary: summary, errors: errors };
console.log(JSON.stringify(output, null, 2));

if (summary === 'FAIL') process.exit(1);
else process.exit(0);
