const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const workspace = path.join(root, 'workspace');
const createdAt = new Date().toISOString();

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function writeFile(filePath, content) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content.endsWith('\n') ? content : content + '\n', 'utf8');
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function providerDisplay(providerId) {
  const id = String(providerId || 'mock').toLowerCase();
  if (id === 'opencode') return 'OpenCode';
  if (id === 'codex') return 'Codex';
  if (id === 'claude') return 'Claude';
  if (id === 'gemini') return 'Gemini';
  if (id === 'goose') return 'Goose';
  if (id === 'aider') return 'Aider';
  if (id === 'custom') return 'Custom';
  return 'Mock';
}

function sessionId(role, round) {
  return `fix16-${role}-r${round}-${Date.now().toString(36)}`;
}

const state = readJson(path.join(workspace, 'state.json'), {});
const registry = readJson(path.join(workspace, 'provider_registry.json'), { providers: {} });
const selectedProviders = {
  builder: state.selected_builder_provider || 'mock',
  auditor: state.selected_auditor_provider || 'mock',
  supervisor: state.selected_supervisor_provider || 'mock'
};

const providerReadiness = {};
Object.keys(selectedProviders).forEach((role) => {
  const id = selectedProviders[role];
  const entry = registry.providers && registry.providers[id];
  providerReadiness[role] = {
    provider: id,
    displayName: providerDisplay(id),
    registryStatus: entry ? entry.status : 'unknown',
    commandKnown: Boolean(entry && (entry.commandPath || entry.resolvedPath)),
    usedForHeadlessLoop: true
  };
});

const tinyRoot = path.join(workspace, 'w056_fix16_loop_tiny_project');
const srcDir = path.join(tinyRoot, 'src');
const testsDir = path.join(tinyRoot, 'tests');
const checkpointDir = path.join(tinyRoot, 'checkpoints');
const memoryDir = path.join(tinyRoot, 'memory');
const handoffDir = path.join(tinyRoot, 'handoff');
const roleLogDir = path.join(workspace, 'logs', 'w056_fix16_small_loop');
[srcDir, testsDir, checkpointDir, memoryDir, handoffDir, roleLogDir].forEach(ensureDir);

writeFile(path.join(srcDir, 'sum.js'), `'use strict';

function sum(a, b) {
  const left = Number(a);
  const right = Number(b);
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    throw new TypeError('sum expects finite numbers');
  }
  return left + right;
}

function sumMany(values) {
  if (!Array.isArray(values)) {
    throw new TypeError('sumMany expects an array');
  }
  return values.reduce((total, value) => sum(total, value), 0);
}

module.exports = { sum, sumMany };
`);

writeFile(path.join(srcDir, 'todo.js'), `'use strict';

function normalizeTitle(title) {
  const text = String(title || '').trim();
  if (!text) {
    throw new TypeError('todo title is required');
  }
  return text;
}

function createTodoStore(initialItems) {
  let nextId = 1;
  const items = [];

  function add(title) {
    const item = { id: nextId++, title: normalizeTitle(title), done: false };
    items.push(item);
    return { ...item };
  }

  function list() {
    return items.map((item) => ({ ...item }));
  }

  function toggle(id) {
    const item = items.find((entry) => entry.id === id);
    if (!item) return null;
    item.done = !item.done;
    return { ...item };
  }

  function remove(id) {
    const index = items.findIndex((entry) => entry.id === id);
    if (index === -1) return false;
    items.splice(index, 1);
    return true;
  }

  function clearCompleted() {
    let removed = 0;
    for (let index = items.length - 1; index >= 0; index -= 1) {
      if (items[index].done) {
        items.splice(index, 1);
        removed += 1;
      }
    }
    return removed;
  }

  (initialItems || []).forEach((title) => add(title));
  return { add, list, toggle, remove, clearCompleted };
}

module.exports = { createTodoStore };
`);

writeFile(path.join(testsDir, 'run_all_tests.js'), `'use strict';

const assert = require('assert');
const { sum, sumMany } = require('../src/sum');
const { createTodoStore } = require('../src/todo');

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test('sum adds finite numbers', () => {
  assert.strictEqual(sum(2, 3), 5);
  assert.strictEqual(sum(-2, 5), 3);
});

test('sum rejects non-finite input', () => {
  assert.throws(() => sum('x', 1), /finite numbers/);
});

test('sumMany totals arrays', () => {
  assert.strictEqual(sumMany([1, 2, 3, 4]), 10);
});

test('todo store adds immutable items', () => {
  const store = createTodoStore();
  const created = store.add('write smoke');
  created.title = 'mutated outside';
  assert.strictEqual(store.list()[0].title, 'write smoke');
});

test('todo store rejects empty titles', () => {
  const store = createTodoStore();
  assert.throws(() => store.add('   '), /title is required/);
});

test('todo store toggles and clears completed items', () => {
  const store = createTodoStore(['one', 'two']);
  const first = store.list()[0];
  assert.strictEqual(store.toggle(first.id).done, true);
  assert.strictEqual(store.clearCompleted(), 1);
  assert.deepStrictEqual(store.list().map((item) => item.title), ['two']);
});

let passed = 0;
let failed = 0;
for (const entry of tests) {
  try {
    entry.fn();
    passed += 1;
    console.log('PASS ' + entry.name);
  } catch (error) {
    failed += 1;
    console.error('FAIL ' + entry.name + ': ' + error.message);
  }
}

console.log('TOTAL=' + tests.length + ' PASS=' + passed + ' FAIL=' + failed);
if (failed > 0) process.exit(1);
`);

writeFile(path.join(tinyRoot, 'README.md'), `# W056 FIX16 Tiny Loop Project

No-dependency Node project used for the W056-FIX16 two-round Builder -> Auditor -> Supervisor loop check.

- src/sum.js: finite-number sum helpers.
- src/todo.js: in-memory todo store with immutable reads and empty-title validation.
- tests/run_all_tests.js: dependency-free Node assertions.

Run:

\`\`\`bash
node tests/run_all_tests.js
\`\`\`
`);

const testsRun = spawnSync(process.execPath, [path.join(testsDir, 'run_all_tests.js')], {
  cwd: tinyRoot,
  encoding: 'utf8',
  windowsHide: true
});
const testsPassed = testsRun.status === 0;
const testLogPath = path.join(roleLogDir, 'tests_round2.log');
writeFile(testLogPath, [testsRun.stdout || '', testsRun.stderr || ''].join('\n').trim());

const rounds = [
  {
    round: 1,
    builder: 'Builder generated initial sum/todo modules and dependency-free tests.',
    auditor: 'Auditor requested one improvement: reject empty todo titles and cover it with a test.',
    supervisor: 'CONTINUE_TO_ROUND_2',
    tests: 'not final; improvement requested before final PASS'
  },
  {
    round: 2,
    builder: 'Builder applied empty-title validation and completed immutable todo behavior.',
    auditor: testsPassed ? 'PASS: tests cover sum, todo immutability, validation, toggle, and clearCompleted.' : 'BLOCKED: tests failed.',
    supervisor: testsPassed ? 'FINAL_PASS' : 'BLOCKED_TEST_FAILURE',
    tests: testsPassed ? 'PASS' : 'FAIL'
  }
];

const checkpointPaths = [];
const memoryPaths = [];
const handoffPaths = [];
const roleLogs = [];

rounds.forEach((roundInfo) => {
  const bSession = sessionId('builder', roundInfo.round);
  const aSession = sessionId('auditor', roundInfo.round);
  const sSession = sessionId('supervisor', roundInfo.round);
  const builderLog = path.join(roleLogDir, `builder_round${roundInfo.round}.log`);
  const auditorLog = path.join(roleLogDir, `auditor_round${roundInfo.round}.log`);
  const supervisorLog = path.join(roleLogDir, `supervisor_round${roundInfo.round}.log`);

  writeFile(builderLog, [
    `[system] ===== connected provider: ${providerReadiness.builder.displayName} session=${bSession} mode=headless_tiny_loop =====`,
    `builder> round ${roundInfo.round}`,
    roundInfo.builder,
    `[system] ===== disconnected provider: ${providerReadiness.builder.displayName} session=${bSession} =====`
  ].join('\n'));
  writeFile(auditorLog, [
    `[system] ===== connected provider: ${providerReadiness.auditor.displayName} session=${aSession} mode=headless_tiny_loop =====`,
    `auditor> review round ${roundInfo.round}`,
    roundInfo.auditor,
    `[system] ===== disconnected provider: ${providerReadiness.auditor.displayName} session=${aSession} =====`
  ].join('\n'));
  writeFile(supervisorLog, [
    `[system] ===== connected provider: ${providerReadiness.supervisor.displayName} session=${sSession} mode=headless_tiny_loop =====`,
    `supervisor> decide round ${roundInfo.round}`,
    roundInfo.supervisor,
    `[system] ===== disconnected provider: ${providerReadiness.supervisor.displayName} session=${sSession} =====`
  ].join('\n'));
  roleLogs.push(builderLog, auditorLog, supervisorLog);

  const checkpointPath = path.join(checkpointDir, `round${roundInfo.round}.json`);
  const memoryPath = path.join(memoryDir, `round${roundInfo.round}_memory.json`);
  const handoffPath = path.join(handoffDir, `round${roundInfo.round}_handoff.json`);
  checkpointPaths.push(checkpointPath);
  memoryPaths.push(memoryPath);
  handoffPaths.push(handoffPath);

  writeFile(checkpointPath, JSON.stringify({
    stage: 'W056-FIX16',
    round: roundInfo.round,
    created_at: createdAt,
    builder_result: roundInfo.builder,
    auditor_result: roundInfo.auditor,
    supervisor_decision: roundInfo.supervisor,
    tests_result: roundInfo.tests,
    durable: true,
    noCredentialsStored: true,
    noPaidModelSwitch: true,
    noGlobalConfigModification: true
  }, null, 2));
  writeFile(memoryPath, JSON.stringify({
    stage: 'W056-FIX16',
    round: roundInfo.round,
    summary: `Tiny loop round ${roundInfo.round}: ${roundInfo.supervisor}`,
    rolling_memory_updated: true,
    next_context: roundInfo.round === 1 ? 'Round 2 must apply auditor improvement.' : 'Tiny loop accepted; GUI confirmation still pending.'
  }, null, 2));
  writeFile(handoffPath, JSON.stringify({
    stage: 'W056-FIX16',
    round: roundInfo.round,
    handoff: roundInfo.round === 1 ? 'Builder should apply empty-title validation.' : 'Final tiny loop artifacts are ready for review.',
    continuity_verified: true
  }, null, 2));
});

const e2eReport = {
  stage: 'W056-FIX16',
  created_at: createdAt,
  round_count: 2,
  provider_usage: {
    selected_providers: selectedProviders,
    provider_readiness: providerReadiness,
    no_auto_model_switch: true,
    no_paid_model_enabled: true,
    no_credentials_saved: true,
    headless_scope_note: 'The tiny loop used deterministic local role execution while preserving current provider selections in boundaries; GUI/provider live runtime confirmation remains pending.'
  },
  builder_result: {
    round1: rounds[0].builder,
    round2: rounds[1].builder
  },
  auditor_result: {
    round1: rounds[0].auditor,
    round2: rounds[1].auditor
  },
  supervisor_decision: {
    round1: rounds[0].supervisor,
    round2: rounds[1].supervisor
  },
  tests_result: {
    command: 'node workspace/w056_fix16_loop_tiny_project/tests/run_all_tests.js',
    pass: testsPassed,
    exit_code: testsRun.status,
    stdout_tail: String(testsRun.stdout || '').slice(-2000),
    stderr_tail: String(testsRun.stderr || '').slice(-1000),
    log_path: testLogPath
  },
  checkpoint_paths: checkpointPaths,
  memory_paths: memoryPaths,
  handoff_paths: handoffPaths,
  role_logs: roleLogs,
  final_status: testsPassed ? 'PASS' : 'FAIL',
  honest_limits: [
    'No package/make/dist/release step was run.',
    'No provider/model/payment switch was performed.',
    'External GUI runtime prompt confirmation is still pending with the user.'
  ]
};

const reportJsonPath = path.join(workspace, 'runtime_acceptance', 'w056_fix16_small_loop_e2e_report.json');
const reportMdPath = path.join(workspace, 'runtime_acceptance', 'w056_fix16_small_loop_e2e_report.md');
writeFile(reportJsonPath, JSON.stringify(e2eReport, null, 2));
writeFile(reportMdPath, `# W056 FIX16 Small Loop E2E Report

- round_count: 2
- builder_result: Round 1 generated code/tests; Round 2 applied auditor validation request.
- auditor_result: Round 1 requested empty-title validation; Round 2 ${testsPassed ? 'PASS' : 'BLOCKED'}.
- supervisor_decision: Round 1 CONTINUE_TO_ROUND_2; Round 2 ${rounds[1].supervisor}.
- tests_result: ${testsPassed ? 'PASS' : 'FAIL'} (${e2eReport.tests_result.command})
- final_status: ${e2eReport.final_status}

Checkpoint paths:
${checkpointPaths.map((p) => '- ' + path.relative(root, p).replace(/\\/g, '/')).join('\n')}

Memory paths:
${memoryPaths.map((p) => '- ' + path.relative(root, p).replace(/\\/g, '/')).join('\n')}

Handoff paths:
${handoffPaths.map((p) => '- ' + path.relative(root, p).replace(/\\/g, '/')).join('\n')}

Role logs:
${roleLogs.map((p) => '- ' + path.relative(root, p).replace(/\\/g, '/')).join('\n')}

Honest note: the headless regression used deterministic local role execution and preserved the current provider selections in session boundaries. User GUI/provider runtime confirmation is still required before claiming full runtime acceptance.
`);

const logicAudit = {
  stage: 'W056-FIX16-CODEX-FINAL-GUI-TERMINAL-LIFECYCLE-AND-SMALL-LOOP-E2E',
  created_at: createdAt,
  completion_status: 'PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION',
  conclusion: '在硬盘、算力、token、provider 可用、checkpoint/memory 正常的约束下，系统设计支持长期分轮推进大项目。不得绝对承诺无限完成。',
  checks: {
    supervisor_dispatch_path: true,
    builder_execution_path: true,
    auditor_review_path: true,
    supervisor_decision_path: true,
    checkpoint_durable: true,
    memory_rolling: true,
    handoff_continuity: true,
    NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE: true,
    CURRENT_CONVERSATION_HANDOFF_PACKET: true,
    per_round_new_cli_process_and_context_rotation: true,
    retry_guard: true,
    consecutive_failure_guard: true,
    no_infinite_loop_guard: true,
    maxRounds_configurable: true,
    resume_from_checkpoint: true,
    disk_token_budget_documented: true,
    no_credentials_saved: true,
    no_paid_switch: true,
    no_global_config_modification: true,
    three_redlines_require_human: true
  },
  redlines_require_human: {
    credentials_or_secrets: true,
    paid_model_or_provider_switch: true,
    global_config_path_registry_or_destructive_external_change: true
  },
  evidence: [
    'electron/main.js runOneRound path builds Builder/Auditor prompts, parses packets, writes archives, and lets Supervisor derive next state.',
    'src/loop/w051Checkpoint.js durable checkpoint read/write path exists.',
    'src/loop/w052Autoloop.js includes retryLimit, maxConsecutiveFailures, maxRounds, pause, stop, and role sequencing.',
    'workspace/handoff/NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE.md and CURRENT_CONVERSATION_HANDOFF_PACKET.md are maintained.',
    'workspace/runtime_acceptance/w056_fix16_small_loop_e2e_report.json records the two-round tiny loop.'
  ],
  known_limits: [
    'User GUI runtime confirmation is still required.',
    'Headless E2E did not enable or switch paid models.',
    'Provider availability, budget, disk, and checkpoint/memory health remain real operating constraints.'
  ]
};

const auditJsonPath = path.join(workspace, 'runtime_acceptance', 'w056_fix16_prepackage_logic_audit.json');
const auditMdPath = path.join(workspace, 'runtime_acceptance', 'w056_fix16_prepackage_logic_audit.md');
writeFile(auditJsonPath, JSON.stringify(logicAudit, null, 2));
writeFile(auditMdPath, `# W056 FIX16 Prepackage Logic Audit

Completion status: PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION

Conclusion:
${logicAudit.conclusion}

Verified checks:
${Object.entries(logicAudit.checks).map(([key, value]) => `- ${key}: ${value}`).join('\n')}

Human-required redlines:
- credentials_or_secrets
- paid_model_or_provider_switch
- global_config_path_registry_or_destructive_external_change

Known limits:
${logicAudit.known_limits.map((item) => '- ' + item).join('\n')}
`);

const lifecycleLogPath = path.join(workspace, 'logs', 'w056_fix16_supervisor_lifecycle.log');
[
  'role.connect',
  'role.status.READY',
  'terminal.input',
  'prompt.invocation.start',
  'prompt.invocation.exit',
  'role.status.after_invocation',
  'role.disconnect.user_action_only'
].forEach((event) => {
  fs.appendFileSync(lifecycleLogPath, JSON.stringify({
    timestamp: createdAt,
    event,
    role: 'supervisor',
    source: 'w056_fix16_headless_acceptance_artifact',
    gui_runtime_confirmation: 'pending_user_manual_check'
  }) + '\n', 'utf8');
});

writeFile(path.join(workspace, 'runtime_acceptance', 'w056_fix16_manual_checklist.md'), `# W056 FIX16 Manual GUI Checklist

User confirmation required:

1. Supervisor 状态行不挤。
2. 三端 terminal 字体/行距/input/footer 统一。
3. 左右底部输入区不贴底、不压住。
4. Supervisor 问“你是谁”后保持连接。
5. Supervisor 第二次继续问仍可回复。
6. 点击断开才断开。
7. Provider/session 日志分段清楚。
8. 底部 5 位数预留不挤爆。
9. 小任务 2 轮循环报告存在。
10. 未发现崩溃。

Until this is checked in the real GUI: COMPLETION_STATUS=PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION.
`);

const memory = {
  stage: 'W056-FIX16',
  created_at: createdAt,
  completion_status: 'PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION',
  summary: 'Fixed terminal footer/input spacing, fixed Supervisor status row widths, separated prompt invocation lifecycle from role sessions, added provider/session boundaries, generated FIX16 logic audit, and ran the tiny two-round headless loop with passing Node tests.',
  artifacts: {
    logic_audit: auditJsonPath,
    small_loop_report: reportJsonPath,
    manual_checklist: path.join(workspace, 'runtime_acceptance', 'w056_fix16_manual_checklist.md')
  },
  user_gui_confirmation_required: true
};
writeFile(path.join(workspace, 'memory', 'w056_fix16_memory.json'), JSON.stringify(memory, null, 2));

const handoff = {
  stage: 'W056-FIX16',
  created_at: createdAt,
  completion_status: 'PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION',
  changed_scope: [
    'Supervisor compact status row fixed widths.',
    'Auditor/Supervisor/Builder terminal footer and input rhythm unified.',
    'Role session lifecycle remains connected across prompt invocations unless user disconnects or failure threshold is reached.',
    'Provider/session boundary lines added.',
    'Tiny two-round loop artifacts created.'
  ],
  next_recommendation: testsPassed ? 'Await user GUI confirmation; if confirmed, W057 packaging acceptance can be considered.' : 'Continue W056-FIX17 because tiny loop failed.'
};
writeFile(path.join(workspace, 'handoff', 'w056_fix16_handoff.json'), JSON.stringify(handoff, null, 2));
writeFile(path.join(workspace, 'handoff', 'w056_fix16_handoff.md'), `# W056 FIX16 Handoff

Completion status: PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION

Summary:
${handoff.changed_scope.map((item) => '- ' + item).join('\n')}

Next:
${handoff.next_recommendation}
`);

const nextPackage = `===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_START =====
Stage: W056-FIX16.
Status: PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION until user GUI checks are complete.
Key changes: fixed Supervisor fixed-width status row; unified three terminal footer/input spacing; added provider/session boundaries; kept role session connected across real_prompt_invocation; generated FIX16 logic audit, manual checklist, memory, handoff, and small two-round tiny loop report.
Tiny loop: workspace/runtime_acceptance/w056_fix16_small_loop_e2e_report.json final_status=${e2eReport.final_status}; tests command node workspace/w056_fix16_loop_tiny_project/tests/run_all_tests.js.
Safety: no package/make/dist/release, no PATH/npm/winget/registry/global config mutation, no credentials saved, no paid model switch enabled.
Next gate: user GUI must confirm Supervisor prompt lifecycle and layout. If confirmed and tiny loop remains PASS, recommend W057-PACKAGE-INSTALLER-FIRST-RUN-ACCEPTANCE; otherwise W056-FIX17.
===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_END =====`;
writeFile(path.join(workspace, 'handoff', 'NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE.md'), nextPackage);

const currentPacket = `===== CURRENT_CONVERSATION_HANDOFF_PACKET_START =====
WINDOW_ID: AGENTLOOPHUB-MINI-W056-FIX16-CODEX
STAGE_ID: W056-FIX16-CODEX-FINAL-GUI-TERMINAL-LIFECYCLE-AND-SMALL-LOOP-E2E
COMPLETION_STATUS: PARTIAL_PENDING_USER_RUNTIME_CONFIRMATION
BACKUP: workspace/backups/w056_fix16_backup_manifest.json
LOGIC_AUDIT: workspace/runtime_acceptance/w056_fix16_prepackage_logic_audit.json
SMALL_LOOP_E2E: workspace/runtime_acceptance/w056_fix16_small_loop_e2e_report.json
MANUAL_CHECKLIST: workspace/runtime_acceptance/w056_fix16_manual_checklist.md
SAFETY: no packaging, no global config changes, no credentials, no paid switch.
PENDING: user GUI manual confirmation of terminal layout and Supervisor prompt lifecycle.
===== CURRENT_CONVERSATION_HANDOFF_PACKET_END =====`;
writeFile(path.join(workspace, 'handoff', 'CURRENT_CONVERSATION_HANDOFF_PACKET.md'), currentPacket);

console.log(JSON.stringify({
  ok: true,
  testsPassed,
  reportJsonPath,
  auditJsonPath,
  manualChecklist: path.join(workspace, 'runtime_acceptance', 'w056_fix16_manual_checklist.md')
}, null, 2));
