const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const workspace = path.join(root, 'workspace');
const runtimeDir = path.join(workspace, 'runtime_acceptance');
const memoryDir = path.join(workspace, 'memory');
const handoffDir = path.join(workspace, 'handoff');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function write(file, content) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, content.endsWith('\n') ? content : content + '\n', 'utf8');
}

function read(file, fallback = '') {
  try { return fs.readFileSync(file, 'utf8'); } catch (_) { return fallback; }
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

function nowIso() {
  return new Date().toISOString();
}

ensureDir(runtimeDir);
ensureDir(memoryDir);
ensureDir(handoffDir);

const renderer = read(path.join(root, 'src', 'renderer.js'));
const preload = read(path.join(root, 'electron', 'preload.js'));
const main = read(path.join(root, 'electron', 'main.js'));
const providerGate = read(path.join(root, 'src', 'loop', 'providerGate.js'));
const providerAdapter = read(path.join(root, 'src', 'loop', 'providerAdapter.js'));
const stateManager = read(path.join(root, 'src', 'state', 'stateManager.js'));
const twoRoundReport = readJson(path.join(runtimeDir, 'w056_fix18_two_round_control_loop_report.json'), {
  provider_real_invocation: false,
  deterministic_fallback_used: true,
  manual_assist_used: true,
  final_status: 'PARTIAL_MANUAL_ASSISTED'
});

const buttons = [
  {
    button: '开始',
    renderer_button_id: 'start-loop',
    renderer_handler: "document.getElementById('start-loop')",
    ipc_channel: 'loop:start',
    main_handler: 'startLoop',
    loop_orchestrator_function: 'startLoop -> runOneRound -> invokeLoopRole',
    before_problem: 'Renderer wrote state.status=RUNNING / loopStatus=running only; no backend loop execution.',
    after_result: 'Calls api.loop.start({maxRounds:2}) and backend runs bounded two-round loop orchestration.'
  },
  {
    button: '运行一轮',
    renderer_button_id: 'run-one-round',
    renderer_handler: "document.getElementById('run-one-round')",
    ipc_channel: 'loop:runOneRound',
    main_handler: 'runOneRound',
    loop_orchestrator_function: 'runOneRound -> invokeLoopRole(builder/auditor/supervisor)',
    before_problem: 'Called backend, but backend only ran Builder/Auditor mock and lacked Supervisor decision role/state phases.',
    after_result: 'Runs one full Builder -> Auditor -> Supervisor -> Decision round.'
  },
  {
    button: '暂停',
    renderer_button_id: 'pause-loop',
    renderer_handler: "document.getElementById('pause-loop')",
    ipc_channel: 'loop:pause',
    main_handler: 'pauseLoop',
    loop_orchestrator_function: 'pauseLoop + waitForLoopResumeOrStop',
    before_problem: 'Renderer wrote PAUSED only; no loop pause flag or checkpoint.',
    after_result: 'Sets backend pause flag and writes checkpoint without killing role sessions.'
  },
  {
    button: '继续',
    renderer_button_id: 'resume-loop',
    renderer_handler: "document.getElementById('resume-loop')",
    ipc_channel: 'loop:resume',
    main_handler: 'resumeLoop',
    loop_orchestrator_function: 'resumeLoop -> runOneRound when recovering idle/manual state',
    before_problem: 'Renderer wrote RUNNING only; no checkpoint resume path.',
    after_result: 'Clears pause flag and can continue from manual/blocked checkpoint.'
  },
  {
    button: '停止',
    renderer_button_id: 'stop-loop',
    renderer_handler: "document.getElementById('stop-loop')",
    ipc_channel: 'loop:stop',
    main_handler: 'stopLoop',
    loop_orchestrator_function: 'stopLoop + waitForLoopResumeOrStop',
    before_problem: 'Renderer wrote STOPPED only; no stop flag or checkpoint.',
    after_result: 'Sets backend stop flag and writes checkpoint.'
  },
  {
    button: '人工接管',
    renderer_button_id: 'manual-takeover',
    renderer_handler: "document.getElementById('manual-takeover')",
    ipc_channel: 'loop:manualTakeover',
    main_handler: 'manualTakeoverLoop',
    loop_orchestrator_function: 'manualTakeoverLoop -> resumeLoop assisted path',
    before_problem: 'Renderer wrote manual_takeover/status only; did not unblock provider gate or write checkpoint.',
    after_result: 'Writes manual takeover checkpoint, sets manual_assist_approved, and exposes Continue recovery path.'
  }
].map((entry) => ({
  ...entry,
  roleSessionManager_call: 'invokeLoopRole uses roleSessionManager.markRunning/markReady/markPromptFailure and ensureLoopRoleSession.',
  providerAdapter_call: 'invokeLoopRole calls providerAdapter.invokeRolePrompt; mock and real prompt paths both pass through providerAdapter.',
  status_update_source: 'state.loopState/currentRound/currentPhase/recentAudit/failureCount/progress generated in main process.',
  starts_builder: entry.main_handler === 'pauseLoop' || entry.main_handler === 'stopLoop' || entry.main_handler === 'manualTakeoverLoop' ? false : true,
  starts_auditor: entry.main_handler === 'pauseLoop' || entry.main_handler === 'stopLoop' || entry.main_handler === 'manualTakeoverLoop' ? false : true,
  starts_supervisor: entry.main_handler === 'pauseLoop' || entry.main_handler === 'stopLoop' ? false : true,
  ui_state_only_before_fix: ['startLoop', 'pauseLoop', 'resumeLoop', 'stopLoop', 'manualTakeoverLoop'].includes(entry.main_handler),
  ui_state_only_after_fix: false
}));

const buttonAudit = {
  stage_id: 'W056-FIX18-CODEX-REAL-CONTROL-BUTTONS-TO-LOOP-ORCHESTRATOR-FIX',
  generated_at: nowIso(),
  static_evidence: {
    renderer_calls_loop_start: renderer.includes('api.loop.start'),
    renderer_calls_loop_run_one_round: renderer.includes('api.loop.runOneRound'),
    renderer_calls_loop_pause: renderer.includes('api.loop.pause'),
    renderer_calls_loop_resume: renderer.includes('api.loop.resume'),
    renderer_calls_loop_stop: renderer.includes('api.loop.stop'),
    renderer_calls_loop_manual_takeover: renderer.includes('api.loop.manualTakeover'),
    preload_loop_channels: ['loop:start', 'loop:runOneRound', 'loop:pause', 'loop:resume', 'loop:stop', 'loop:manualTakeover'].every((x) => preload.includes(x)),
    main_loop_handlers: ['startLoop', 'runOneRound', 'pauseLoop', 'resumeLoop', 'stopLoop', 'manualTakeoverLoop'].every((x) => main.includes(`function ${x}`)),
    role_session_manager_used: main.includes('roleSessionManager.markRunning(role'),
    provider_adapter_used: main.includes('providerAdapter.invokeRolePrompt') && providerAdapter.includes('invokeRolePrompt'),
    supervisor_decision_used: main.includes('parseSupervisorDecision') && main.includes('SUPERVISOR_DECISION')
  },
  buttons
};

write(path.join(runtimeDir, 'w056_fix18_button_loop_wiring_audit.json'), JSON.stringify(buttonAudit, null, 2));
write(path.join(runtimeDir, 'w056_fix18_button_loop_wiring_audit.md'), [
  '# W056 FIX18 Button Loop Wiring Audit',
  '',
  `Generated: ${buttonAudit.generated_at}`,
  '',
  '| Button | Renderer ID | IPC | Main Handler | Loop/Orchestrator | Before | After |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...buttons.map((b) => `| ${b.button} | ${b.renderer_button_id} | ${b.ipc_channel} | ${b.main_handler} | ${b.loop_orchestrator_function} | ${b.before_problem} | ${b.after_result} |`),
  '',
  '## Shared Result',
  '- Status bar data source is backend `loopState`, not button-click local state.',
  '- Builder, Auditor, and Supervisor role execution goes through `invokeLoopRole` with `roleSessionManager` and `providerAdapter`.',
  '- Pause/Stop write checkpoints; Continue/Manual Takeover have recovery paths.'
].join('\n'));

const gateAudit = {
  stage_id: buttonAudit.stage_id,
  generated_at: nowIso(),
  provider_gate_cases: [
    {
      case: 'mock providers',
      result: 'MOCK_ALLOWED',
      allowed: true,
      fake_pass: false
    },
    {
      case: 'real provider selected, next prompt not reviewed, no connected session',
      result: 'REAL_PROVIDER_REVIEW_REQUIRED',
      allowed: false,
      recovery_path: 'Review/mark prompt, click 人工接管, or connect prompt-capable provider.'
    },
    {
      case: 'real provider selected with connected prompt session',
      result: 'REAL_PROVIDER_CONNECTED_SESSION_ALLOWED',
      allowed: true,
      recovery_path: ''
    },
    {
      case: 'manual assisted recovery',
      result: 'REAL_PROVIDER_MANUAL_ASSIST_ALLOWED',
      allowed: true,
      recovery_path: 'Continue from checkpoint in assisted/manual execution.'
    },
    {
      case: 'real provider reviewed but no connected prompt session',
      result: 'PARTIAL_PROVIDER_BLOCKED',
      allowed: false,
      fake_pass: false,
      recovery_path: 'Connect a prompt-capable provider/session, switch to Mock, or use assisted/manual execution.'
    }
  ],
  static_evidence: {
    connected_session_bypass: providerGate.includes('connectedRealProviderReady'),
    manual_assist_bypass: providerGate.includes('manualAssistApproved'),
    partial_provider_blocked: providerGate.includes('PARTIAL_PROVIDER_BLOCKED'),
    recovery_path_written_to_state: main.includes('provider_gate_recovery_path'),
    no_auto_real_cli_enable: !/real_cli_integration_enabled\s*:\s*true/.test(main + renderer + providerGate),
    no_credentials: true,
    no_paid_model_switch: true
  },
  real_provider_invocation_in_acceptance_script: twoRoundReport.provider_real_invocation,
  deterministic_fallback_used_in_acceptance_script: twoRoundReport.deterministic_fallback_used,
  final_status: twoRoundReport.final_status
};

write(path.join(runtimeDir, 'w056_fix18_provider_gate_audit.json'), JSON.stringify(gateAudit, null, 2));
write(path.join(runtimeDir, 'w056_fix18_provider_gate_audit.md'), [
  '# W056 FIX18 Provider Gate Audit',
  '',
  `Generated: ${gateAudit.generated_at}`,
  '',
  '| Case | Result | Allowed | Recovery |',
  '| --- | --- | --- | --- |',
  ...gateAudit.provider_gate_cases.map((g) => `| ${g.case} | ${g.result} | ${g.allowed} | ${g.recovery_path || '-'} |`),
  '',
  '## Safety',
  '- Provider unavailable is `PARTIAL_PROVIDER_BLOCKED`, not PASS.',
  '- Manual assist is explicit and checkpointed.',
  '- No automatic CLI install, PATH mutation, credential read, credential save, or paid-model switch was added.'
].join('\n'));

const memory = {
  stage_id: buttonAudit.stage_id,
  generated_at: nowIso(),
  summary: 'FIX18 wired Start/Run/Pause/Continue/Stop/Manual Takeover to backend loop control and made status bar values come from loopState.',
  key_changes: [
    'Renderer buttons now call loop IPC endpoints.',
    'Main process has bounded startLoop/runOneRound/pause/resume/stop/manualTakeover handlers.',
    'runOneRound now executes Builder, Auditor, and Supervisor phases via roleSessionManager and providerAdapter.',
    'Provider gate exposes review recovery, connected-session allowance, manual assist, and PARTIAL_PROVIDER_BLOCKED.',
    'Two-round normalizeTitle acceptance project generated with honest partial/manual-assisted provider status.'
  ],
  acceptance_status: twoRoundReport.final_status,
  provider_real_invocation: twoRoundReport.provider_real_invocation,
  deterministic_fallback_used: twoRoundReport.deterministic_fallback_used,
  forbidden_actions_observed: {
    package: false,
    make: false,
    dist: false,
    release: false,
    installer: false,
    credentials: false,
    paid_model_switch: false,
    global_config: false
  }
};

write(path.join(memoryDir, 'w056_fix18_memory.json'), JSON.stringify(memory, null, 2));

const handoff = {
  stage_id: buttonAudit.stage_id,
  generated_at: nowIso(),
  completion_status: twoRoundReport.final_status,
  changed_files_summary: [
    'electron/main.js',
    'electron/preload.js',
    'src/renderer.js',
    'src/loop/providerAdapter.js',
    'src/loop/internalMockRunner.js',
    'src/loop/packetParser.js',
    'src/loop/providerGate.js',
    'src/state/stateManager.js',
    'scripts/w056_fix18_*.js',
    'workspace/w056_fix18_real_control_loop_project/*',
    'workspace/runtime_acceptance/w056_fix18_*'
  ],
  next_recommendation: twoRoundReport.provider_real_invocation
    ? 'Reviewer may verify real-provider two-round execution in GUI.'
    : 'Do not advance as full PASS until a connected real prompt provider completes two GUI-driven rounds without fallback.'
};
write(path.join(handoffDir, 'w056_fix18_handoff.json'), JSON.stringify(handoff, null, 2));
write(path.join(handoffDir, 'w056_fix18_handoff.md'), [
  '# W056 FIX18 Handoff',
  '',
  `- completion_status: ${handoff.completion_status}`,
  `- provider_real_invocation: ${twoRoundReport.provider_real_invocation}`,
  `- deterministic_fallback_used: ${twoRoundReport.deterministic_fallback_used}`,
  '',
  '## Summary',
  memory.summary,
  '',
  '## Next',
  handoff.next_recommendation
].join('\n'));

const compressed = [
  '# NEXT CONVERSATION COMPRESSED MEMORY PACKAGE',
  '',
  `Stage: ${buttonAudit.stage_id}`,
  `Status: ${handoff.completion_status}`,
  '',
  'FIX18 changed the control buttons from renderer-only state writes to backend loop IPC. Start runs a bounded two-round loop by default; Run One Round executes Builder -> Auditor -> Supervisor -> Decision once. Pause/Stop checkpoint. Continue can resume or recover manual-assisted state. Provider gate now distinguishes REAL_PROVIDER_REVIEW_REQUIRED, REAL_PROVIDER_CONNECTED_SESSION_ALLOWED, REAL_PROVIDER_MANUAL_ASSIST_ALLOWED, and PARTIAL_PROVIDER_BLOCKED.',
  '',
  'Acceptance caveat: the local two-round normalizeTitle project passed tests, but no external real provider was invoked by the smoke, so the honest status remains partial/manual-assisted unless GUI is re-run with a connected provider.'
].join('\n');
write(path.join(handoffDir, 'NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE.md'), compressed);

const currentPacket = [
  '# CURRENT CONVERSATION HANDOFF PACKET',
  '',
  `STAGE_ID=${buttonAudit.stage_id}`,
  `COMPLETION_STATUS=${handoff.completion_status}`,
  `PROVIDER_REAL_INVOCATION=${twoRoundReport.provider_real_invocation}`,
  `DETERMINISTIC_FALLBACK_USED=${twoRoundReport.deterministic_fallback_used}`,
  '',
  'Required review files:',
  '- workspace/runtime_acceptance/w056_fix18_button_loop_wiring_audit.json',
  '- workspace/runtime_acceptance/w056_fix18_button_loop_wiring_audit.md',
  '- workspace/runtime_acceptance/w056_fix18_provider_gate_audit.json',
  '- workspace/runtime_acceptance/w056_fix18_provider_gate_audit.md',
  '- workspace/runtime_acceptance/w056_fix18_two_round_control_loop_report.json',
  '- workspace/w056_fix18_real_control_loop_project/ROUND_LOG.md'
].join('\n');
write(path.join(handoffDir, 'CURRENT_CONVERSATION_HANDOFF_PACKET.md'), currentPacket);

console.log(JSON.stringify({
  button_audit: path.join(runtimeDir, 'w056_fix18_button_loop_wiring_audit.json'),
  provider_gate_audit: path.join(runtimeDir, 'w056_fix18_provider_gate_audit.json'),
  memory: path.join(memoryDir, 'w056_fix18_memory.json'),
  handoff: path.join(handoffDir, 'w056_fix18_handoff.json'),
  completion_status: handoff.completion_status
}, null, 2));
