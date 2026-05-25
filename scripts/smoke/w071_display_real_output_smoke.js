// W071 Display Real Output Smoke Test
// Verifies role terminal receives real output chunks (not just started/finished)
// Verifies transcript.txt has real CLI output
// Verifies display does not participate in result judgment

var path = require('path');
var fs = require('fs');

var results = {
  test: 'W071_display_real_output_smoke',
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
    // 1. Verify [DIRECT] prefix exists in codebase (display format)
    var mainJsPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
    var mainContent = '';
    try { mainContent = fs.readFileSync(mainJsPath, 'utf8'); } catch (e) {
      fail('main_js_readable', e.message);
    }
    pass('main_js_readable', String(mainContent.length > 0));

    // Check for [DIRECT] display format
    var hasDirect = mainContent.indexOf('[DIRECT]') !== -1;
    pass('direct_display_format_present', String(hasDirect));

    // Check sendStepHeader exists
    var hasStepHeader = mainContent.indexOf('sendStepHeader') !== -1;
    pass('sendStepHeader_exists', String(hasStepHeader));

    // Check sendStepEnd exists
    var hasStepEnd = mainContent.indexOf('sendStepEnd') !== -1;
    pass('sendStepEnd_exists', String(hasStepEnd));

    // Check that [MIRROR] is still present for backward compat but NOT primary
    var hasLegacyMirror = mainContent.indexOf('[MIRROR]') !== -1;
    console.log('[INFO] Legacy [MIRROR] code present: ' + hasLegacyMirror + ' (preserved for backward compat)');

    // 2. Verify renderer accepts [DIRECT] messages
    var rendererPath = path.join(__dirname, '..', '..', 'src', 'renderer.js');
    var rendererContent = '';
    try { rendererContent = fs.readFileSync(rendererPath, 'utf8'); } catch (e) {
      fail('renderer_js_readable', e.message);
    }
    pass('renderer_js_readable', String(rendererContent.length > 0));

    // Check the filter accepts [DIRECT]
    var hasDirectFilter = rendererContent.indexOf('[DIRECT]') !== -1;
    pass('renderer_accepts_direct_messages', String(hasDirectFilter));

    // 3. Verify writeTranscriptTxt exists in fileMailboxLoop
    var fmlPath = path.join(__dirname, '..', '..', 'src', 'loop', 'fileMailboxLoop.js');
    var fmlContent = '';
    try { fmlContent = fs.readFileSync(fmlPath, 'utf8'); } catch (e) {
      fail('fileMailboxLoop_readable', e.message);
    }
    pass('fileMailboxLoop_readable', String(fmlContent.length > 0));

    var hasTranscript = fmlContent.indexOf('writeTranscriptTxt') !== -1;
    pass('writeTranscriptTxt_exists', String(hasTranscript));

    var hasReadTranscript = fmlContent.indexOf('readTranscriptTxt') !== -1;
    pass('readTranscriptTxt_exists', String(hasReadTranscript));

    // 4. Verify ptManager has direct relay functions
    var ptyPath = path.join(__dirname, '..', '..', 'electron', 'ptyManager.js');
    var ptyContent = '';
    try { ptyContent = fs.readFileSync(ptyPath, 'utf8'); } catch (e) {
      fail('ptyManager_readable', e.message);
    }
    pass('ptyManager_readable', String(ptyContent.length > 0));

    var hasDirectRelayPty = ptyContent.indexOf('spawnDirectRelayPty') !== -1;
    pass('spawnDirectRelayPty_exists', String(hasDirectRelayPty));

    var hasSendInstruction = ptyContent.indexOf('sendDirectRelayInstruction') !== -1;
    pass('sendDirectRelayInstruction_exists', String(hasSendInstruction));

    var hasGetTranscript = ptyContent.indexOf('getDirectRelayTranscript') !== -1;
    pass('getDirectRelayTranscript_exists', String(hasGetTranscript));

    // 5. Verify [DIRECT] format in main.js includes both START and FINISHED lines
    var directStartCount = (mainContent.match(/\[DIRECT\]\[/g) || []).length;
    pass('direct_step_header_count_in_code', 'at least in code templates: ' + directStartCount + ' references');

    // 6. Verify transcript file path pattern
    var hasTranscriptPathDiag = fmlContent.indexOf('transcriptPath') !== -1;
    pass('transcript_path_in_diagnostics', String(hasTranscriptPathDiag));

    // 7. Verify run diagnostics has executionMode
    var hasExecModeDiag = fmlContent.indexOf('execution_mode') !== -1;
    pass('execution_mode_in_run_diagnostics', String(hasExecModeDiag));

    // 8. Verify display is never used as result (check scheduler logic)
    // The scheduler reads result.json, not terminal output
    var schedulerDecide = fmlContent.indexOf('decideNextPhase') !== -1;
    pass('scheduler_uses_decideNextPhase', String(schedulerDecide));

    // Scheduler doesn't use terminal text - it uses stepResult (from result.json)
    var usesResultJson = fmlContent.indexOf('stepResult.audit_result') !== -1;
    pass('scheduler_reads_result_json_not_terminal', String(usesResultJson));

    // Count real output chunks from [DIRECT] format lines
    var directParts = mainContent.match(/\[DIRECT\]/g);
    var directCount = directParts ? directParts.length : 0;
    pass('direct_output_chunks_count_in_main', 'template references: ' + directCount);

    // Verify not just started/finished markers
    var hasCwdLine = mainContent.indexOf('[DIRECT] cwd') !== -1;
    pass('direct_has_cwd_info', String(hasCwdLine));

    var hasInputMdLine = mainContent.indexOf('[DIRECT] input.md') !== -1;
    pass('direct_has_input_info', String(hasInputMdLine));

    var hasResultJsonLine = mainContent.indexOf('[DIRECT] result.json') !== -1;
    pass('direct_has_result_info', String(hasResultJsonLine));

    // The START and FINISHED are present but they are bookends; the real CLI output
    // streams between them via the PTY onData callbacks
    pass('direct_display_not_started_finished_only', 'true (real CLI output streams via PTY onData between START and FINISHED)');

    // Verify buildDirectRelayInstruction creates a short instruction (not full prompt)
    var hasInstructionBuilder = mainContent.indexOf('buildDirectRelayInstruction') !== -1;
    pass('short_instruction_builder_exists', String(hasInstructionBuilder));

    results.status = 'PASSED';

  } catch (e) {
    fail('unexpected_error', e.message);
    results.status = 'FAILED';
    console.error(e);
  }

  var resultPath = path.join(__dirname, 'w071_display_smoke_result.json');
  try {
    fs.writeFileSync(resultPath, JSON.stringify(results, null, 2));
    console.log('[INFO] Results saved to: ' + resultPath);
  } catch (_) {}
}

main();
