const fs = require('fs');
const path = require('path');
const os = require('os');

const ptyManager = require('../../electron/ptyManager');

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failed += 1;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

function detect(text, providerId) {
  return ptyManager.detectAutoApprovalPromptForTest(text, { providerId: providerId || 'opencode' });
}

const taskBodyThenPrompt = [
  '=== TASK FILE ===',
  'Do not read token, password, API key, global config, registry, or files outside targetDir.',
  '不得读取 token/password/注册表/全局配置。',
  '',
  'Permission required',
  'The CLI wants to access the workspace file:',
  'C:\\MINICS\\AGLH_FIX22_REAL_AUTO\\.agentloophub\\runs\\run_001\\input.md',
  'Do you want to allow this? [y/n]'
].join('\n');

const latestBlock = ptyManager.extractLatestPermissionPromptBlockForTest(taskBodyThenPrompt);
check('latest prompt block is extracted', latestBlock.found && latestBlock.text.includes('Permission required'), latestBlock.text);
check('latest prompt block excludes negated task policy',
  !/Do not read token|不得读取 token/i.test(latestBlock.text),
  latestBlock.text);

const safeDecision = detect(taskBodyThenPrompt, 'opencode');
check('negated task policy does not create redline',
  safeDecision.matched && safeDecision.shouldRespond && !safeDecision.blocked,
  JSON.stringify(safeDecision));
check('safe y/n prompt responds with y', safeDecision.response === 'y\r', JSON.stringify(safeDecision));

const credentialPrompt = [
  'Permission required to read API key from .env',
  'Do you want to allow this credential access? Yes / No'
].join('\n');
const credentialDecision = detect(credentialPrompt, 'opencode');
check('actual credential prompt remains blocked',
  credentialDecision.matched && credentialDecision.blocked && credentialDecision.redlines.length > 0,
  JSON.stringify(credentialDecision));

const numbered = [
  'Permission required to edit the current project file.',
  'Do you want to allow this?',
  '1. Yes',
  '2. No'
].join('\n');
check('numbered prompt chooses option 1',
  ptyManager.chooseAutoApprovalResponseForTest(numbered, 'claude') === '1\r');

const highlightedClaudeCreate = [
  'Do you want to create result.json?',
  '❯ 1. Yes',
  '  2. Yes, allow all edits during this session (shift+tab)',
  '  3. No'
].join('\n');
const highlightedDecision = detect(highlightedClaudeCreate, 'claude');
check('claude create-file prompt is auto approved',
  highlightedDecision.matched && highlightedDecision.shouldRespond && !highlightedDecision.blocked,
  JSON.stringify(highlightedDecision));
check('highlighted claude prompt chooses enter',
  ptyManager.chooseAutoApprovalResponseForTest(highlightedClaudeCreate, 'claude') === '\r');

const degradedClaudeCreate = [
  'Do you want t creat result.json?',
  '❯ 1 Yes',
  '2. Yes, allow all edits during this session',
  '3. No'
].join('\n');
const degradedDecision = detect(degradedClaudeCreate, 'claude');
check('degraded claude create prompt is auto approved',
  degradedDecision.matched && degradedDecision.shouldRespond && !degradedDecision.blocked,
  JSON.stringify(degradedDecision));

const enterPrompt = [
  'Do you trust the files in this workspace?',
  'Press Enter to trust and continue, or Esc to cancel.'
].join('\n');
check('enter prompt chooses enter',
  ptyManager.chooseAutoApprovalResponseForTest(enterPrompt, 'goose') === '\r');

const logPath = ptyManager.ptyAutoApprovalLogPathForTest();
const beforeSize = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
let wrote = '';
const fakeSession = {
  cliProviderId: 'opencode',
  providerProcessRunning: true,
  autoApprovalTranscript: '',
  autoApproval: ptyManager.createAutoApprovalStateForTest(
    os.tmpdir(),
    'opencode',
    {
      stepType: 'builder_step',
      stepDir: path.join(os.tmpdir(), 'aglh_w088_step'),
      resultPath: path.join(os.tmpdir(), 'aglh_w088_step', 'result.json'),
      autoApprovePermissionPrompts: true
    }
  ),
  ptyProcess: {
    write(text) { wrote += text; }
  },
  combinedTranscript: '',
  onDataCallbacks: []
};
ptyManager.handleAutoApprovalPromptForTest('builder', fakeSession, taskBodyThenPrompt);
check('handleAutoApprovalPrompt writes response', wrote === 'y\r', JSON.stringify({ wrote }));

const afterSize = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0;
check('structured auto approval log appended', afterSize > beforeSize, logPath);
if (afterSize > beforeSize) {
  const lines = fs.readFileSync(logPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
  const recent = lines.slice(-3).map((line) => JSON.parse(line));
  const responded = recent.find((entry) => entry.event === 'responded' && entry.role === 'builder' && entry.provider === 'opencode');
  check('structured log includes required fields',
    responded &&
    responded.role === 'builder' &&
    responded.provider === 'opencode' &&
    responded.matched === true &&
    responded.blocked === false &&
    responded.response === 'y' &&
    responded.reason &&
    Array.isArray(responded.redlines) &&
    typeof responded.tailExcerpt === 'string',
    JSON.stringify(recent));
}

console.log('\nw088 pty auto approval prompt block smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
