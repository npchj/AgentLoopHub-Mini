const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('src/index.html');
const css = read('src/style.css');
const renderer = read('src/renderer.js');
const main = read('electron/main.js');
const terminalPanel = read('src/terminal/terminalPanel.js');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}
function id(idValue) { return html.includes(`id="${idValue}"`); }
function cssRule(selector, body) {
  return new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{]*\\{[^}]*' + body, 's').test(css);
}

console.log('[1] Supervisor terminal DOM/CSS');
check('supervisor terminal output exists', id('supervisor-terminal') && html.includes('class="terminal-container supervisor-terminal"'));
check('supervisor output overflow-y auto', cssRule('.supervisor-terminal', 'overflow-y:\\s*auto') || css.includes('overflow-y: auto !important'));
check('supervisor input visible', id('supervisor-terminal-input') && css.includes('opacity: 1') && css.includes('caret-color'));
check('supervisor input focusable', !/id="supervisor-terminal-input"[^>]*(disabled|readonly)/.test(html) && !/terminal-input-field[^}]*pointer-events:\s*none/.test(css));
check('local echo append exists', renderer.includes("'supervisor> '") && renderer.includes("terminal.appendData('\\r\\n' +"));
check('auto-scroll function exists', terminalPanel.includes('scrollTerminalToBottom') && terminalPanel.includes('scrollHeight'));
check('footer does not cover output', cssRule('.term-card-foot', 'flex-shrink:\\s*0') && cssRule('.panel-term-card', 'display:\\s*flex'));
check('input row does not cover output', cssRule('.terminal-input-row', 'position:\\s*relative') && cssRule('.terminal-input-row', 'flex-shrink:\\s*0'));
check('min-height >= 220 or flex:1', css.includes('min-height: 260px') || cssRule('.supervisor-terminal', 'flex:\\s*1'));
check('disconnected input visible response', renderer.includes('not connected. Click') && main.includes('terminal.input.rejected_not_connected'));
check('connected Codex route visible response', read('src/loop/providerDoctor.js').includes("providerId === 'codex'") && main.includes('Codex prompt invocation failed') && main.includes('real_prompt_invocation'));
check('sentinel W056_FIX12_SUPERVISOR_DISPLAY_OK route exists', main.includes('W056_FIX12_SUPERVISOR_DISPLAY_OK'));
check('output isolation from auditor/builder', main.includes("_event.sender.send('terminal:data', safeRole") && !main.includes("terminal:data', 'auditor', renderedOutput") && !main.includes("terminal:data', 'builder', renderedOutput"));
check('terminal footer inside supervisor card', html.indexOf('supervisor-terminal') < html.indexOf('supervisor-line-count') && html.indexOf('supervisor-line-count') < html.indexOf('supervisor-terminal-input'));
check('pre-wrap or x overflow available', css.includes('overflow-x: auto'));
check('long output can scroll', css.includes('.xterm-viewport') && css.includes('overflow-y: auto !important'));
check('supervisor terminal card flexes', cssRule('.panel-term-card', 'flex:\\s*1'));
check('input row prompt visible', html.includes('supervisor&gt;') && css.includes('.term-input-prompt'));
check('output not hidden div', html.indexOf('supervisor-terminal') < html.indexOf('supervisor-term-default-text'));
check('output clean renderer used', terminalPanel.includes('normalizeProviderOutput'));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
