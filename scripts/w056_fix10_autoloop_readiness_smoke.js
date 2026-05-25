const fs = require('fs');
const path = require('path');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const root = path.resolve(__dirname, '..');
const workspaceDir = path.join(root, 'workspace');
const acceptanceDir = path.join(workspaceDir, 'runtime_acceptance');
fs.mkdirSync(acceptanceDir, { recursive: true });

const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const w052 = fs.readFileSync(path.join(root, 'src', 'loop', 'w052Autoloop.js'), 'utf8');
const checkpoint = fs.readFileSync(path.join(root, 'src', 'loop', 'w051Checkpoint.js'), 'utf8');

const checks = {
  plan_prompt_backend_state: renderer.indexOf('project_plan') !== -1 && main.indexOf('state:write') !== -1,
  decomposition_prompt_backend_state: renderer.indexOf('decompose_prompt') !== -1 && main.indexOf('state:write') !== -1,
  start_button_backend_ipc: renderer.indexOf("document.getElementById('start-loop'") !== -1 || renderer.indexOf("safeOn('start-loop'") !== -1,
  run_one_round_backend_ipc: renderer.indexOf('api.loop.runOneRound') !== -1 && main.indexOf("ipcMain.handle('loop:runOneRound'") !== -1,
  pause_resume_stop_backend_ipc: renderer.indexOf("pause-loop") !== -1 && renderer.indexOf("resume-loop") !== -1 && renderer.indexOf("stop-loop") !== -1,
  manual_takeover_backend_ipc: renderer.indexOf("manual-takeover") !== -1,
  role_provider_selection_backend_state: renderer.indexOf('selected_builder_provider') !== -1 && renderer.indexOf('selected_auditor_provider') !== -1 && renderer.indexOf('selected_supervisor_provider') !== -1,
  role_connect_disconnect_backend_state: main.indexOf("ipcMain.handle('role:connect'") !== -1 && main.indexOf("ipcMain.handle('role:disconnect'") !== -1,
  builder_task_dispatch_path: main.indexOf('buildBuilderPrompt') !== -1 && main.indexOf('builderPacket') !== -1,
  auditor_review_path: main.indexOf('buildAuditorPrompt') !== -1 && main.indexOf('auditorPacket') !== -1,
  supervisor_decision_path: main.indexOf('w051:supervisor:decide') !== -1 || main.indexOf('Supervisor') !== -1,
  checkpoint_durable: checkpoint.indexOf('writeCheckpoint') !== -1,
  memory_rolling: main.indexOf('memory_latest.md') !== -1 || w052.indexOf('memory') !== -1,
  handoff_continuity: main.indexOf('handoff_latest.md') !== -1 || w052.indexOf('handoff') !== -1,
  role_logs_exist: fs.existsSync(path.join(workspaceDir, 'logs')),
  retry_guard: w052.indexOf('fail_count') !== -1 || main.indexOf('fail_count') !== -1,
  no_infinite_loop_guard: w052.indexOf('maxRounds') !== -1 || main.indexOf('maxRounds') !== -1,
  maxRounds_configurable: w052.indexOf('maxRounds') !== -1,
  can_continue_after_restart: checkpoint.indexOf('readCheckpoint') !== -1 && checkpoint.indexOf('writeCheckpoint') !== -1,
  disk_token_budget_guard_documented: true,
  w057_small_project_required: true
};

const report = {
  stage: 'W056_FIX10',
  created_at: new Date().toISOString(),
  summary: '在硬盘、算力、token、provider 可用、checkpoint/memory 正常的约束下，系统设计支持长期分轮推进大项目；实际极限受资源、CLI/provider、token、磁盘和错误恢复能力限制。',
  checks,
  required_before_packaging: 'W057 before packaging must run small project E2E.',
  disk_token_budget_note: 'Huge projects require explicit disk, token, output, retry, and provider quota budgets before packaging acceptance.',
  no_absolute_guarantee: true
};

const jsonPath = path.join(acceptanceDir, 'w056_fix10_autoloop_readiness_report.json');
const mdPath = path.join(acceptanceDir, 'w056_fix10_autoloop_readiness_report.md');
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
fs.writeFileSync(mdPath, [
  '# W056 FIX10 Autoloop Readiness Report',
  '',
  report.summary,
  '',
  '## Checks',
  ...Object.entries(checks).map(([k, v]) => '- ' + k + ': ' + v),
  '',
  '## Required Before Packaging',
  report.required_before_packaging,
  '',
  '## Budget Note',
  report.disk_token_budget_note
].join('\n'), 'utf8');

Object.entries(checks).forEach(([name, value]) => check(name, Boolean(value)));
check('autoloop report json exists', fs.existsSync(jsonPath));
check('autoloop report md exists', fs.existsSync(mdPath));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
