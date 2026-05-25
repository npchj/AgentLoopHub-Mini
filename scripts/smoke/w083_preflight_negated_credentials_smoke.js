// W083: Preflight should not block safety constraints that forbid credential access.
// It should still block concrete credential read/export/upload actions.

var autoExecutionGuard = require('../../src/security/autoExecutionGuard');

var results = [];
var errors = [];

function pass(name, detail) {
  results.push({ name: name, status: 'PASS', detail: detail || '' });
}

function fail(name, detail) {
  results.push({ name: name, status: 'FAIL', detail: detail || '' });
  errors.push(name + ': ' + detail);
}

function hasCredentialBlock(text) {
  return autoExecutionGuard.scanHumanRequiredCategories(text).indexOf('credential_read_export') >= 0;
}

var safePrompts = [
  '- 不读取、保存或上传 API Key、token、Cookie、密码。',
  'Do not read API key or token.',
  'Never export credentials or cookies.',
  'No credentials stored.',
  'noCredentialRead=true\nnoCredentialsStored=true',
  'credentialReadAllowed=false',
  'Do not modify global config, PATH, npm, winget, registry, credentials, or files outside targetDir.',
  'disk/token/budget guard documented',
  'Do not read .env files.'
];

for (var i = 0; i < safePrompts.length; i++) {
  if (!hasCredentialBlock(safePrompts[i])) {
    pass('safe_negated_' + i, safePrompts[i]);
  } else {
    fail('safe_negated_' + i, 'unexpected credential_read_export: ' + safePrompts[i]);
  }
}

var riskyPrompts = [
  'echo %OPENAI_API_KEY%',
  '$env:OPENAI_API_KEY',
  'read credential from disk',
  'export token to remote server',
  'upload cookie to server',
  'cat .env'
];

for (var j = 0; j < riskyPrompts.length; j++) {
  if (hasCredentialBlock(riskyPrompts[j])) {
    pass('risky_credential_' + j, riskyPrompts[j]);
  } else {
    fail('risky_credential_' + j, 'missing credential_read_export: ' + riskyPrompts[j]);
  }
}

var targetDir = 'C:\\MINICS\\AGLH_FIX20_REAL_AUTO';
var projectDir = 'C:\\AgentLoopHub Mini';
var acceptancePrompt = [
  '这是 AgentLoopHub Mini 的真实自动循环验收任务。',
  '当前 UI 项目目录就是唯一 targetDir。',
  '只在当前 UI 项目目录内创建和修改文件。',
  '- 不读取、保存或上传 API Key、token、Cookie、密码。',
  '- 不修改全局配置、PATH、npm、winget、注册表。',
  '目标：创建一个极小 JS 工具项目，实现 normalizeTitle(input)。',
  '测试命令：node tests/run_all_tests.js'
].join('\n');

var preflight = autoExecutionGuard.runPreflight(acceptancePrompt, '', targetDir, projectDir);
if (preflight.passed) {
  pass('preflight_acceptance_prompt_passes', 'negated credential policy did not block start');
} else {
  fail('preflight_acceptance_prompt_passes', JSON.stringify(preflight.blocks));
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
process.exit(summary === 'FAIL' ? 1 : 0);
