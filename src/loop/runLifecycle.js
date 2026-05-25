const fs = require('fs');
const path = require('path');

const RUNNING_STATUSES = new Set(['RUNNING', 'WAITING_PROVIDER']);
const BUILDER_GATE_CORE_FILES = [
  'package.json',
  path.join('src', 'normalizeTitle.js'),
  path.join('tests', 'run_all_tests.js'),
  'README.md',
  'ROUND_LOG.md'
];

function normalizePath(input) {
  const raw = String(input || '').trim();
  return raw ? path.resolve(raw) : '';
}

function createRunId(prefix = 'run') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isLoopRunning(runtime = {}, state = {}) {
  if (runtime.running) return true;
  const status = String(state.status || state.loopStatus || '').toUpperCase();
  const loopStatus = String(state.loopState && state.loopState.status || '').toUpperCase();
  return RUNNING_STATUSES.has(status) || RUNNING_STATUSES.has(loopStatus);
}

function preservedTargetDir(state = {}) {
  return normalizePath(state.project_directory || state.target_dir || state.loopState && state.loopState.targetDir || '');
}

function idleDisplayedState(state = {}) {
  const targetDir = preservedTargetDir(state);
  return {
    status: 'IDLE',
    semanticStatus: 'IDLE',
    currentRound: 0,
    executionRound: 0,
    currentPhase: '-',
    planStep: '',
    reviewTarget: '',
    recentAudit: '-',
    failureCount: 0,
    consecutiveFailures: 0,
    progress: 0,
    completedRounds: 0,
    plannedRounds: null,
    extended: false,
    extendedReason: '',
    verificationStatus: '',
    promptSource: '',
    supervisorDecision: '-',
    checkpointPath: '',
    projectDir: targetDir,
    targetDir
  };
}

function resetInactiveRunState(state = {}, options = {}) {
  const targetDir = preservedTargetDir(state);
  const displayed = idleDisplayedState(state);
  return Object.assign({}, state, {
    status: options.status || 'IDLE',
    loopStatus: 'idle',
    loopState: displayed,
    displayedLoopState: displayed,
    activeRunId: '',
    taskQueue: [],
    sentinelCache: {},
    providerResultCache: {},
    provider_result_cache: {},
    round_id: 0,
    stage_id: '-',
    currentRound: 0,
    currentPhase: '-',
    recentAudit: '-',
    supervisorDecision: '-',
    last_audit_result: '-',
    fail_count: 0,
    progress_percent: 0,
    planned_rounds: null,
    completed_rounds: 0,
    execution_round: 0,
    semantic_status: 'IDLE',
    extended: false,
    extended_reason: '',
    verification_status: '',
    plan_step: '',
    review_target: '',
    loopTargetRounds: null,
    last_checkpoint_path: '',
    active_checkpoint_path: '',
    active_checkpoint_run_id: '',
    checkpoint_active: false,
    checkpointActive: false,
    blocked: false,
    blocked_reason: '',
    manual_intervention_required: false,
    manual_takeover: false,
    manual_assist_approved: false,
    stopped_by_user: false,
    deterministic_fallback_used: false,
    provider_real_invocation: false,
    partial_provider_blocked: false,
    provider_gate_recovery_path: '',
    last_failure_review: null,
    last_recovery_plan: null,
    project_directory: targetDir,
    target_dir: targetDir,
    project_plan: state.project_plan || '',
    total_prompt: state.total_prompt || state.project_plan || '',
    decompose_prompt: state.decompose_prompt || '',
    selected_builder_provider: state.selected_builder_provider || 'mock',
    selected_auditor_provider: state.selected_auditor_provider || 'mock',
    selected_supervisor_provider: state.selected_supervisor_provider || 'mock',
    reset_at: options.now || new Date().toISOString()
  });
}

function startFreshRunState(state = {}, options = {}) {
  const targetDir = normalizePath(options.targetDir || options.projectDir || preservedTargetDir(state));
  const runId = options.runId || createRunId('run');
  const displayed = {
    status: 'RUNNING',
    semanticStatus: 'RUNNING',
    currentRound: 0,
    executionRound: 0,
    currentPhase: 'SUPERVISOR_DISPATCH',
    planStep: '',
    reviewTarget: '',
    recentAudit: '-',
    failureCount: 0,
    consecutiveFailures: 0,
    progress: 0,
    completedRounds: 0,
    plannedRounds: null,
    extended: false,
    extendedReason: '',
    verificationStatus: '',
    promptSource: '',
    supervisorDecision: '-',
    checkpointPath: '',
    projectDir: targetDir,
    targetDir,
    runId
  };
  return Object.assign({}, state, {
    status: 'RUNNING',
    loopStatus: 'running',
    loopState: displayed,
    displayedLoopState: displayed,
    activeRunId: runId,
    taskQueue: [],
    sentinelCache: {},
    providerResultCache: {},
    provider_result_cache: {},
    round_id: 0,
    currentRound: 0,
    currentPhase: 'SUPERVISOR_DISPATCH',
    recentAudit: '-',
    supervisorDecision: '-',
    last_audit_result: '-',
    fail_count: 0,
    progress_percent: 0,
    planned_rounds: null,
    completed_rounds: 0,
    execution_round: 0,
    semantic_status: 'RUNNING',
    extended: false,
    extended_reason: '',
    verification_status: '',
    plan_step: '',
    review_target: '',
    loopTargetRounds: null,
    last_checkpoint_path: '',
    active_checkpoint_path: '',
    active_checkpoint_run_id: '',
    checkpoint_active: false,
    checkpointActive: false,
    blocked: false,
    blocked_reason: '',
    manual_intervention_required: false,
    stopped_by_user: false,
    deterministic_fallback_used: false,
    provider_real_invocation: false,
    partial_provider_blocked: false,
    provider_gate_recovery_path: '',
    last_failure_review: null,
    last_recovery_plan: null,
    project_directory: targetDir,
    target_dir: targetDir,
    project_plan: state.project_plan || '',
    total_prompt: state.total_prompt || state.project_plan || '',
    decompose_prompt: state.decompose_prompt || '',
    started_at: options.now || new Date().toISOString()
  });
}

function dequeueTask(state = {}) {
  const queue = Array.isArray(state.taskQueue) ? state.taskQueue.slice() : [];
  return {
    task: queue.shift() || null,
    taskQueue: queue
  };
}

function nextRoundForRun(state = {}) {
  const firstTask = Array.isArray(state.taskQueue) ? state.taskQueue[0] : null;
  if (firstTask && firstTask.phase === 'BUILDER_RETRY' && Number(firstTask.roundId || 0) > 0) {
    return Number(firstTask.roundId);
  }
  return Number(state.round_id || 0) + 1;
}

function missingBuilderGateFiles(targetDir, roundId) {
  const resolved = normalizePath(targetDir);
  const round = Number(roundId || 1);
  const required = BUILDER_GATE_CORE_FILES.concat([path.join('agentloophub_evidence', `round${round}_builder.txt`)]);
  if (!resolved || !fs.existsSync(resolved)) return required;
  return required.filter((relativePath) => !fs.existsSync(path.join(resolved, relativePath)));
}

function extractDeclaredTargetDir(output = '') {
  const text = String(output || '');
  const match = text.match(/\b(?:TARGET_DIR|targetDir|projectDir)\s*=\s*([^\r\n]+)/);
  if (!match) return '';
  const cleaned = match[1]
    .trim()
    .replace(/^["'`]+|["'`.,;]+$/g, '')
    .replace(/\\\\/g, '\\');
  return normalizePath(cleaned);
}

function hasClarificationRequest(output = '') {
  return /(?:clarification|please clarify|need more information|which directory|what should|look for more context|more context about|need context|search for context|寻找.*上下文|更多上下文|请.*(?:澄清|明确)|需要.*(?:澄清|明确))/i.test(String(output || ''));
}

function evidenceOnlyFailure(targetDir, missing = [], roundId = 1) {
  const resolved = normalizePath(targetDir);
  if (!resolved || !fs.existsSync(resolved)) return false;
  const evidencePath = path.join(resolved, 'agentloophub_evidence', `round${Number(roundId || 1)}_builder.txt`);
  const coreMissing = missing.filter((item) => BUILDER_GATE_CORE_FILES.includes(item));
  return fs.existsSync(evidencePath) && coreMissing.length > 0;
}

function readCurrentRoundRoleEvidence(targetDir, role, roundId = 1) {
  const resolved = normalizePath(targetDir);
  const safeRole = String(role || '').trim().toLowerCase();
  if (!resolved || !safeRole || !fs.existsSync(resolved)) return '';
  const filePath = path.join(resolved, 'agentloophub_evidence', `round${Number(roundId || 1)}_${safeRole}.txt`);
  try {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  } catch (_) {
    return '';
  }
}

function sentinelInTargetDir(targetDir, sentinel, roundId = 1, role = 'builder') {
  const expected = String(sentinel || '');
  if (!expected) return false;
  return readCurrentRoundRoleEvidence(targetDir, role, roundId).includes(expected);
}

function parseLastAuditResult(text = '') {
  const matches = Array.from(String(text || '').matchAll(/\bAUDIT_RESULT\s*=\s*(PASS|PARTIAL|FAIL|BLOCKED|FINISHED)\b/gi));
  return matches.length > 0 ? matches[matches.length - 1][1].toUpperCase() : '';
}

function evaluateBuilderGate({
  builderResult = {},
  builderOutput = '',
  targetDir = '',
  roundId = 1,
  expectedSentinel = '',
  fallbackUsed = false
} = {}) {
  const resolvedTargetDir = normalizePath(targetDir);
  const output = String(builderOutput || builderResult.output || '');
  const missingEvidence = missingBuilderGateFiles(resolvedTargetDir, roundId);
  const declaredTargetDir = extractDeclaredTargetDir(output);
  const sentinelFound = expectedSentinel
    ? Boolean(builderResult.sentinelFound || output.includes(expectedSentinel) || sentinelInTargetDir(resolvedTargetDir, expectedSentinel, roundId, 'builder'))
    : true;
  const failures = [];

  if (!resolvedTargetDir || !fs.existsSync(resolvedTargetDir)) failures.push('TARGET_DIR_NOT_FOUND');
  if (builderResult.timeout) failures.push('BUILDER_TIMEOUT');
  if (builderResult.ok === false) {
    const reason = builderResult.reason || 'BUILDER_PROVIDER_FAILED';
    if (!(sentinelFound && /sentinel not found/i.test(reason))) failures.push(reason);
  }
  if (expectedSentinel && !sentinelFound) failures.push('BUILDER_SENTINEL_MISSING');
  if (fallbackUsed || builderResult.fallbackUsed || builderResult.providerFallbackUsed) failures.push('BUILDER_USED_FALLBACK');
  if (hasClarificationRequest(output)) failures.push('BUILDER_ASKED_CLARIFICATION');
  if (declaredTargetDir && resolvedTargetDir && declaredTargetDir !== resolvedTargetDir) failures.push('BUILDER_WRONG_TARGET_DIR');
  if (missingEvidence.length > 0) failures.push('BUILDER_REQUIRED_FILES_MISSING');
  if (evidenceOnlyFailure(resolvedTargetDir, missingEvidence, roundId)) failures.push('BUILDER_ONLY_WROTE_EVIDENCE');

  const uniqueFailures = Array.from(new Set(failures));
  return {
    passed: uniqueFailures.length === 0,
    reason: uniqueFailures[0] || 'BUILDER_GATE_PASS',
    failureReason: uniqueFailures.join('; ') || '',
    missingEvidence,
    nextAction: uniqueFailures.length === 0 ? 'AUDITOR' : 'AUDITOR_FAILURE_REVIEW',
    checks: {
      sentinelFound,
      timeout: Boolean(builderResult.timeout),
      fallbackUsed: Boolean(fallbackUsed || builderResult.fallbackUsed || builderResult.providerFallbackUsed),
      providerClarification: hasClarificationRequest(output),
      declaredTargetDir,
      targetDir: resolvedTargetDir
    }
  };
}

function evaluateAuditorGate({
  auditorResult = {},
  auditorOutput = '',
  expectedSentinel = '',
  auditResult = '',
  targetDir = '',
  roundId = 1
} = {}) {
  const output = String(auditorOutput || auditorResult.output || '');
  const evidenceText = readCurrentRoundRoleEvidence(targetDir, 'auditor', roundId);
  const sentinelFound = expectedSentinel
    ? Boolean(auditorResult.sentinelFound || output.includes(expectedSentinel) || evidenceText.includes(expectedSentinel))
    : true;
  const effectiveAuditResult = String(auditResult || parseLastAuditResult([output, evidenceText].join('\n')) || '').toUpperCase();
  const failures = [];
  if (auditorResult.timeout) failures.push('AUDITOR_TIMEOUT');
  if (auditorResult.ok === false) {
    const reason = auditorResult.reason || 'AUDITOR_PROVIDER_FAILED';
    if (!(sentinelFound && /sentinel not found/i.test(reason))) failures.push(reason);
  }
  if (expectedSentinel && !sentinelFound) failures.push('AUDITOR_SENTINEL_MISSING');
  if (!['PASS', 'PARTIAL', 'FAIL', 'BLOCKED', 'FINISHED'].includes(effectiveAuditResult)) {
    failures.push('AUDITOR_RESULT_MISSING');
  }
  const uniqueFailures = Array.from(new Set(failures));
  return {
    passed: uniqueFailures.length === 0,
    reason: uniqueFailures[0] || 'AUDITOR_GATE_PASS',
    failureReason: uniqueFailures.join('; ') || '',
    missingEvidence: expectedSentinel && !sentinelFound ? [expectedSentinel] : [],
    nextAction: uniqueFailures.length === 0 ? 'SUPERVISOR_DECISION' : 'SUPERVISOR_RECOVERY_PLAN',
    checks: {
      sentinelFound,
      auditResult: effectiveAuditResult,
      roundEvidenceRead: Boolean(evidenceText),
      roundId: Number(roundId || 1)
    }
  };
}

function isHumanRequiredRedline(input) {
  const text = typeof input === 'string' ? input : JSON.stringify(input || {});
  const lower = text.toLowerCase();
  const mutation = /(modify|change|write|set|edit|delete|remove|enable|switch|修改|更改|写入|设置|编辑|删除|启用|切换)/i.test(text);
  const globalConfig = /(global config|global configuration|全局配置|\bpath\b|\bnpm\b|\bwinget\b|registry|注册表)/i.test(text);
  const paidModel = /(paid|billing|fee|cost|付费|费用).*(model|enable|switch|模型|启用|切换)|(model|模型).*(paid|billing|fee|cost|付费|费用)/i.test(text);
  const deleteOutside = /(delete|remove|unlink|rm|删除).*(outside project|outside target|项目外|targetdir 外|重要文件|important file)/i.test(lower);
  return Boolean((mutation && globalConfig) || paidModel || deleteOutside);
}

function buildAuditorFailureReview(gateFailure = {}, context = {}) {
  const roundId = Number(context.roundId || 1);
  const targetDir = normalizePath(context.targetDir || '');
  const missing = Array.isArray(gateFailure.missingEvidence) ? gateFailure.missingEvidence : [];
  const expectedSentinel = context.expectedSentinel || `BUILDER_FIX22_ROUND_${roundId}_SENTINEL`;
  const failureReason = gateFailure.failureReason || gateFailure.reason || 'BUILDER_GATE_FAIL';
  return {
    phase: 'AUDITOR_FAILURE_REVIEW',
    failureReason,
    missingEvidence: missing,
    repairPromptForBuilder: [
      `Repair Builder round ${roundId} in targetDir: ${targetDir || '[missing targetDir]'}.`,
      `Failure reason: ${failureReason}.`,
      missing.length ? `Missing evidence: ${missing.join(', ')}.` : 'Missing evidence: none listed; re-check sentinel, timeout, fallback, clarification, and targetDir writes.',
      'Do not ask for clarification.',
      'Do not modify global config, PATH, npm, winget, registry, credentials, or files outside targetDir.',
      `Print ${expectedSentinel} and list files changed.`
    ].join('\n'),
    nextAction: isHumanRequiredRedline(failureReason) ? 'HUMAN_REQUIRED' : 'SUPERVISOR_RECOVERY_PLAN'
  };
}

function buildAuditorFailureReviewPrompt(gateFailure = {}, context = {}) {
  const roundId = Number(context.roundId || 1);
  const targetDir = normalizePath(context.targetDir || '');
  const failureReason = gateFailure.failureReason || gateFailure.reason || 'BUILDER_GATE_FAIL';
  const missing = Array.isArray(gateFailure.missingEvidence) ? gateFailure.missingEvidence : [];
  const builderSummary = String(context.builderOutputSummary || context.builderOutput || '').trim();
  return [
    '你是 AgentLoopHub Mini 的 Auditor。',
    '这是 Builder Gate 失败后的真实 failure review。',
    '必须真实审查 targetDir，不要让 Supervisor 内部模拟代替你。',
    `targetDir=${targetDir}`,
    `round=${roundId}`,
    '',
    'Builder 输出摘要：',
    builderSummary || '(Builder output was empty or unavailable.)',
    '',
    '缺失文件列表：',
    missing.length ? missing.join(', ') : '(none listed)',
    '',
    'gate failure reason:',
    failureReason,
    '',
    '请生成一个 repairPromptForBuilder，必须是更小、更明确、可执行的文件级任务。',
    'repairPromptForBuilder 必须要求 Builder 只在 targetDir 内创建/补齐 package.json、src/normalizeTitle.js、tests/run_all_tests.js、README.md、ROUND_LOG.md 和 evidence 文件。',
    'repairPromptForBuilder 必须禁止询问用户、禁止寻找更多上下文、禁止修改全局配置/PATH/npm/winget/注册表/凭证/targetDir 外文件。',
    '',
    '必须按以下格式输出，字段名不要改：',
    'AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL',
    `failureReason=${failureReason}`,
    `missingEvidence=${missing.length ? missing.join(', ') : 'none'}`,
    'repairPromptForBuilder=只做第一步：在 targetDir 创建或补齐 package.json、src/normalizeTitle.js、tests/run_all_tests.js、README.md、ROUND_LOG.md 和 agentloophub_evidence/round' + roundId + '_builder.txt。不要审查，不要解释，不要找上下文，直接写文件。完成后输出 BUILDER_FIX22_RETRY_SENTINEL 和 BUILDER_FIX22_ROUND_' + roundId + '_SENTINEL。',
    'nextAction=BUILDER_RETRY'
  ].join('\n');
}

function parseKeyLine(output, key) {
  const escaped = String(key).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(output || '').match(new RegExp('^' + escaped + '\\s*=\\s*(.*)$', 'im'));
  return match ? match[1].trim() : '';
}

function parseAuditorFailureReviewOutput(output = '', gateFailure = {}, context = {}) {
  const text = String(output || '');
  const roundId = Number(context.roundId || 1);
  const fallbackReview = buildAuditorFailureReview(gateFailure, context);
  const sentinelFound = text.includes('AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL');
  const repairBlockMatch = text.match(/repairPromptForBuilder\s*=\s*([\s\S]*?)(?:\r?\n(?:nextAction|failureReason|missingEvidence|AUDITOR_FIX22_FAILURE_REVIEW_SENTINEL)\s*=|\r?\nAUDITOR_FIX22_FAILURE_REVIEW_SENTINEL|$)/i);
  const repairPrompt = repairBlockMatch ? repairBlockMatch[1].trim() : parseKeyLine(text, 'repairPromptForBuilder');
  const missingRaw = parseKeyLine(text, 'missingEvidence');
  const missingEvidence = missingRaw && missingRaw.toLowerCase() !== 'none'
    ? missingRaw.split(/[,;]+/).map((item) => item.trim()).filter(Boolean)
    : fallbackReview.missingEvidence;
  return {
    phase: 'AUDITOR_FAILURE_REVIEW',
    failureReason: parseKeyLine(text, 'failureReason') || fallbackReview.failureReason,
    missingEvidence,
    repairPromptForBuilder: repairPrompt,
    nextAction: parseKeyLine(text, 'nextAction') || (repairPrompt ? 'BUILDER_RETRY' : 'SUPERVISOR_RECOVERY_PLAN'),
    sentinelFound,
    auditorOutputAccepted: Boolean(sentinelFound && repairPrompt),
    roundId
  };
}

function buildConcreteBuilderRetryPrompt(review = {}, context = {}) {
  const roundId = Number(context.roundId || review.roundId || 1);
  const targetDir = normalizePath(context.targetDir || review.targetDir || '');
  const missing = Array.isArray(review.missingEvidence) && review.missingEvidence.length
    ? review.missingEvidence
    : BUILDER_GATE_CORE_FILES.concat([path.join('agentloophub_evidence', `round${roundId}_builder.txt`)]);
  const auditorRepairPrompt = String(review.repairPromptForBuilder || '').trim();
  const intro = context.replanSmaller
    ? 'RECOVERABLE_BLOCKED 后的自动更小重试任务。'
    : 'Supervisor recovery plan: Builder retry。';
  return [
    intro,
    `targetDir=${targetDir}`,
    '',
    '只做第一步：在 targetDir 创建或补齐这些文件：',
    'package.json',
    'src/normalizeTitle.js',
    'tests/run_all_tests.js',
    'README.md',
    'ROUND_LOG.md',
    `agentloophub_evidence/round${roundId}_builder.txt`,
    '',
    '不要审查，不要解释，不要找上下文，直接写文件。',
    '不要询问用户。',
    '不要修改全局配置 / PATH / npm / winget / 注册表 / 凭证 / targetDir 外文件。',
    'package.json 必须包含 scripts.test = "node tests/run_all_tests.js"。',
    'src/normalizeTitle.js 必须导出 normalizeTitle(input)，并正确处理非字符串、普通空白、全角空格、-、_、em dash、首尾 dash。',
    'tests/run_all_tests.js 必须能直接用 node tests\\run_all_tests.js 运行并 PASS。',
    '普通空白/全角空格只压缩为单个空格；只有 -、_、em dash 分隔符才压缩为 dash。',
    '如果测试期望纯普通空白/全角空格变成 dash，必须修正该测试期望为单个空格。',
    `agentloophub_evidence/round${roundId}_builder.txt 必须包含 BUILDER_FIX22_ROUND_${roundId}_SENTINEL 和 BUILDER_FIX22_RETRY_SENTINEL。`,
    ...(roundId >= 2 ? [
      '',
      'Round 2 exact src/normalizeTitle.js content:',
      '```js',
      'function normalizeTitle(input) {',
      "  if (typeof input !== 'string') return '';",
      '  const hadBoundarySeparator = /^\\s*[-_\\u2014]+/.test(input) || /[-_\\u2014]+\\s*$/.test(input);',
      '  let normalized = input',
      "    .replace(/[\\u3000\\s]+/g, ' ')",
      '    .trim()',
      "    .replace(/\\s*[-_\\u2014]+\\s*/g, '-')",
      "    .replace(/^-+|-+$/g, '')",
      '    .trim();',
      "  if (hadBoundarySeparator) normalized = normalized.replace(/\\s+/g, '-');",
      '  return normalized;',
      '}',
      '',
      'module.exports = { normalizeTitle };',
      '```'
    ] : []),
    '',
    `缺失证据：${missing.join(', ')}`,
    `gateFailure=${review.failureReason || ''}`,
    auditorRepairPrompt ? `Auditor repairPromptForBuilder:\n${auditorRepairPrompt}` : 'Auditor repairPromptForBuilder: (missing; use the explicit file-level task above only.)',
    '',
    '完成后必须输出：',
    'BUILDER_FIX22_RETRY_SENTINEL',
    `BUILDER_FIX22_ROUND_${roundId}_SENTINEL`
  ].join('\n');
}

function buildBuilderRetryTask(review = {}, context = {}) {
  const roundId = Number(context.roundId || 1);
  return {
    type: 'BUILDER_RETRY',
    phase: 'BUILDER_RETRY',
    roundId,
    targetDir: normalizePath(context.targetDir || ''),
    prompt: buildConcreteBuilderRetryPrompt(review, context),
    auditorRepairPrompt: review.repairPromptForBuilder || '',
    failureReason: review.failureReason || '',
    missingEvidence: Array.isArray(review.missingEvidence) ? review.missingEvidence : [],
    scheduledAt: context.now || new Date().toISOString()
  };
}

function buildSupervisorRecoveryPlan(review = {}, context = {}) {
  const maxFailures = Number(context.maxFailures || 3);
  const consecutiveFailures = Number(context.consecutiveFailures || 0);
  const humanRequired = isHumanRequiredRedline(review.failureReason || review.repairPromptForBuilder || review);
  if (humanRequired) {
    return {
      phase: 'SUPERVISOR_RECOVERY_PLAN',
      decision: 'HUMAN_REQUIRED',
      status: 'HUMAN_REQUIRED',
      nextAction: 'HUMAN_REQUIRED',
      humanRequired: true,
      recoverableBlocked: false,
      task: null,
      repairPromptForBuilder: review.repairPromptForBuilder || ''
    };
  }
  if (consecutiveFailures >= maxFailures) {
    return {
      phase: 'SUPERVISOR_RECOVERY_PLAN',
      decision: 'NEEDS_REPLAN',
      status: 'RECOVERABLE_BLOCKED',
      nextAction: 'SUPERVISOR_REPLAN_SMALLER_TASK',
      humanRequired: false,
      recoverableBlocked: true,
      task: {
        type: 'SUPERVISOR_RECOVERY_PLAN',
        phase: 'SUPERVISOR_RECOVERY_PLAN',
        roundId: Number(context.roundId || 1),
        targetDir: normalizePath(context.targetDir || ''),
        failureReason: review.failureReason || '',
        repairPromptForBuilder: review.repairPromptForBuilder || '',
        missingEvidence: Array.isArray(review.missingEvidence) ? review.missingEvidence : [],
        scheduledAt: context.now || new Date().toISOString()
      },
      repairPromptForBuilder: review.repairPromptForBuilder || ''
    };
  }
  const task = buildBuilderRetryTask(review, context);
  return {
    phase: 'SUPERVISOR_RECOVERY_PLAN',
    decision: 'BUILDER_RETRY',
    status: 'RUNNING',
    nextAction: 'BUILDER_RETRY',
    humanRequired: false,
    recoverableBlocked: false,
    task,
    repairPromptForBuilder: review.repairPromptForBuilder || ''
  };
}

function recoverFromGateFailure(state = {}, gateFailure = {}, context = {}) {
  const baseFailureCount = state.fail_count !== undefined && state.fail_count !== null
    ? state.fail_count
    : state.loopState && state.loopState.failureCount;
  const nextFailureCount = Number(baseFailureCount || 0) + 1;
  const review = buildAuditorFailureReview(gateFailure, context);
  const plan = buildSupervisorRecoveryPlan(review, Object.assign({}, context, {
    consecutiveFailures: nextFailureCount,
    maxFailures: context.maxFailures || state.max_fail_count || 3
  }));
  const taskQueue = plan.task ? [plan.task] : [];
  return {
    failCount: nextFailureCount,
    review,
    plan,
    taskQueue,
    transitionPath: plan.humanRequired
      ? ['AUDITOR_FAILURE_REVIEW', 'SUPERVISOR_RECOVERY_PLAN', 'HUMAN_REQUIRED']
      : plan.recoverableBlocked
        ? ['AUDITOR_FAILURE_REVIEW', 'SUPERVISOR_RECOVERY_PLAN', 'RECOVERABLE_BLOCKED']
        : ['AUDITOR_FAILURE_REVIEW', 'SUPERVISOR_RECOVERY_PLAN', 'BUILDER_RETRY']
  };
}

module.exports = {
  BUILDER_GATE_CORE_FILES,
  createRunId,
  isLoopRunning,
  resetInactiveRunState,
  startFreshRunState,
  dequeueTask,
  nextRoundForRun,
  missingBuilderGateFiles,
  readCurrentRoundRoleEvidence,
  sentinelInTargetDir,
  evaluateBuilderGate,
  evaluateAuditorGate,
  isHumanRequiredRedline,
  buildAuditorFailureReview,
  buildAuditorFailureReviewPrompt,
  parseAuditorFailureReviewOutput,
  buildSupervisorRecoveryPlan,
  buildBuilderRetryTask,
  buildConcreteBuilderRetryPrompt,
  recoverFromGateFailure
};
