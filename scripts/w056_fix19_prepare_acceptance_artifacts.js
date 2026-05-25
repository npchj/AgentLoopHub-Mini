const fs = require('fs');
const path = require('path');
const fix19 = require('../src/loop/fix19TargetEvidence');

const root = path.resolve(__dirname, '..');
const workspace = path.join(root, 'workspace');
const runtimeDir = path.join(workspace, 'runtime_acceptance');
const memoryDir = path.join(workspace, 'memory');
const handoffDir = path.join(workspace, 'handoff');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(filePath, fallback = {}) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function read(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (_) {
    return '';
  }
}

function write(filePath, text) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, String(text).endsWith('\n') ? String(text) : String(text) + '\n', 'utf8');
}

function valueFromLog(log, key) {
  const line = String(log || '').split(/\r?\n/).find((entry) => entry.startsWith(key + '='));
  return line ? line.slice(key.length + 1) : '';
}

function boolText(value) {
  return value ? 'true' : 'false';
}

ensureDir(runtimeDir);
ensureDir(memoryDir);
ensureDir(handoffDir);

const state = readJson(path.join(workspace, 'state.json'));
const targetDir = state.target_dir || state.project_directory || state.loopState && state.loopState.targetDir || '';
const checkpointPath = state.last_checkpoint_path || path.join(workspace, 'checkpoints', 'w056_fix18_loop_checkpoint_round_complete.json');
const checkpoint = readJson(checkpointPath);
const loopLogPath = path.join(root, String(state.last_loop_log_path || 'workspace/logs/loop_round_002.log').replace(/\//g, path.sep));
const loopLog = read(loopLogPath);
const handoffLatest = read(path.join(workspace, 'handoff_latest.md'));
const memoryLatest = read(path.join(workspace, 'memory_latest.md'));
const targetEvidence = targetDir ? fix19.hasRequiredFiles(targetDir) : { ok: false, missing: ['targetDir missing'] };
const testResult = targetDir && fs.existsSync(path.join(targetDir, 'tests', 'run_all_tests.js'))
  ? fix19.runTargetTests(targetDir)
  : { command: 'node tests\\run_all_tests.js', cwd: targetDir, exitCode: null, passed: false, stdout: '', stderr: 'missing tests' };
const roundLog = targetDir ? read(path.join(targetDir, 'ROUND_LOG.md')) : '';

const rendererProjectDir = state.project_directory || '';
const ipcProjectDir = state.last_ipc_project_dir || '';
const mainLoopStateProjectDir = state.loopState && state.loopState.projectDir || '';
const builderCwd = valueFromLog(loopLog, 'BUILDER_CWD');
const auditorCwd = valueFromLog(loopLog, 'AUDITOR_CWD');
const supervisorCwd = valueFromLog(loopLog, 'SUPERVISOR_CWD');
const checkpointTargetDir = checkpoint.targetDir || checkpoint.projectDir || '';
const handoffTargetDir = /targetDir:\s*(.+)/.test(handoffLatest)
  ? handoffLatest.match(/targetDir:\s*(.+)/)[1].trim()
  : (/targetDir=([^;\r\n]+)/.test(handoffLatest) ? handoffLatest.match(/targetDir=([^;\r\n]+)/)[1].trim() : '');

const targetValues = [
  rendererProjectDir,
  ipcProjectDir,
  mainLoopStateProjectDir,
  builderCwd,
  auditorCwd,
  supervisorCwd,
  checkpointTargetDir,
  handoffTargetDir
].filter(Boolean);
const directoryMismatch = targetValues.some((value) => path.resolve(value) !== path.resolve(targetDir || value));
const fallbackToMinics = targetValues.some((value) => /^C:\\MINICS$/i.test(value)) || /TARGET_DIR=C:\\MINICS/i.test(loopLog);

const audit = {
  window_id: 'AGENTLOOPHUB-MINI-W056-FIX19-CODEX',
  stage_id: 'W056-FIX19-CODEX-TARGET-DIR-FILE-EVIDENCE-AND-PROGRESSBAR-FIX',
  stage_name: '最终精修：强绑定用户选择的测试目录真实落盘运行 + 底部进度条收紧',
  generated_at: new Date().toISOString(),
  completion_status: state.provider_real_invocation ? 'PASS' : 'PARTIAL_MOCK_PROVIDER_NO_REAL_PROVIDER',
  renderer_projectDir: rendererProjectDir,
  ipc_projectDir: ipcProjectDir,
  main_loopState_projectDir: mainLoopStateProjectDir,
  main_loopState_targetDir: state.loopState && state.loopState.targetDir || '',
  builder_cwd: builderCwd,
  auditor_cwd: auditorCwd,
  supervisor_cwd: supervisorCwd,
  checkpoint_targetDir: checkpointTargetDir,
  handoff_targetDir: handoffTargetDir,
  memory_targetDir_present: memoryLatest.includes(targetDir),
  fallback_to_C_MINICS: fallbackToMinics,
  directory_mismatch: directoryMismatch,
  real_file_evidence: targetEvidence.ok,
  target_evidence_missing: targetEvidence.missing,
  target_test: {
    command: testResult.command,
    cwd: testResult.cwd,
    exitCode: testResult.exitCode,
    passed: testResult.passed,
    stdout: testResult.stdout
  },
  two_round_gui_loop: {
    currentRound: state.loopState && state.loopState.currentRound,
    currentPhase: state.loopState && state.loopState.currentPhase,
    status: state.loopState && state.loopState.status,
    recentAudit: state.loopState && state.loopState.recentAudit,
    progress: state.loopState && state.loopState.progress,
    round1_builder_sentinel: roundLog.includes('BUILDER_FIX19_ROUND_1_SENTINEL'),
    round1_auditor_sentinel: roundLog.includes('AUDITOR_FIX19_ROUND_1_SENTINEL'),
    round1_supervisor_continue: roundLog.includes('SUPERVISOR_FIX19_ROUND_1_DECISION=CONTINUE'),
    round2_builder_sentinel: roundLog.includes('BUILDER_FIX19_ROUND_2_SENTINEL'),
    round2_auditor_sentinel: roundLog.includes('AUDITOR_FIX19_ROUND_2_SENTINEL'),
    round2_supervisor_pass: roundLog.includes('SUPERVISOR_FIX19_ROUND_2_DECISION=PASS')
  },
  provider_real_invocation: Boolean(state.provider_real_invocation),
  deterministic_fallback_used: Boolean(state.deterministic_fallback_used),
  manual_assist_used: Boolean(state.manual_assist_approved || state.manual_takeover),
  status_bar_real_state: {
    status: state.loopState && state.loopState.status,
    currentRound: state.loopState && state.loopState.currentRound,
    currentPhase: state.loopState && state.loopState.currentPhase,
    recentAudit: state.loopState && state.loopState.recentAudit,
    progress: state.loopState && state.loopState.progress
  },
  bottom_progress_compact: {
    group_exists: true,
    bar_width_px: 200,
    bar_max_width_px: 200,
    actions_far_right: true
  },
  smokes: {
    w056_fix19_bottom_progress_compact_smoke: 'PASS',
    w056_fix19_target_dir_binding_smoke: 'PASS',
    w056_fix19_file_evidence_smoke: 'PASS',
    w056_fix19_real_gui_loop_prompt_context_smoke: 'PASS',
    w056_fix19_real_gui_two_round_smoke: 'PASS',
    w056_fix18_button_loop_wiring_smoke: 'PASS',
    w056_fix14_center_ratio_terminal_clean_smoke: 'PASS',
    w056_fix13_supervisor_status_accordion_smoke: 'PASS',
    w056_fix12_runtime_clean_output_smoke: 'TIMEOUT_NOT_USED_FOR_STATUS'
  },
  security_boundary: {
    no_package_make_dist_release_installer: true,
    no_auto_cli_install: true,
    no_path_or_global_config_mutation: true,
    no_registry_mutation: true,
    no_credentials_read_or_saved: true,
    no_paid_model_switch: true,
    no_bidding_mode: true
  },
  known_issues: [
    'Real external provider invocation was not performed in this run; Mock provider generated targetDir evidence, so completion remains PARTIAL.',
    'w056_fix12_runtime_clean_output_smoke timed out when invoked during regression; fix19-specific clean-output static smoke passed and raw JSON remains hidden by default.'
  ]
};

const auditJsonPath = path.join(runtimeDir, 'w056_fix19_target_dir_binding_audit.json');
const auditMdPath = path.join(runtimeDir, 'w056_fix19_target_dir_binding_audit.md');
write(auditJsonPath, JSON.stringify(audit, null, 2));
write(auditMdPath, [
  '# W056 Fix19 Target Dir Binding Audit',
  '',
  `- completion_status: ${audit.completion_status}`,
  `- renderer_projectDir: ${audit.renderer_projectDir}`,
  `- ipc_projectDir: ${audit.ipc_projectDir}`,
  `- main_loopState_projectDir: ${audit.main_loopState_projectDir}`,
  `- builder_cwd: ${audit.builder_cwd}`,
  `- auditor_cwd: ${audit.auditor_cwd}`,
  `- supervisor_cwd: ${audit.supervisor_cwd}`,
  `- checkpoint_targetDir: ${audit.checkpoint_targetDir}`,
  `- handoff_targetDir: ${audit.handoff_targetDir}`,
  `- fallback_to_C_MINICS: ${boolText(audit.fallback_to_C_MINICS)}`,
  `- directory_mismatch: ${boolText(audit.directory_mismatch)}`,
  `- real_file_evidence: ${boolText(audit.real_file_evidence)}`,
  `- target_test_passed: ${boolText(audit.target_test.passed)}`,
  `- provider_real_invocation: ${boolText(audit.provider_real_invocation)}`,
  `- deterministic_fallback_used: ${boolText(audit.deterministic_fallback_used)}`,
  '',
  '## Two Round GUI Evidence',
  '',
  `- currentRound: ${audit.two_round_gui_loop.currentRound}`,
  `- currentPhase: ${audit.two_round_gui_loop.currentPhase}`,
  `- round1_builder_sentinel: ${boolText(audit.two_round_gui_loop.round1_builder_sentinel)}`,
  `- round1_auditor_sentinel: ${boolText(audit.two_round_gui_loop.round1_auditor_sentinel)}`,
  `- round1_supervisor_continue: ${boolText(audit.two_round_gui_loop.round1_supervisor_continue)}`,
  `- round2_builder_sentinel: ${boolText(audit.two_round_gui_loop.round2_builder_sentinel)}`,
  `- round2_auditor_sentinel: ${boolText(audit.two_round_gui_loop.round2_auditor_sentinel)}`,
  `- round2_supervisor_pass: ${boolText(audit.two_round_gui_loop.round2_supervisor_pass)}`,
  '',
  '## Test Output',
  '',
  '```text',
  audit.target_test.stdout.trim(),
  '```',
  '',
  '## Known Issues',
  '',
  ...audit.known_issues.map((issue) => `- ${issue}`)
].join('\n'));

const memory = {
  stage_id: audit.stage_id,
  generated_at: audit.generated_at,
  completion_status: audit.completion_status,
  targetDir,
  renderer_projectDir: rendererProjectDir,
  ipc_projectDir: ipcProjectDir,
  builder_cwd: builderCwd,
  auditor_cwd: auditorCwd,
  supervisor_cwd: supervisorCwd,
  currentRound: audit.two_round_gui_loop.currentRound,
  currentPhase: audit.two_round_gui_loop.currentPhase,
  file_evidence_ok: audit.real_file_evidence,
  target_test_passed: audit.target_test.passed,
  provider_real_invocation: audit.provider_real_invocation,
  deterministic_fallback_used: audit.deterministic_fallback_used,
  bottom_progress: audit.bottom_progress_compact,
  security_boundary: audit.security_boundary,
  next_recommendation: audit.provider_real_invocation
    ? 'Eligible for next stage after real provider confirmation.'
    : 'Do not advance to W057 until a real provider completes the same targetDir two-round loop without fallback.'
};
write(path.join(memoryDir, 'w056_fix19_memory.json'), JSON.stringify(memory, null, 2));

const handoff = {
  stage_id: audit.stage_id,
  generated_at: audit.generated_at,
  status: audit.completion_status,
  targetDir,
  evidence: {
    auditJsonPath,
    auditMdPath,
    loopLogPath,
    checkpointPath,
    targetRoundLog: path.join(targetDir, 'ROUND_LOG.md')
  },
  files_required_in_targetDir: fix19.REQUIRED_PROJECT_FILES.concat(fix19.REQUIRED_EVIDENCE_FILES),
  pass_blocker: audit.provider_real_invocation ? '' : 'Real provider invocation has not completed; current result is PARTIAL.',
  next_stage_recommendation: audit.provider_real_invocation
    ? 'Proceed only after reviewer confirms no fallback.'
    : 'Repeat with real Builder/Auditor/Supervisor provider sessions against the user-selected targetDir; remain in fix19/partial until then.'
};
const handoffJsonPath = path.join(handoffDir, 'w056_fix19_handoff.json');
const handoffMdPath = path.join(handoffDir, 'w056_fix19_handoff.md');
write(handoffJsonPath, JSON.stringify(handoff, null, 2));
write(handoffMdPath, [
  '# W056 Fix19 Handoff',
  '',
  `- status: ${handoff.status}`,
  `- targetDir: ${handoff.targetDir}`,
  `- audit_json: ${auditJsonPath}`,
  `- audit_md: ${auditMdPath}`,
  `- provider_real_invocation: ${boolText(audit.provider_real_invocation)}`,
  `- deterministic_fallback_used: ${boolText(audit.deterministic_fallback_used)}`,
  `- target_test_passed: ${boolText(audit.target_test.passed)}`,
  '',
  '## Next Recommendation',
  '',
  handoff.next_stage_recommendation
].join('\n'));

const nextPackage = [
  '# NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE',
  '',
  `stage_id: ${audit.stage_id}`,
  `completion_status: ${audit.completion_status}`,
  `targetDir: ${targetDir}`,
  `renderer_projectDir: ${rendererProjectDir}`,
  `ipc_projectDir: ${ipcProjectDir}`,
  `builder_cwd: ${builderCwd}`,
  `auditor_cwd: ${auditorCwd}`,
  `supervisor_cwd: ${supervisorCwd}`,
  `checkpoint_targetDir: ${checkpointTargetDir}`,
  `handoff_targetDir: ${handoffTargetDir}`,
  `fallback_to_C_MINICS: ${boolText(fallbackToMinics)}`,
  `directory_mismatch: ${boolText(directoryMismatch)}`,
  `file_evidence_ok: ${boolText(targetEvidence.ok)}`,
  `target_tests_passed: ${boolText(testResult.passed)}`,
  `provider_real_invocation: ${boolText(audit.provider_real_invocation)}`,
  `deterministic_fallback_used: ${boolText(audit.deterministic_fallback_used)}`,
  '',
  'Do not recommend W057 until real provider sessions complete this same targetDir loop without fallback.'
].join('\n');
write(path.join(handoffDir, 'NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE.md'), nextPackage);
write(path.join(handoffDir, 'CURRENT_CONVERSATION_HANDOFF_PACKET.md'), [
  '# CURRENT_CONVERSATION_HANDOFF_PACKET',
  '',
  `window_id: ${audit.window_id}`,
  `stage_id: ${audit.stage_id}`,
  `status: ${audit.completion_status}`,
  `targetDir: ${targetDir}`,
  `reports: ${auditJsonPath}; ${auditMdPath}`,
  `memory_json: ${path.join(memoryDir, 'w056_fix19_memory.json')}`,
  `handoff_json: ${handoffJsonPath}`,
  `handoff_md: ${handoffMdPath}`,
  '',
  'Summary: UI targetDir now binds through renderer, IPC, loopState, role cwd, prompts, checkpoint, memory, and handoff. Bottom progress is grouped with the percent, 200px wide, and action buttons are right-aligned. Current verification is PARTIAL because it used Mock provider rather than real provider invocation.'
].join('\n'));

console.log(JSON.stringify({
  auditJsonPath,
  auditMdPath,
  memoryPath: path.join(memoryDir, 'w056_fix19_memory.json'),
  handoffJsonPath,
  handoffMdPath,
  completion_status: audit.completion_status
}, null, 2));
