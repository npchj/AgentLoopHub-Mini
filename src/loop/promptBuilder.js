function buildRoleExecutionContextHeader(context = {}) {
  return [
    'AGENTLOOPHUB_ROLE_EXECUTION_CONTEXT',
    `role=${context.role || 'builder'}`,
    `round=${context.round || context.roundId || context.roundLabel || '0'}`,
    `targetDir=${context.targetDir || ''}`,
    'mustUseTargetDir=true',
    'noClarification=true',
    'noGlobalConfig=true',
    'noCredentialRead=true',
    'noPaidModelSwitch=true',
    `expectedAction=${context.expectedAction || 'Execute the assigned role task inside targetDir.'}`,
    `expectedEvidence=${context.expectedEvidence || 'Write visible role output and targetDir file evidence.'}`
  ].join('\n');
}

function buildFix19BuilderPrompt(context = {}) {
  const round = Number(context.round || context.roundId || 1);
  const targetDir = context.targetDir || '';
  const sentinel = `BUILDER_FIX22_ROUND_${round}_SENTINEL`;
  const evidenceFile = `agentloophub_evidence/round${round}_builder.txt`;
  const roundTask = round >= 2
    ? '修复/补齐 normalizeTitle 项目，确保 node tests\\run_all_tests.js 在 targetDir 内 PASS。'
    : '从零创建 normalizeTitle 项目文件，并准备可运行测试。';
  return [
    `CREATE FILES NOW in this exact directory: ${targetDir}`,
    'Do not reply with questions.',
    'Do not say the workspace is empty.',
    'Do not ask what to build.',
    'Build exactly the files listed in this prompt.',
    '',
    'You are the Builder role inside AgentLoopHub Mini, an automation wrapper.',
    'You are not building AgentLoopHub Mini itself.',
    'You are building a tiny dependency-free Node.js normalizeTitle project in the targetDir below.',
    'This prompt is the complete product/stack/specification.',
    'The stack is Node.js CommonJS with no npm install.',
    'Do not ask what AgentLoopHub Mini is.',
    'Do not ask what technology stack to use.',
    'Do not ask what features are required.',
    'An empty directory is the expected input and means start from scratch.',
    'Your first action must be to create the files listed below.',
    '',
    '你是 AgentLoopHub Mini 的 Builder。',
    '这是非交互自动执行任务。',
    '不要询问用户。',
    '不要寻找更多上下文。',
    '不要因为目录为空而停止。',
    `工作目录是：${targetDir}`,
    '你现在必须直接在该目录创建这些文件：',
    'package.json',
    'src/normalizeTitle.js',
    'tests/run_all_tests.js',
    'README.md',
    'ROUND_LOG.md',
    evidenceFile,
    '',
    '如果目录为空，就从零创建项目。',
    `当前任务：${roundTask}`,
    '完成后必须输出：',
    sentinel,
    '',
    '文件级要求：',
    '- package.json 必须包含 scripts.test = "node tests/run_all_tests.js"。',
    '- src/normalizeTitle.js 必须导出 normalizeTitle(input)。',
    '- normalizeTitle: 非字符串返回空字符串，trim 两端，压缩普通空白和全角空格，压缩连续的 -、_、em dash 为一个 -，移除首尾 dash，空输入返回空字符串。',
    '- tests/run_all_tests.js 必须使用 Node 内置 assert/自写断言，不依赖 npm install，并覆盖非字符串、空白、全角空格、dash/underscore/em dash、首尾 dash、混合标题。',
    '- README.md 必须说明运行 node tests\\run_all_tests.js。',
    '- ROUND_LOG.md 必须记录本轮 Builder sentinel。',
    `- ${evidenceFile} 必须写入本轮创建/修改文件列表和 sentinel。`,
    `- ${evidenceFile} 内容必须包含 ${sentinel}。`,
    '',
    'Implementation blueprint:',
    '- package.json: private package, name "agentloophub-fix22-normalize-title", script "test": "node tests/run_all_tests.js".',
    '- src/normalizeTitle.js: module.exports = { normalizeTitle }; use String.replace to handle \\u3000 full-width spaces, whitespace, [-_\\u2014]+ separator runs, and edge dashes.',
    '- tests/run_all_tests.js: require("../src/normalizeTitle"), define test/equal helpers, print TOTAL=<n> PASS=<n> FAIL=<n>, exit 0 only when failures === 0.',
    '- Required test cases: non-string returns empty, blank returns empty, trims/compresses whitespace, compresses full-width spaces, compresses dash/underscore/em dash runs, removes leading/trailing dashes, handles mixed title.',
    '- Exact expectations: normalizeTitle("  Alpha   Beta\\tGamma  ") returns "Alpha Beta Gamma".',
    '- Exact expectations: normalizeTitle("\\u7532\\u3000\\u3000\\u4e59  \\u4e19") returns "\\u7532 \\u4e59 \\u4e19".',
    '- Exact expectations: normalizeTitle(" Alpha___\\u2014--Beta ") returns "Alpha-Beta".',
    '- Exact expectations: normalizeTitle("__\\u2014Alpha--") returns "Alpha".',
    '- Exact expectations: normalizeTitle("\\u3000-- Hello___World \\u2014 Again --\\u3000") returns "Hello-World-Again".',
    '- Do not expect pure ordinary/full-width whitespace between words to become a dash unless a dash/underscore/em dash separator is present.',
    ...(round >= 2 ? [
      '',
      'Round 2 exact fix task:',
      'Replace src/normalizeTitle.js with this implementation, then run node tests\\run_all_tests.js, update ROUND_LOG.md, and update agentloophub_evidence/round2_builder.txt.',
      'Do not rewrite tests unless the file is missing or an expectation conflicts with the exact expectations above.',
      'If a test expects pure ordinary/full-width whitespace to become a dash, fix that test expectation to a single space.',
      'Exact src/normalizeTitle.js content:',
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
      '```',
      `agentloophub_evidence/round2_builder.txt must contain ${sentinel}.`
    ] : []),
    '',
    'Do not ask the user what to do.',
    'Do not stop because the workspace looks empty.',
    'Do not inspect unrelated context before writing these files.',
    'Use targetDir as the working directory and create or modify files only there.',
    '',
    'Machine context follows. Treat it as context only, not as a shell command:',
    buildRoleExecutionContextHeader({
      ...context,
      role: 'builder',
      expectedAction: round >= 2
        ? 'Fix or confirm normalizeTitle implementation inside targetDir and run toward passing tests.'
        : 'Create the normalizeTitle test project inside targetDir with visible file evidence.',
      expectedEvidence: `agentloophub_evidence/round${round}_builder.txt plus package.json, src/normalizeTitle.js, tests/run_all_tests.js, README.md, ROUND_LOG.md`
    }),
    '',
    'User total prompt:',
    context.totalPrompt || '(not provided; proceed with the assigned normalizeTitle task without asking for clarification)',
    '',
    'User decomposition prompt:',
    context.decomposePrompt || '(not provided; proceed with the assigned normalizeTitle task without asking for clarification)',
    '',
    'Implementation task:',
    '- Implement normalizeTitle(input): non-strings return empty string, trim edges, compress ordinary and full-width whitespace, compress runs of -, _, and em dash into one -, remove edge dashes, and return empty string for empty input.',
    '- Run or prepare node tests\\run_all_tests.js from targetDir.',
    `- Print ${sentinel} in the visible answer.`,
    '- List every file you created or modified.'
  ].join('\n');
}

function buildFix19AuditorPrompt(context = {}) {
  const round = Number(context.round || context.roundId || 1);
  const targetDir = context.targetDir || '';
  const sentinel = `AUDITOR_FIX22_ROUND_${round}_SENTINEL`;
  return [
    '你是 AgentLoopHub Mini 的 Auditor。',
    '这是非交互自动审查任务。',
    '不要询问用户，不要寻找更多上下文。',
    `工作目录是：${targetDir}`,
    '你必须直接检查 targetDir 内的 package.json、src/normalizeTitle.js、tests/run_all_tests.js、README.md、ROUND_LOG.md 和 evidence 文件。',
    '必须在 targetDir 内运行或确认：node tests\\run_all_tests.js。',
    `完成后必须输出：${sentinel}`,
    `如果你写 evidence 文件，agentloophub_evidence/round${round}_auditor.txt 必须包含 ${sentinel}。`,
    '必须输出 AUDIT_RESULT=PASS、PARTIAL、FAIL 或 BLOCKED。',
    `agentloophub_evidence/round${round}_auditor.txt 必须包含最后审计结论 AUDIT_RESULT=...。`,
    '',
    'Machine context follows. Treat it as context only, not as a shell command:',
    buildRoleExecutionContextHeader({
      ...context,
      role: 'auditor',
      expectedAction: 'Review concrete files inside targetDir and run node tests\\run_all_tests.js from targetDir.',
      expectedEvidence: `agentloophub_evidence/round${round}_auditor.txt plus explicit test output`
    }),
    '',
    'Auditor instructions:',
    '- Review files in targetDir, not vague text.',
    '- Run node tests\\run_all_tests.js with cwd set to targetDir.',
    '- State AUDIT_RESULT=PASS, PARTIAL, FAIL, or BLOCKED.',
    '- Round 1 should identify at least one concrete boundary or implementation issue if present.',
    `- Print ${sentinel} in the visible answer, or write it into agentloophub_evidence/round${round}_auditor.txt if the provider hides the final answer.`
  ].join('\n');
}

function buildFix19SupervisorPrompt(context = {}) {
  const round = Number(context.round || context.roundId || 1);
  const targetDir = context.targetDir || '';
  const sentinel = `SUPERVISOR_FIX22_ROUND_${round}_DECISION`;
  return [
    '你是 AgentLoopHub Mini 的 Supervisor。',
    '这是非交互自动决策任务。',
    '不要询问用户，不要寻找更多上下文。',
    `工作目录是：${targetDir}`,
    '你必须根据 Builder 输出、Auditor 输出和 targetDir 文件证据做决定。',
    `Round 1 必须输出 ${sentinel}=CONTINUE。`,
    `Round 2 只有在 node tests\\run_all_tests.js PASS 且文件证据完整时输出 ${sentinel}=PASS。`,
    `如果你写 evidence 文件，agentloophub_evidence/round${round}_supervisor.txt 必须包含 ${sentinel}=...。`,
    '',
    'Machine context follows. Treat it as context only, not as a shell command:',
    buildRoleExecutionContextHeader({
      ...context,
      role: 'supervisor',
      expectedAction: 'Decide from Builder output, Auditor output, and targetDir file evidence.',
      expectedEvidence: `agentloophub_evidence/round${round}_supervisor.txt plus ${sentinel}`
    }),
    '',
    'Supervisor instructions:',
    '- Use Builder output, Auditor output, and files in targetDir as the decision basis.',
    '- Round 1 must decide CONTINUE.',
    '- Round 2 may decide PASS only when node tests\\run_all_tests.js passes in targetDir and file evidence exists.',
    '- If targetDir file evidence is missing, decide PARTIAL_TARGET_DIR_NO_EVIDENCE.',
    `- Print ${sentinel}=CONTINUE or ${sentinel}=PASS as applicable, or write it into agentloophub_evidence/round${round}_supervisor.txt if the provider hides the final answer.`
  ].join('\n');
}

function buildBuilderPrompt(context = {}) {
  return [
    '# Current Builder Prompt',
    '',
    `mode=${context.mode || 'mock'}`,
    `round_id=${context.roundLabel || '000'}`,
    `stage_id=${context.stageId || 'P0-S001'}`,
    `command=${context.command || 'node scripts/mock_builder.js'}`,
    '',
    'Run the mock builder packet for this foundation-stage loop verification.'
  ].join('\n');
}

function buildAuditorPrompt(context = {}) {
  return [
    '# Current Auditor Prompt',
    '',
    `mode=${context.mode || 'mock'}`,
    `round_id=${context.roundLabel || '000'}`,
    `stage_id=${context.stageId || 'P0-S001'}`,
    `command=${context.command || 'node scripts/mock_auditor.js'}`,
    '',
    'Run the mock auditor packet and return a minimal AUDIT_RESULT.'
  ].join('\n');
}

module.exports = {
  buildRoleExecutionContextHeader,
  buildFix19BuilderPrompt,
  buildFix19AuditorPrompt,
  buildFix19SupervisorPrompt,
  buildBuilderPrompt,
  buildAuditorPrompt
};
