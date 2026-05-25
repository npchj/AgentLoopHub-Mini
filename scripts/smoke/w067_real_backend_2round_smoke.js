// W067-FIX6: Backend 2-round smoke test without GUI
// Directly calls W067 file mailbox loop functions with real providers.
// Auditor = Claude, Builder = OpenCode.
// targetDir = C:\MINICS\AGLH_FIX20_REAL_AUTO

const fs = require('fs');
const path = require('path');

const TARGET_DIR = 'C:\\MINICS\\AGLH_FIX20_REAL_AUTO';

const GOAL = [
  '在当前项目目录中创建 loop_test_output 文件夹和 progress.txt 文件。',
  '这是两轮任务，不要一次性写完。',
  '',
  '第一轮 Builder 只能写入：',
  'STEP 01 - Builder wrote this line.',
  '',
  '第二轮 Builder 才能追加：',
  'STEP 02 - Builder wrote this line.',
  '',
  'Auditor 每轮检查 progress.txt 是否存在、步骤是否正确、是否提前写多。',
  '当 progress.txt 同时包含 STEP 01 和 STEP 02，且没有提前一次性写完时，返回 DONE。'
].join('\n');

const MAX_ROUNDS = 2;
const AUDITOR_PROVIDER = 'claude';
const BUILDER_PROVIDER = 'claude';

// Load modules from the project
const projectRoot = path.resolve(__dirname, '..', '..');
const loopPath = path.join(projectRoot, 'src', 'loop');
const statePath = path.join(projectRoot, 'src', 'state');

const fileMailboxLoop = require(path.join(loopPath, 'fileMailboxLoop'));
const { runOneShotProviderTask } = require(path.join(loopPath, 'oneShotRunner'));
const fix19TargetEvidence = require(path.join(loopPath, 'fix19TargetEvidence'));

function log(msg) {
  const ts = new Date().toISOString().slice(11, 23);
  console.log(`[${ts}] ${msg}`);
}

function die(msg) {
  log('FATAL: ' + msg);
  process.exit(1);
}

async function main() {
  log('=== W067-FIX6 Backend 2-Round Smoke ===');
  log('Target: ' + TARGET_DIR);
  log('Auditor: ' + AUDITOR_PROVIDER);
  log('Builder: ' + BUILDER_PROVIDER);

  // Step 0: Clean and recreate targetDir
  try { fs.rmSync(TARGET_DIR, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }); } catch (e) {
    log('Warning: Could not fully remove targetDir: ' + e.message);
  }
  fs.mkdirSync(TARGET_DIR, { recursive: true });
  log('Created targetDir');

  // Validate
  var targetValidation = fix19TargetEvidence.validateTargetDir(TARGET_DIR);
  if (!targetValidation.ok) die('TARGET_DIR_INVALID: ' + targetValidation.reason);

  // Create run dir
  var { runDir, runName, runRoot } = fileMailboxLoop.createRunDir(TARGET_DIR);
  log('Run dir: ' + runDir);

  // Write user_goal.md
  fileMailboxLoop.writeTextFile(path.join(runDir, 'user_goal.md'), GOAL);

  // Create scheduler state
  var sched = fileMailboxLoop.createSchedulerState(runDir, TARGET_DIR, GOAL, '', MAX_ROUNDS);
  fileMailboxLoop.persistSchedulerState(runDir, sched);

  // ===== STEP 0: Auditor Planning =====
  sched.phase = 'PLANNING';
  fileMailboxLoop.persistSchedulerState(runDir, sched);

  var stepInfo = fileMailboxLoop.getNextStepInfo(sched);
  if (!stepInfo) die('NO_STEP_INFO_FOR_PLANNING');

  var stepDir = fileMailboxLoop.getStepDir(runDir, stepInfo.stepName);
  fileMailboxLoop.ensureDirFor(stepDir);

  var planningInput = fileMailboxLoop.buildPlanningInput(TARGET_DIR, GOAL, '', stepDir);
  fileMailboxLoop.writeInputMd(stepDir, planningInput);
  log('Planning input.md written: ' + path.join(stepDir, 'input.md'));

  // Run auditor planning
  log('Invoking auditor planning (Claude)...');
  var planResult = await runOneShotProviderTask({
    role: 'auditor',
    provider: AUDITOR_PROVIDER,
    inputPath: path.join(stepDir, 'input.md'),
    outputDir: stepDir,
    expectedResultPath: path.join(stepDir, 'result.json'),
    timeoutMs: 300000,
    projectDir: TARGET_DIR,
    onStdout: function(data) { process.stdout.write(data); },
    onStatus: function(msg) { log('  [status] ' + msg); }
  });

  // Write stdout/stderr
  if (planResult.stdout) fileMailboxLoop.writeStdoutTxt(stepDir, planResult.stdout);
  if (planResult.stderr) fileMailboxLoop.writeStderrTxt(stepDir, planResult.stderr);

  // Read result.json from disk (PRIMARY contract)
  var planResultJson = fileMailboxLoop.readResultJson(stepDir);
  if (!planResultJson && planResult.resultJson) {
    planResultJson = planResult.resultJson;
    fileMailboxLoop.writeTextFile(path.join(stepDir, 'result.json'), JSON.stringify(planResultJson, null, 2));
  }

  if (!planResultJson) {
    // Write diagnostics before failing
    fileMailboxLoop.writeStepDiagnostics(stepDir, buildDiag(planResult));
    log('ERROR: No result.json after planning. stdout: ' + (planResult.stdout || '').slice(0, 300));
    log('ERROR: stderr: ' + (planResult.stderr || '').slice(0, 300));
    log('ERROR: exitCode: ' + planResult.exitCode);
    log('ERROR: diagnostics written to: ' + path.join(stepDir, 'diagnostics.json'));
    sched.phase = 'BLOCKED';
    sched.blocked = true;
    sched.blockedReason = 'CLAUDE_RESULT_JSON_MISSING';
    fileMailboxLoop.persistSchedulerState(runDir, sched);
    writeFinalDiagnostics(runDir, sched);
    die('CLAUDE_RESULT_JSON_MISSING: No result.json found after planner ran');
  }

  // Write step diagnostics
  fileMailboxLoop.writeStepDiagnostics(stepDir, buildDiag(planResult));

  // Validate and feed to scheduler
  var planValidation = fileMailboxLoop.validateAuditorPlanResult(planResultJson || {});
  if (!planValidation.valid) {
    log('ERROR: Plan validation failed: ' + planValidation.reason);
    die('PLAN_RESULT_INVALID: ' + planValidation.reason);
  }

  sched = fileMailboxLoop.decideNextPhase(sched, planResultJson);
  fileMailboxLoop.persistSchedulerState(runDir, sched);

  log('Plan status: ' + planResultJson.status);
  log('Phase after planning: ' + sched.phase);

  if (sched.phase !== 'BUILDER_ROUND') {
    die('PLAN_DID_NOT_ADVANCE_TO_BUILDER: phase=' + sched.phase + ' reason=' + sched.blockedReason);
  }

  // ===== MAIN BUILDER-AUDITOR LOOP =====
  while (sched.phase !== 'DONE' && sched.phase !== 'BLOCKED' && sched.phase !== 'HUMAN_REQUIRED') {
    stepInfo = fileMailboxLoop.getNextStepInfo(sched);
    if (!stepInfo) break;

    var currentStepDir = fileMailboxLoop.getStepDir(runDir, stepInfo.stepName);
    fileMailboxLoop.ensureDirFor(currentStepDir);

    if (stepInfo.phase === 'builder_round') {
      // ---- BUILDER ROUND ----
      var builderPrompt = fileMailboxLoop.getBuilderPromptForRound(sched);
      var builderInput = fileMailboxLoop.buildBuilderInput(TARGET_DIR, sched.currentRound, builderPrompt, currentStepDir);
      fileMailboxLoop.writeInputMd(currentStepDir, builderInput);

      log('--- Builder Round ' + sched.currentRound + ' ---');
      log('Step: ' + stepInfo.stepName);
      log('Invoking builder (' + BUILDER_PROVIDER + ')...');

      var builderResult = await runOneShotProviderTask({
        role: 'builder',
        provider: BUILDER_PROVIDER,
        inputPath: path.join(currentStepDir, 'input.md'),
        outputDir: currentStepDir,
        expectedResultPath: path.join(currentStepDir, 'result.json'),
        timeoutMs: 300000,
        projectDir: TARGET_DIR,
        onStdout: function(data) { process.stdout.write('  [builder] ' + data.slice(0, 200) + '\n'); },
        onStatus: function(msg) { log('  [status] ' + msg); }
      });

      if (builderResult.stdout) fileMailboxLoop.writeStdoutTxt(currentStepDir, builderResult.stdout);
      if (builderResult.stderr) fileMailboxLoop.writeStderrTxt(currentStepDir, builderResult.stderr);

      var builderResultJson = fileMailboxLoop.readResultJson(currentStepDir) || builderResult.resultJson;
      if (builderResultJson) {
        builderResultJson = fileMailboxLoop.normalizeBuilderResult(builderResultJson, sched);
        fileMailboxLoop.writeTextFile(path.join(currentStepDir, 'result.json'), JSON.stringify(builderResultJson, null, 2));
      }
      if (!builderResultJson && builderResult.resultJson) {
        builderResultJson = fileMailboxLoop.normalizeBuilderResult(builderResult.resultJson, sched);
        fileMailboxLoop.writeTextFile(path.join(currentStepDir, 'result.json'), JSON.stringify(builderResultJson, null, 2));
      }

      fileMailboxLoop.writeStepDiagnostics(currentStepDir, buildDiag(builderResult));

      if (!builderResultJson) {
        log('ERROR: Builder round ' + sched.currentRound + ' produced no valid result.json');
        log('  stdout: ' + (builderResult.stdout || '').slice(0, 300));
        log('  stderr: ' + (builderResult.stderr || '').slice(0, 300));
        log('  exitCode: ' + builderResult.exitCode);
        log('  errorCode: ' + (builderResult.errorCode || 'none'));
        log('  diagnostics: ' + path.join(currentStepDir, 'diagnostics.json'));
        sched.phase = 'BLOCKED';
        sched.blocked = true;
        sched.blockedReason = 'BUILDER_RESULT_JSON_MISSING';
        fileMailboxLoop.persistSchedulerState(runDir, sched);
        writeFinalDiagnostics(runDir, sched);
        die('BUILDER_RESULT_JSON_MISSING: No result.json for round ' + sched.currentRound);
      }

      sched = fileMailboxLoop.decideNextPhase(sched, builderResultJson);
      fileMailboxLoop.persistSchedulerState(runDir, sched);

      log('Builder result: status=' + builderResultJson.status + ' phase=' + sched.phase);

      // Check progress.txt after builder round
      var progressPath = path.join(TARGET_DIR, 'loop_test_output', 'progress.txt');
      var progressContent = '';
      try { progressContent = fs.readFileSync(progressPath, 'utf8'); } catch (_) {}
      log('progress.txt after round ' + sched.currentRound + ': ' + (progressContent ? '"' + progressContent.replace(/\n/g, '\\n') + '"' : '(missing)'));

    } else if (stepInfo.phase === 'auditor_review') {
      // ---- AUDITOR REVIEW ----
      var lastBuilderResult = sched.builderResults[sched.builderResults.length - 1];
      var builderResultStr = lastBuilderResult ? JSON.stringify(lastBuilderResult, null, 2) : '(empty)';
      var auditorInput = fileMailboxLoop.buildAuditorReviewInput(
        TARGET_DIR,
        sched.currentRound,
        sched.projectPlan,
        sched.decomposePrompt || '',
        sched.planResult ? sched.planResult.done_criteria || '' : '',
        builderResultStr,
        currentStepDir
      );
      fileMailboxLoop.writeInputMd(currentStepDir, auditorInput);

      log('--- Auditor Review Round ' + sched.currentRound + ' ---');
      log('Invoking auditor (' + AUDITOR_PROVIDER + ')...');

      var auditResult = await runOneShotProviderTask({
        role: 'auditor',
        provider: AUDITOR_PROVIDER,
        inputPath: path.join(currentStepDir, 'input.md'),
        outputDir: currentStepDir,
        expectedResultPath: path.join(currentStepDir, 'result.json'),
        timeoutMs: 300000,
        projectDir: TARGET_DIR,
        onStdout: function(data) { process.stdout.write(data); },
        onStatus: function(msg) { log('  [status] ' + msg); }
      });

      if (auditResult.stdout) fileMailboxLoop.writeStdoutTxt(currentStepDir, auditResult.stdout);
      if (auditResult.stderr) fileMailboxLoop.writeStderrTxt(currentStepDir, auditResult.stderr);

      var auditResultJson = fileMailboxLoop.readResultJson(currentStepDir) || auditResult.resultJson;
      if (auditResultJson && !fileMailboxLoop.readResultJson(currentStepDir)) {
        fileMailboxLoop.writeTextFile(path.join(currentStepDir, 'result.json'), JSON.stringify(auditResultJson, null, 2));
      }

      fileMailboxLoop.writeStepDiagnostics(currentStepDir, buildDiag(auditResult));

      if (!auditResultJson) {
        log('ERROR: Auditor review round ' + sched.currentRound + ' produced no valid result.json');
        log('  stdout: ' + (auditResult.stdout || '').slice(0, 300));
        log('  stderr: ' + (auditResult.stderr || '').slice(0, 300));
        log('  exitCode: ' + auditResult.exitCode);
        log('  diagnostics: ' + path.join(currentStepDir, 'diagnostics.json'));
        sched.phase = 'BLOCKED';
        sched.blocked = true;
        sched.blockedReason = 'AUDIT_RESULT_JSON_MISSING';
        fileMailboxLoop.persistSchedulerState(runDir, sched);
        writeFinalDiagnostics(runDir, sched);
        die('AUDIT_RESULT_JSON_MISSING: No result.json for review round ' + sched.currentRound);
      }

      var auditText = auditResultJson ? String(auditResultJson.audit_result || 'UNKNOWN') : 'MISSING';
      var doneText = auditResultJson ? String(auditResultJson.done || 'false') : 'false';

      sched = fileMailboxLoop.decideNextPhase(sched, auditResultJson);
      fileMailboxLoop.persistSchedulerState(runDir, sched);

      log('Auditor review result: audit=' + auditText + ' done=' + doneText + ' phase=' + sched.phase);

      if (sched.phase === 'NEXT_ROUND') {
        sched = fileMailboxLoop.decideNextPhase(sched, null);
        fileMailboxLoop.persistSchedulerState(runDir, sched);
      }
    }

    if (sched.phase === 'DONE' || sched.phase === 'BLOCKED' || sched.phase === 'HUMAN_REQUIRED') break;
  }

  // ===== FINALIZE =====
  writeFinalDiagnostics(runDir, sched);

  var status = 'FINISHED';
  if (sched.humanRequired) status = 'HUMAN_REQUIRED';
  else if (sched.blocked) status = 'BLOCKED';
  else if (sched.done) status = 'FINISHED';

  // Verify final output
  var finalProgressPath = path.join(TARGET_DIR, 'loop_test_output', 'progress.txt');
  var finalProgressContent = '';
  try { finalProgressContent = fs.readFileSync(finalProgressPath, 'utf8'); } catch (_) {}

  log('');
  log('========================================');
  log('FINAL RESULT');
  log('========================================');
  log('runDir:         ' + runDir);
  log('final_phase:    ' + sched.phase);
  log('final_status:   ' + status);
  log('current_round:  ' + sched.currentRound);
  log('progress.txt:   ' + (finalProgressContent ? '"' + finalProgressContent.replace(/\n/g, '\\n') + '"' : '(missing)'));
  log('contains STEP01: ' + finalProgressContent.includes('STEP 01'));
  log('contains STEP02: ' + finalProgressContent.includes('STEP 02'));
  log('done_reached:   ' + (sched.phase === 'DONE' ? 'YES' : 'NO'));
  log('');

  if (sched.phase === 'DONE' && finalProgressContent.includes('STEP 01') && finalProgressContent.includes('STEP 02')) {
    log('SMOKE TEST PASSED');
    process.exit(0);
  } else {
    log('SMOKE TEST FAILED');
    log('Phase: ' + sched.phase);
    log('Blocked reason: ' + (sched.blockedReason || 'none'));
    process.exit(1);
  }
}

function buildDiag(result) {
  return {
    command: result.command || '',
    commandUsed: result.commandUsed || '',
    exitCode: result.exitCode,
    providerId: result.providerId,
    providerNormalized: result.providerNormalized,
    providerRaw: result.providerRaw,
    errorCode: result.errorCode,
    error: result.error,
    durationMs: result.durationMs,
    stdoutSize: (result.stdout || '').length,
    stderrSize: (result.stderr || '').length,
    stdoutExcerpt: (result.stdout || '').slice(0, 500),
    stderrExcerpt: (result.stderr || '').slice(0, 500),
    resultExists: result.resultExists,
    parsedJson: result.parsedJson,
    cwdUsed: result.cwdUsed,
    spawnDiag: result.spawnDiag || {},
    capability: result.capability || null
  };
}

function writeFinalDiagnostics(runDir, sched) {
  var stepDirs = [];
  try {
    var entries = fs.readdirSync(runDir, { withFileTypes: true });
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].isDirectory()) stepDirs.push(entries[i].name);
    }
  } catch (_) {}
  fileMailboxLoop.writeRunDiagnostics(runDir, {
    finalPhase: sched.phase,
    finalStatus: sched.phase === 'DONE' ? 'FINISHED' : (sched.blocked ? 'BLOCKED' : 'HUMAN_REQUIRED'),
    totalRounds: sched.currentRound || 0,
    maxRounds: sched.maxRounds || 0,
    targetDir: sched.targetDir || '',
    planResultStatus: sched.planResult ? sched.planResult.status : '',
    builderResultsCount: (sched.builderResults || []).length,
    auditorResultsCount: (sched.auditorResults || []).length,
    blocked: Boolean(sched.blocked),
    blockedReason: sched.blockedReason || '',
    humanRequired: Boolean(sched.humanRequired),
    stepDirs: stepDirs
  });
}

main().catch(function(e) {
  log('UNHANDLED ERROR: ' + e.message + '\n' + (e.stack || ''));
  process.exit(2);
});
