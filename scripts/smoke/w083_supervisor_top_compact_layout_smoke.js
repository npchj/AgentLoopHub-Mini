// W083: Supervisor top area should stay compact and avoid action-bar clipping.

var fs = require('fs');

var css = fs.readFileSync('src/style.css', 'utf8');
var html = fs.readFileSync('src/index.html', 'utf8');

var passed = 0;
var failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failed++;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

function ruleBody(selector) {
  var escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var match = css.match(new RegExp(escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm'));
  return match ? match[1] : '';
}

function numberFrom(body, prop) {
  var escaped = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var match = body.match(new RegExp(escaped + '\\s*:\\s*([0-9.]+)px'));
  return match ? Number(match[1]) : NaN;
}

var actionBody = ruleBody('.action-bar');
var actBtnBody = ruleBody('.act-btn');
var statusAreaBody = ruleBody('.supervisor-status-area');
var connectBlockBody = ruleBody('.supervisor-connect-block');

var minColMatch = actionBody.match(/repeat\(6,\s*minmax\(([0-9.]+)px,\s*1fr\)\)/);
var minCol = minColMatch ? Number(minColMatch[1]) : NaN;
var actionGap = numberFrom(actionBody, 'gap');
var actionMinWidth = (minCol * 6) + (actionGap * 5);

check('action bar exists after supervisor status area',
  html.indexOf('supervisor-status-area') >= 0 && html.indexOf('class="action-bar"') > html.indexOf('supervisor-status-area'));
check('action bar minimum width fits center content',
  actionMinWidth <= 442,
  'min=' + actionMinWidth + 'px');
check('action buttons compact height',
  numberFrom(actBtnBody, 'height') <= 32 && numberFrom(actBtnBody, 'min-height') <= 30,
  actBtnBody.trim().replace(/\s+/g, ' '));
check('action buttons use compact padding',
  numberFrom(actBtnBody, 'padding') === 0 || /padding:\s*0\s+6px/.test(actBtnBody));
check('supervisor status area has no extra bottom gap',
  /margin-bottom:\s*0\b/.test(statusAreaBody));
check('supervisor status area compact line height',
  /line-height:\s*1\.35\b/.test(statusAreaBody));
check('supervisor connect block has no vertical padding',
  /padding:\s*0\b/.test(connectBlockBody));
check('legacy CSS variable aliases are defined',
  css.indexOf('--border-color: var(--border-soft);') >= 0 &&
  css.indexOf('--text-primary: var(--text-main);') >= 0 &&
  css.indexOf('--bg-input: var(--bg-terminal);') >= 0);

console.log('w083 supervisor top compact layout smoke: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
