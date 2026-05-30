const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

function cssRule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm'));
  return match ? match[1] : '';
}

const progressGroupMatch = html.match(/<div class="status-item progress-group" id="global-progress-group">([\s\S]*?)<\/div>\s*<\/div>/);
const progressGroup = progressGroupMatch ? progressGroupMatch[0] : '';
const progressBarRule = cssRule('.status-progress-bar');
const progressGroupRule = cssRule('.progress-group');
const statusActionsRule = cssRule('.status-actions');

const widthMatch = progressBarRule.match(/\bwidth\s*:\s*(\d+)px/);
const flexWidthMatch = progressBarRule.match(/\bflex\s*:\s*0\s+0\s+(\d+)px/);
const maxWidthMatch = progressBarRule.match(/\bmax-width\s*:\s*(\d+)px/);
const barWidth = Number(widthMatch && widthMatch[1] || flexWidthMatch && flexWidthMatch[1] || 9999);
const maxWidth = Number(maxWidthMatch && maxWidthMatch[1] || 9999);

console.log('\n=== W056 FIX19 BOTTOM PROGRESS COMPACT SMOKE ===\n');

check('progress group exists', html.includes('id="global-progress-group"') && css.includes('.progress-group'));
check('progress label and bar share same DOM group', progressGroup.includes('id="global-progress-label"') && progressGroup.includes('id="global-progress-bar"'));
check('progress bar width is at most 200px', barWidth <= 200 && maxWidth <= 200);
check('progress group is compact and does not flex across footer', /flex\s*:\s*0\s+0\s+auto/.test(progressGroupRule));
check('clear/log/settings buttons remain visible in footer DOM', ['bottom-reset-project', 'bottom-logs-button', 'bottom-settings-button'].every((id) => html.includes(`id="${id}"`)));
check('clear/log/settings buttons are grouped at far right', html.includes('class="status-actions"') && /margin-left\s*:\s*auto/.test(statusActionsRule) && /justify-content\s*:\s*flex-end/.test(statusActionsRule));
check('round value keeps five-character reserve', /\.round-value,\s*[\r\n\s]*\.audit-value,\s*[\r\n\s]*\.failure-value\s*\{[\s\S]*?min-width:\s*5ch/.test(css));
check('stage value can hold P99999', /\.stage-value\s*\{[\s\S]*?min-width:\s*7ch/.test(css));
check('status values use tabular numeric display', css.includes('font-variant-numeric: tabular-nums'));
check('99999/P99999/PASS9/99999 reserve is not replaced by progress flex', !/\.progress-area\s*\{[\s\S]*?flex:\s*1\s+1\s+auto/.test(css));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
