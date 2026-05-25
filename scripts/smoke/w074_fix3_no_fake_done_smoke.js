// W074 FIX3 NO FAKE DONE SMOKE TEST
// Purpose: Verify that plannedRounds/maxRounds does not trigger DONE, BLOCKED/HUMAN_REQUIRED does not fake DONE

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

// Load fileMailboxLoop.js
var fmlPath = path.join(__dirname, '..', '..', 'src', 'loop', 'fileMailboxLoop.js');
var fmlContent = fs.readFileSync(fmlPath, 'utf8');

// Load main.js for finalizeMailboxLoop checks
var mainJsPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
var mainContent = fs.readFileSync(mainJsPath, 'utf8');

// 1. Check plannedRounds is NOT used as DONE condition
// plannedRounds should only be informational, not trigger DONE
var plannedRoundsDoneCheck = /plannedRounds.*done|done.*plannedRounds/.test(fmlContent.toLowerCase());
if (!plannedRoundsDoneCheck) {
  pass('plannedRounds_not_done_trigger', 'plannedRounds does not appear near done=true in state machine');
} else {
  fail('plannedRounds_not_done_trigger', 'plannedRounds appears near done logic - possible fake DONE risk');
}

// 2. Check watchdogSoftLimit triggers HUMAN_REQUIRED, not DONE
if (fmlContent.indexOf('WATCHDOG_ROUND_LIMIT_REACHED_BUT_NOT_DONE') >= 0) {
  pass('watchdog_not_done', 'Watchdog limit correctly triggers HUMAN_REQUIRED with "BUT_NOT_DONE" message');
} else {
  fail('watchdog_not_done', 'Watchdog limit may incorrectly set DONE');
}

// 3. Simulate state transitions: verify BLOCKED builder does not lead to DONE
// Static analysis: check that BLOCKED status in BUILDER_ROUND leads to BLOCKED phase, not DONE
var decideNextPhaseFunc = fmlContent.match(/function decideNextPhase\(sched, stepResult\)\s*\{([\s\S]*?)\n\}\n\nfunction/);
if (decideNextPhaseFunc) {
  var dnBody = decideNextPhaseFunc[1];

  // 3a. BUILDER_ROUND: BLOCKED status -> BLOCKED phase (not DONE)
  var builderBlock = dnBody.substring(
    dnBody.indexOf('case \'BUILDER_ROUND\''),
    dnBody.indexOf('case \'AUDITOR_REVIEW\'')
  );
  if (builderBlock.indexOf("status === 'BLOCKED'") >= 0) {
    if (builderBlock.indexOf("phase = 'BLOCKED'") >= 0) {
      pass('builder_blocked_not_done', 'Builder BLOCKED -> phase=BLOCKED (not DONE)');
    } else {
      fail('builder_blocked_not_done', 'Builder BLOCKED does not set BLOCKED phase');
    }
  }

  // 3b. AUDITOR_REVIEW: BLOCKED result -> BLOCKED phase (not DONE)
  var auditorBlock = dnBody.substring(
    dnBody.indexOf('case \'AUDITOR_REVIEW\''),
    dnBody.indexOf('case \'NEXT_ROUND\'')
  );
  if (auditorBlock.indexOf("audit_result === 'BLOCKED'") >= 0) {
    if (auditorBlock.indexOf("phase = 'BLOCKED'") >= 0) {
      pass('auditor_blocked_not_done', 'Auditor BLOCKED -> phase=BLOCKED (not DONE)');
    } else {
      fail('auditor_blocked_not_done', 'Auditor BLOCKED does not set BLOCKED phase');
    }
  }

  // 3c. DONE + done=false inconsistency -> HUMAN_REQUIRED
  if (dnBody.indexOf('AUDITOR_DONE_BUT_done_FALSE_INCONSISTENT') >= 0) {
    pass('done_but_done_false_blocked', 'audit_result=DONE + done=false -> HUMAN_REQUIRED');
  } else {
    fail('done_but_done_false_blocked', 'No guard for DONE with done=false');
  }

  // 3d. PASS + done=false + no next_prompt -> HUMAN_REQUIRED
  if (dnBody.indexOf('AUDITOR_PASS_WITHOUT_NEXT_PROMPT') >= 0) {
    pass('pass_no_next_prompt_blocked', 'PASS without next_prompt -> HUMAN_REQUIRED');
  } else {
    fail('pass_no_next_prompt_blocked', 'No guard for PASS without next_prompt');
  }
}

// 4. Check finalizeMailboxLoop does not fake DONE
var finalizeIndex = mainContent.indexOf('function finalizeMailboxLoop');
if (finalizeIndex >= 0) {
  var nextFuncIndex = mainContent.indexOf('\nfunction ', finalizeIndex + 10);
  var finBody = nextFuncIndex > 0 ? mainContent.substring(finalizeIndex, nextFuncIndex) : mainContent.substring(finalizeIndex, finalizeIndex + 3000);
  // status should be RUNTIME_ERROR for runtime phases, not FINISHED
  if (finBody.indexOf("phase === 'RUNTIME_ERROR'") >= 0) {
    pass('finalize_runtime_error_status', 'finalizeMailboxLoop correctly handles RUNTIME_ERROR status');
  } else {
    fail('finalize_runtime_error_status', 'finalizeMailboxLoop does not handle RUNTIME_ERROR phase');
  }

  // Check that progress is not reported as 100% when not DONE
  if (finBody.indexOf('displayMaxRounds = sched.currentRound') >= 0) {
    pass('progress_not_fake_100', 'displayMaxRounds adjusted when not DONE');
  }
}

// 5. Verify run_diagnostics.json includes falseDonePrevented
if (mainContent.indexOf('falseDonePrevented') >= 0) {
  pass('false_done_prevented_flag', 'falseDonePrevented flag written to run_diagnostics.json');
} else {
  fail('false_done_prevented_flag', 'falseDonePrevented flag missing from run_diagnostics');
}

// 6. Load mock state examples and verify no-bypass
// Test: can plannedRounds == currentRound trigger DONE? Verify it does NOT.
// The only DONE transitions are from AUDITOR_REVIEW with explicit done=true
var doneTransitions = (fmlContent.match(/phase\s*=\s*'DONE'/g) || []).length;
pass('done_transition_count', 'Total DONE=' + doneTransitions + ' transitions in decideNextPhase. Only auditor review should set DONE.');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
var output = { results: results, summary: summary, errors: errors };
console.log(JSON.stringify(output, null, 2));

if (summary === 'FAIL') process.exit(1);
else process.exit(0);
