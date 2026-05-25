const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const terminalPanel = fs.readFileSync(path.join(root, 'src', 'terminal', 'terminalPanel.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const { normalizeProviderOutput, collapseExcessBlankLines } = require('../src/terminal/outputRenderer.cjs');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const chineseLong = '这是一段用于验证终端中文自然换行且不会被右侧滚动条压住的长句子，应该完整可见并且不会横向裁切。';
const englishLong = 'ThisIsAVeryLongEnglishProviderBoundaryAndPathLikeStringThatMustWrapInsteadOfBeingClippedOnTheRightSide';
const providerBoundary = '[system] connected: OpenCode / real_prompt / opencode-s';
const rawJson = '{"type":"usage","sessionId":"hidden","timestamp":"hidden","tokens":10}';

check('supervisor append writes visible content node', terminalPanel.includes('terminal-output-content') && terminalPanel.includes('content.textContent'));
check('supervisor line count corresponds content', terminalPanel.includes('getLineCount()') && renderer.includes('syncLineCount(role)'));
check('local echo visible path', renderer.includes("'supervisor> '") && renderer.includes('forceScroll: true'));
check('W056_FIX17_SUPERVISOR_VISIBLE_OUTPUT_OK route exists', main.includes('W056_FIX17_SUPERVISOR_VISIBLE_OUTPUT_OK'));
check('right padding prevents clipping', /padding:\s*10px\s+(1[8-9]|2\d)px\s+10px\s+12px/.test(css));
check('long Chinese wraps', normalizeProviderOutput('opencode', chineseLong).cleanOutput.includes('中文自然换行') && css.includes('white-space: pre-wrap'));
check('long English wraps', normalizeProviderOutput('opencode', englishLong).cleanOutput.includes(englishLong) && /overflow-wrap:\s*anywhere/.test(css));
check('boundary shortened', main.includes('[system] connected: ') && main.includes('compactTerminalSessionId') && renderer.includes('[system] switched: '));
check('excess blank lines collapsed', collapseExcessBlankLines('a\n\n\n\nb') === 'a\n\nb');
check('raw JSON/session hidden by default', normalizeProviderOutput('opencode', rawJson).cleanOutput === '');

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
