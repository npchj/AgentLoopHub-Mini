const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const cssRaw = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const terminalPanel = fs.readFileSync(path.join(root, 'src', 'terminal', 'terminalPanel.js'), 'utf8');
const outputRenderer = fs.readFileSync(path.join(root, 'src', 'terminal', 'outputRenderer.js'), 'utf8');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

function ruleBody(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(escaped + '[^{]*\\{([^}]*)\\}', 's').exec(css);
  return match ? match[1] : '';
}

function propPx(selector, prop) {
  const body = ruleBody(selector);
  const match = new RegExp(prop + '\\s*:\\s*(\\d+)px').exec(body);
  return match ? Number(match[1]) : 0;
}

function propNumber(selector, prop) {
  const body = ruleBody(selector);
  const match = new RegExp(prop + '\\s*:\\s*([0-9.]+)').exec(body);
  return match ? Number(match[1]) : 0;
}

check('three terminal input rows share same class', (html.match(/class="[^"]*terminal-input-row/g) || []).length >= 3);
check('input row height >=36px', propPx('.terminal-input-row', 'height') >= 36 && propPx('.terminal-input-row', 'min-height') >= 36);
check('footer height >=30px', propPx('.term-card-foot', 'height') >= 30 && propPx('.term-card-foot', 'min-height') >= 30);
check('prompt label fixed width', propPx('.term-input-prompt', 'min-width') >= 86 && /flex:\s*0\s+0\s+auto/.test(ruleBody('.term-input-prompt')));
check('placeholder opacity visible', propNumber('.terminal-input-field::placeholder', 'opacity') >= 0.65 && propNumber('.terminal-input-field::placeholder', 'opacity') <= 0.75);
check('output not hidden behind footer/input', /flex-shrink:\s*0/.test(ruleBody('.terminal-input-row')) && /flex-shrink:\s*0/.test(ruleBody('.term-card-foot')) && /min-height:\s*0/.test(ruleBody('.term-card-body')));
check('blank line collapse exists', outputRenderer.includes('collapseExcessBlankLines') && outputRenderer.includes('replace(/\\n{3,}/g,'));
check('supervisor line-height <=1.4', propNumber('.terminal-output', 'line-height') <= 1.4 && terminalPanel.includes('lineHeight: 1.4'));
check('auditor/builder/supervisor terminal styles unified', (html.match(/terminal-card/g) || []).length >= 3 && (html.match(/terminal-title-row/g) || []).length >= 3 && (html.match(/terminal-output/g) || []).length >= 3 && (html.match(/terminal-footer/g) || []).length >= 3);
check('clear buttons visible', ['auditor-clear', 'builder-clear', 'supervisor-clear'].every((id) => html.includes(`id="${id}"`)) && (html.match(/class="foot-btn"/g) || []).length >= 3);

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
