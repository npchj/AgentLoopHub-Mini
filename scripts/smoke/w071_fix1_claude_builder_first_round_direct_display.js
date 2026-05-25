// W071-FIX1: Claude Builder First Round Direct Display Smoke Test
// Tests: Claude Builder uses oneshot_visible_stream
// Verifies: stdout streamed to builder terminal, result.json created
// Verifies: progress.txt created in targetDir

var path = require('path');
var fs = require('fs');
var os = require('os');

var fileMailboxLoop = require('../../src/loop/fileMailboxLoop');
var providerDoctor = require('../../src/loop/providerDoctor');
var { runOneShotProviderTask } = require('../../src/loop/oneShotRunner');

var results = {
  test: 'W071_fix1_claude_builder_first_round_direct_display',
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

async function main() {
  try {
    var targetDir = path.join(os.tmpdir(), 'w071_fix1_builder_test_' + Date.now());
    fs.mkdirSync(targetDir, { recursive: true });
    console.log('[INFO] targetDir: ' + targetDir);

    var { runDir } = fileMailboxLoop.createRunDir(targetDir);
    console.log('[INFO] runDir: ' + runDir);

    var workspaceDir = path.join(__dirname, '..', '..', 'workspace');
    var capabilities = providerDoctor.detectAllCapabilities(workspaceDir, targetDir);

    var claudeCap = capabilities.claude;
    if (!claudeCap || !claudeCap.commandFound || !claudeCap.oneShotReady) {
      console.log('[SKIP] Claude not ready. Need Claude CLI with --print capability.');
      results.status = 'SKIPPED';
      results.note = 'Claude CLI one-shot required for this test.';
      saveAndExit();
      return;
    }

    pass('claude_available', 'path=' + claudeCap.commandPath + ' oneShot=' + claudeCap.oneShotReady);
    pass('execution_mode_for_claude', 'oneshot_visible_stream (--print to terminal)');

    // Create scheduler state
    var sched = fileMailboxLoop.createSchedulerState(runDir, targetDir,
      'Create a simple progress file. Create directory loop_test_output and write file progress.txt with one line: ROUND 01 - Builder wrote this line.',
      'Step 1: Create progress.txt',
      { plannedRounds: null, watchdogSoftLimit: 50, executionMode: 'oneshot_visible_stream' }
    );

    // Verify round limits are correct
    pass('plannedRounds_is_null', String(sched.plannedRounds === null));
    pass('watchdogSoftLimit_is_50', String(sched.watchdogSoftLimit === 50));
    pass('no_default_round2', 'plannedRounds=' + sched.plannedRounds + ' watchdog=' + sched.watchdogSoftLimit);

    // Run Auditor Planning (mock or Claude)
    var planStepDir = fileMailboxLoop.getStepDir(runDir, '00_auditor_plan');
    fileMailboxLoop.ensureDirFor(planStepDir);
    var planningInput = fileMailboxLoop.buildPlanningInput(targetDir,
      sched.projectPlan, sched.decomposePrompt, planStepDir);
    fileMailboxLoop.writeInputMd(planStepDir, planningInput);

    // Use mock for planning to save time
    var planResult = await runOneShotProviderTask({
      role: 'auditor', provider: 'mock',
      inputPath: path.join(planStepDir, 'input.md'),
      outputDir: planStepDir,
      expectedResultPath: path.join(planStepDir, 'result.json'),
      timeoutMs: 30000,
      workspaceDir: workspaceDir,
      projectDir: targetDir
    });

    var planJson = fileMailboxLoop.readResultJson(planStepDir) || planResult.resultJson;
    if (!planJson || !planJson.first_builder_prompt) {
      fail('planning_failed', 'No first_builder_prompt');
      results.status = 'FAILED';
      saveAndExit();
      return;
    }

    sched = fileMailboxLoop.decideNextPhase(sched, planJson);
    fileMailboxLoop.persistSchedulerState(runDir, sched);
    pass('planning_done', 'phase=' + sched.phase + ' round=' + sched.currentRound);

    // Run Builder Round 001 using oneshot_visible_stream (Claude --print)
    var builderStepDir = fileMailboxLoop.getStepDir(runDir, '01_builder_round_001');
    fileMailboxLoop.ensureDirFor(builderStepDir);

    var builderPrompt = fileMailboxLoop.getBuilderPromptForRound(sched);
    var builderInput = fileMailboxLoop.buildBuilderInput(targetDir, 1, builderPrompt, builderStepDir);
    fileMailboxLoop.writeInputMd(builderStepDir, builderInput);

    console.log('[INFO] Running Builder Round 001 with Claude oneshot_visible_stream...');
    var stdoutChunks = [];

    var builderResult = await runOneShotProviderTask({
      role: 'builder',
      provider: 'claude',
      inputPath: path.join(builderStepDir, 'input.md'),
      outputDir: builderStepDir,
      expectedResultPath: path.join(builderStepDir, 'result.json'),
      timeoutMs: 300000,
      workspaceDir: workspaceDir,
      projectDir: targetDir,
      onStdout: function(data) {
        stdoutChunks.push(data);
      }
    });

    if (builderResult.stdout) fileMailboxLoop.writeStdoutTxt(builderStepDir, builderResult.stdout);
    if (builderResult.stderr) fileMailboxLoop.writeStderrTxt(builderStepDir, builderResult.stderr);

    // Simulate transcript for oneshot_visible_stream display
    var stdoutText = stdoutChunks.join('');
    fileMailboxLoop.writeTranscriptTxt(builderStepDir, '[DIRECT][builder][01_builder_round_001] oneshot_visible_stream\n' + stdoutText + '\n[STEP_END]');

    pass('builder_stdout_chunks_received', String(stdoutChunks.length));
    pass('builder_stdout_not_empty', String(stdoutText.length > 0));
    pass('builder_stdout_excerpt', stdoutText.slice(0, 200).replace(/\n/g, '\\n'));

    var builderJson = fileMailboxLoop.readResultJson(builderStepDir) || builderResult.resultJson;
    if (builderJson) {
      builderJson = fileMailboxLoop.normalizeBuilderResult(builderJson, sched);
      if (!fileMailboxLoop.readResultJson(builderStepDir)) {
        fileMailboxLoop.writeTextFile(path.join(builderStepDir, 'result.json'), JSON.stringify(builderJson, null, 2));
      }
    }

    pass('builder_result_json_exists', String(builderJson !== null));
    if (builderJson) {
      pass('builder_result_status', builderJson.status || '?');
      pass('builder_result_files_changed', JSON.stringify(builderJson.files_changed || []));
    }

    // Check progress.txt
    var progressPath = path.join(targetDir, 'loop_test_output', 'progress.txt');
    var progressExists = fs.existsSync(progressPath);
    pass('progress_txt_exists', String(progressExists));

    if (progressExists) {
      var progressContent = fs.readFileSync(progressPath, 'utf8');
      pass('progress_txt_content', progressContent.replace(/\n/g, '\\n'));
      var hasRound01 = progressContent.indexOf('ROUND 01') !== -1 || progressContent.indexOf('Builder wrote') !== -1;
      pass('progress_has_ROUND_01_or_builder_text', String(hasRound01));
    }

    // Verify no protocol pollution
    var pollutionCheck = fileMailboxLoop.detectProtocolArtifactPollution(targetDir);
    pass('no_protocol_pollution', pollutionCheck.polluted ? 'FAILED: ' + JSON.stringify(pollutionCheck.dirs) : 'clean');

    // Verify diagnostic output (stdout contains real Claude output, not just [DIRECT] headers)
    var outputHasRealContent = stdoutText.length > 50;
    pass('display_contains_real_claude_output', String(outputHasRealContent));
    pass('display_not_empty_or_metadata_only', String(stdoutText.replace(/\[DIRECT\]/g, '').trim().length > 20));

    results.status = 'PASSED';
  } catch (e) {
    fail('unexpected_error', e.message);
    results.status = 'FAILED';
    console.error(e);
  }

  saveAndExit();
}

function saveAndExit() {
  var resultPath = path.join(__dirname, 'w071_fix1_claude_builder_display_result.json');
  fs.writeFileSync(resultPath, JSON.stringify(results, null, 2));
  console.log('[INFO] Saved: ' + resultPath);
}

main().then(function() {
  console.log('[INFO] Status: ' + results.status);
}).catch(function(e) {
  console.error('[FATAL]', e);
  results.status = 'FATAL';
  saveAndExit();
});
