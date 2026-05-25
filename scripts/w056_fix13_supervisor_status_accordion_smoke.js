const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('src/index.html');
const css = read('src/style.css');
const renderer = read('src/renderer.js');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

function id(value) {
  return html.includes(`id="${value}"`);
}

function cssRule(selector, body) {
  return new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{]*\\{[^}]*' + body, 's').test(css);
}

function indexAll(values) {
  return values.map((value) => html.indexOf(value));
}

const statusOrder = indexAll([
  'supervisor-status-label',
  'supervisor-status-badge',
  'supervisor-connect-btn',
  'supervisor-monitor-label',
  'supervisor-monitor-select'
]);

console.log('[1] Supervisor status row');
check('supervisor status label/badge/connect/interval same row', statusOrder.every((n) => n >= 0) && statusOrder.every((n, i, a) => i === 0 || n > a[i - 1]) && html.includes('supervisor-status-row-compact'));
check('supervisor connect button width >=84', cssRule('.supervisor-connect-btn', 'min-width:\\s*84px') || cssRule('.connect-supervisor-inline', 'min-width:\\s*84px'));
check('monitor interval after connect button', html.indexOf('supervisor-connect-btn') < html.indexOf('supervisor-monitor-interval'));
check('interval options preserved', ['10分钟', '15分钟', '20分钟', '30分钟', '60分钟'].every((label) => html.includes(label)));
check('default 20分钟 preserved', /<option value="20" selected>20分钟<\/option>/.test(html));

console.log('[2] Prompt accordions');
check('plan prompt accordion exists', id('planPromptSection'));
check('plan prompt toggle exists', id('planPromptToggle'));
check('plan prompt body exists', id('planPromptBody'));
check('decomposition accordion exists', id('decompositionPromptSection'));
check('decomposition toggle exists', id('decompositionPromptToggle'));
check('decomposition body exists', id('decompositionPromptBody'));
check('collapse does not remove textarea value', html.includes('id="project-plan"') && html.includes('id="decompose-prompt"') && css.includes('.prompt-accordion.is-collapsed .prompt-accordion-body'));
check('prompt backend state preserved', renderer.includes('project_plan') && renderer.includes('decompose_prompt') && renderer.includes('api.state.write'));
check('collapse state persists or local state exists', renderer.includes('agentLoopHub.collapse.planPrompt') && renderer.includes('ui_plan_prompt_collapsed'));

console.log('[3] Supervisor terminal growth');
check('supervisor terminal flex growth', cssRule('.supervisor-terminal-card', 'flex:\\s*1') || cssRule('.panel-term-card', 'flex:\\s*1'));
check('supervisor terminal min-height >=280', /#supervisor-terminal[^}]*min-height:\s*280px/s.test(css) || /\.supervisor-terminal[^}]*min-height:\s*280px/s.test(css));
check('output overflow-y auto', /#supervisor-terminal[^}]*overflow-y:\s*auto/s.test(css) || /\.supervisor-terminal[^}]*overflow-y:\s*auto/s.test(css));
check('input row visible', id('supervisor-terminal-input') && css.includes('.supervisor-terminal-input-row'));
check('footer not overlaying output', cssRule('.supervisor-terminal-footer', 'flex:\\s*0\\s+0\\s+auto') && cssRule('.supervisor-terminal-input-row', 'flex:\\s*0\\s+0\\s+auto'));
check('auto-scroll exists', read('src/terminal/terminalPanel.js').includes('scrollTerminalToBottom') && read('src/terminal/terminalPanel.js').includes('scrollToBottom'));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
