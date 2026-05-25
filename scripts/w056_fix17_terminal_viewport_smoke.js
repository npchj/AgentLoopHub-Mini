const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const cssRaw = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');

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

const cardBody = ruleBody('.terminal-card') || ruleBody('.panel-term-card');
const viewportBody = ruleBody('.terminal-output-viewport');
const contentBody = ruleBody('.terminal-output-content');
const footerBody = ruleBody('.terminal-footer');
const inputBody = ruleBody('.terminal-input-row');

check('terminal-card flex column', /display:\s*flex/.test(cardBody) && /flex-direction:\s*column/.test(cardBody) && /min-height:\s*0/.test(cardBody));
check('terminal-output-viewport exists', html.includes('terminal-output-viewport') && /terminal-output-viewport/.test(cssRaw));
check('terminal-output-content exists', html.includes('terminal-output-content') && /terminal-output-content/.test(cssRaw));
check('output viewport overflow-y auto', /overflow-y:\s*auto/.test(viewportBody));
check('scrollbar-gutter stable or padding-right >=18', /scrollbar-gutter:\s*stable/.test(viewportBody) || /padding:\s*[^;]*\s(1[8-9]|2\d)px\s/.test(contentBody));
check('content width 100%', /width:\s*100%/.test(contentBody) && /min-width:\s*0/.test(contentBody));
check('pre-wrap enabled', /white-space:\s*pre-wrap/.test(contentBody));
check('overflow-wrap enabled', /overflow-wrap:\s*anywhere/.test(contentBody) || /word-break:\s*break-word/.test(contentBody));
check('footer not absolute overlay', !/position:\s*absolute/.test(footerBody) && /flex:\s*0\s+0\s+30px/.test(footerBody));
check('input row not absolute overlay', !/position:\s*absolute/.test(inputBody) && /flex:\s*0\s+0\s+36px/.test(inputBody));
check('no terminal double scroll marker', !/\.terminal-output-content[^}]*overflow-y:\s*auto/s.test(css));
check('supervisor terminal no fold button', !html.includes('id="supervisor-toggle"') && !html.includes('展开/折叠') && !html.includes('>折叠<'));
check('auditor/builder/supervisor share base terminal style', ((html.match(/class="terminal-card panel-term-card/g) || []).length + (html.match(/class="panel-term-card terminal-card/g) || []).length) >= 3 && (html.match(/terminal-output-viewport/g) || []).length >= 3);
check('clear button preserved', ['auditor-clear', 'builder-clear', 'supervisor-clear'].every((id) => html.includes(`id="${id}"`)));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
