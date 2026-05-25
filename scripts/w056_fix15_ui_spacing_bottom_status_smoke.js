const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const outputRenderer = fs.readFileSync(path.join(root, 'src', 'terminal', 'outputRenderer.js'), 'utf8');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

function cssRule(selector, body) {
  return new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{]*\\{[^}]*' + body, 's').test(css);
}

check('supervisor status row grid exists', cssRule('.supervisor-status-row-compact', 'display:\\s*grid') && cssRule('.supervisor-status-row-compact', 'grid-template-columns:\\s*auto\\s+minmax\\(118px,\\s*140px\\)\\s+96px\\s+auto\\s+128px'));
check('badge min/max width exists', cssRule('#supervisor-status-badge', 'min-width:\\s*118px') && cssRule('#supervisor-status-badge', 'max-width:\\s*140px'));
check('connect button width 96px', cssRule('.supervisor-connect-btn', 'width:\\s*96px') && cssRule('.supervisor-connect-btn', 'min-width:\\s*96px'));
check('interval width stable', cssRule('.monitor-interval-select', 'width:\\s*128px') && cssRule('.monitor-interval-select', 'min-width:\\s*128px'));
check('no overlap marker', css.includes('column-gap: 10px') && cssRule('.supervisor-status-row-compact', 'overflow:\\s*hidden'));
check('terminal line-height <=1.45', cssRule('.terminal-output', 'line-height:\\s*1\\.4') && cssRule('.term-default-text', 'line-height:\\s*1\\.4'));
check('terminal padding sane', cssRule('.terminal-output', 'padding:\\s*12px\\s+14px') && cssRule('.terminal-container .xterm', 'padding:\\s*12px\\s+14px'));
check('excess blank line collapse exists', outputRenderer.includes('collapseExcessBlankLines') && outputRenderer.includes('replace(/\\n{3,}/g,'));
check('bottom current round min-width 5ch', html.includes('round-value') && cssRule('.round-value', 'min-width:\\s*5ch'));
check('current stage min-width >=7ch', html.includes('stage-value') && cssRule('.stage-value', 'min-width:\\s*7ch'));
check('audit min-width 5ch', html.includes('audit-value') && cssRule('.audit-value', 'min-width:\\s*5ch'));
check('failure min-width 5ch', html.includes('failure-value') && cssRule('.failure-value', 'min-width:\\s*5ch'));
check('progress area compressed', html.includes('progress-area') && cssRule('.progress-area', 'min-width:\\s*120px') && cssRule('.status-progress-bar', 'flex:\\s*1\\s+1\\s+auto'));
check('bottom buttons still visible', cssRule('.status-reset-btn', 'flex-shrink:\\s*0') && cssRule('.status-logs-btn', 'flex-shrink:\\s*0') && cssRule('.status-settings-btn', 'flex-shrink:\\s*0'));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
