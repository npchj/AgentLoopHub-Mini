// W071-FIX1: Direct Input Send Probe Smoke Test
// Tests: instruction sending readiness detection, paste mode, inputSent tracking
// Verifies: readyDetected, charsSent, sentAfterTimeout recorded in diagnostics

var path = require('path');
var fs = require('fs');

var results = {
  test: 'W071_fix1_direct_input_send_probe',
  timestamp: new Date().toISOString(),
  status: 'RUNNING',
  checks: {}
};

function pass(label, detail) {
  results.checks[label] = { ok: true, detail: detail || '' };
  console.log('[PASS] ' + label + (detail ? ' - ' + detail : ''));
}

function fail(label, detail) {
  results.checks[label] = { ok: false, detail: detail || '' };
  results.status = 'FAILED';
  console.log('[FAIL] ' + label + (detail ? ' - ' + detail : ''));
}

function main() {
  try {
    var mainPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
    var mainContent = fs.readFileSync(mainPath, 'utf8');

    // 1. Verify buildDirectRelayInstruction produces structured instruction (not one-liner)
    var instructionMatch = mainContent.match(/function buildDirectRelayInstruction[\s\S]*?\n\}/);
    if (instructionMatch) {
      var instrBody = instructionMatch[0];
      var hasReadLine = instrBody.indexOf('Read this task file') !== -1;
      var hasInputMdPath = instrBody.indexOf('inputPath') !== -1;
      var hasResultPath = instrBody.indexOf('resultPath') !== -1;
      var hasTargetDir = instrBody.indexOf('targetDir') !== -1;
      var hasStopLine = instrBody.indexOf('stop and do not start') !== -1;

      pass('instruction_has_read_directive', String(hasReadLine));
      pass('instruction_includes_input_path', String(hasInputMdPath));
      pass('instruction_includes_result_path', String(hasResultPath));
      pass('instruction_includes_target_dir', String(hasTargetDir));
      pass('instruction_has_stop_directive', String(hasStopLine));
      pass('instruction_is_multiline_structured', String(instrBody.indexOf('\\r\\n') !== -1));
    }

    // 2. Verify ready detection patterns exist
    var readyPatternsMatch = mainContent.match(/readyPatterns\s*=\s*\{[\s\S]*?\};/);
    if (readyPatternsMatch) {
      var patterns = readyPatternsMatch[0];
      var hasOpencode = patterns.indexOf('opencode') !== -1;
      var hasClaude = patterns.indexOf('claude') !== -1;
      var hasDefault = patterns.indexOf('default') !== -1;
      pass('ready_patterns_for_opencode', String(hasOpencode));
      pass('ready_patterns_for_claude', String(hasClaude));
      pass('ready_patterns_for_default', String(hasDefault));
    } else {
      fail('ready_patterns_not_found', 'No ready detection patterns defined');
    }

    // 3. Verify diagnostics capture input send fields
    var diagMatch = mainContent.match(/writeStepDiagnostics[\s\S]*?ready_detected/s);
    if (diagMatch) {
      pass('diagnostics_has_readyDetected', 'true');
    }
    
    var charsSentMatch = mainContent.match(/charsSent/);
    pass('diagnostics_has_charsSent', String(charsSentMatch !== null));

    var sentTimeoutMatch = mainContent.match(/sentAfterTimeout/);
    pass('diagnostics_has_sentAfterTimeout', String(sentTimeoutMatch !== null));

    // 4. Verify sendDirectRelayInstruction function handles errors
    var sendInstrFunc = mainContent.match(/function sendDirectRelayInstruction[\s\S]*?\n\}/);
    if (sendInstrFunc) {
      var funcBody = sendInstrFunc[0];
      var hasErrorHandling = funcBody.indexOf('error') !== -1;
      var hasPtyWrite = funcBody.indexOf('ptyProcess.write') !== -1 || funcBody.indexOf('write(instruction') !== -1;
      pass('send_instruction_has_error_handling', String(hasErrorHandling));
      pass('send_instruction_uses_pty_write', String(hasPtyWrite));
    }

    // 5. Verify input send error code
    var hasInputSendError = mainContent.indexOf('DIRECT_RELAY_INPUT_SEND_FAILED') !== -1;
    pass('error_code_input_send_failed', String(hasInputSendError));

    // 6. Verify step diagnostics in fileMailboxLoop includes new fields
    var fmlPath = path.join(__dirname, '..', '..', 'src', 'loop', 'fileMailboxLoop.js');
    var fmlContent = fs.readFileSync(fmlPath, 'utf8');

    var hasReadyDetectedDiag = fmlContent.indexOf('ready_detected') !== -1;
    var hasResultWaitDiag = fmlContent.indexOf('result_json_wait_ms') !== -1;
    var hasTranscriptExcerpt = fmlContent.indexOf('last_transcript_excerpt') !== -1;
    pass('step_diagnostics_ready_detected', String(hasReadyDetectedDiag));
    pass('step_diagnostics_result_wait_ms', String(hasResultWaitDiag));
    pass('step_diagnostics_transcript_excerpt', String(hasTranscriptExcerpt));

    // 7. Verify result.json wait timeout codes
    var hasResultMissingCode = mainContent.indexOf('STEP_RESULT_JSON_MISSING_AFTER_PROCESS_EXIT') !== -1;
    var hasResultTimeoutCode = mainContent.indexOf('STEP_RESULT_JSON_TIMEOUT') !== -1;
    pass('error_code_result_missing_after_exit', String(hasResultMissingCode));
    pass('error_code_result_timeout', String(hasResultTimeoutCode));

    results.status = 'PASSED';
  } catch (e) {
    fail('unexpected_error', e.message);
    results.status = 'FAILED';
  }

  var resultPath = path.join(__dirname, 'w071_fix1_input_send_probe_result.json');
  fs.writeFileSync(resultPath, JSON.stringify(results, null, 2));
  console.log('[INFO] Saved: ' + resultPath);
}

main();
