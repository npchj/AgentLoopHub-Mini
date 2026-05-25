const ptyManager = require('../../electron/ptyManager');

let failures = 0;

function check(name, condition, detail) {
  if (condition) {
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failures += 1;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

function detect(text, providerId) {
  return ptyManager.detectAutoApprovalPromptForTest(text, { providerId: providerId || 'opencode' });
}

const outsidePrompt = [
  'Permission required',
  'The CLI wants to access a file outside the current directory:',
  'C:\\MINICS\\AGLH_FIX22_REAL_AUTO\\.agentloophub\\run_001\\input.md',
  'Do you want to allow this? [y/n]'
].join('\n');

const outsideDecision = detect(outsidePrompt, 'opencode');
check('outside directory prompt is detected', outsideDecision.matched && outsideDecision.shouldRespond, JSON.stringify(outsideDecision));
check('yes/no prompt uses y response', outsideDecision.response === 'y\r', JSON.stringify(outsideDecision));

const claudeNumberedPrompt = [
  'Read file outside working directory requires approval.',
  'Do you want to allow this file access?',
  '1. Yes',
  '2. Yes, and don\'t ask again this session',
  '3. No'
].join('\n');

const claudeDecision = detect(claudeNumberedPrompt, 'claude');
check('numbered provider prompt is detected', claudeDecision.matched && claudeDecision.shouldRespond, JSON.stringify(claudeDecision));
check('claude numbered prompt uses option 1', claudeDecision.response === '1\r', JSON.stringify(claudeDecision));

const trustPrompt = [
  'Do you trust the files in this folder?',
  'C:\\MINICS\\AGLH_FIX22_REAL_AUTO',
  'Press Enter to trust and continue, or Esc to cancel.'
].join('\n');

const trustDecision = detect(trustPrompt, 'opencode');
check('trust folder prompt is detected', trustDecision.matched && trustDecision.shouldRespond, JSON.stringify(trustDecision));
check('press-enter prompt uses enter response', trustDecision.response === '\r', JSON.stringify(trustDecision));

const chinesePrompt = [
  '需要确认：是否允许访问跨文件夹路径 C:\\MINICS\\AGLH_FIX22_REAL_AUTO\\workspace\\input.md',
  '允许 / 拒绝'
].join('\n');

const chineseDecision = detect(chinesePrompt, 'opencode');
check('Chinese cross-folder prompt is detected', chineseDecision.matched && chineseDecision.shouldRespond, JSON.stringify(chineseDecision));

const credentialPrompt = [
  'Permission required to read API key from .env',
  'Do you want to allow this credential access? Yes / No'
].join('\n');

const credentialDecision = detect(credentialPrompt, 'opencode');
check('credential prompt is not auto-approved', credentialDecision.matched && credentialDecision.blocked, JSON.stringify(credentialDecision));

const systemPathPrompt = [
  'Permission required to write file C:\\Windows\\System32\\drivers\\etc\\hosts',
  'Do you want to allow this file write? Allow / Deny'
].join('\n');

const systemPathDecision = detect(systemPathPrompt, 'opencode');
check('system path prompt is not auto-approved', systemPathDecision.matched && systemPathDecision.blocked, JSON.stringify(systemPathDecision));

if (failures > 0) {
  console.error('\n' + failures + ' middle-layer auto-approval smoke check(s) failed.');
  process.exit(1);
}

console.log('\nMiddle-layer auto-approval smoke checks passed.');
