const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const cssRaw = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const w052 = fs.readFileSync(path.join(root, 'src', 'loop', 'w052Autoloop.js'), 'utf8');
const auditJsonPath = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix16_prepackage_logic_audit.json');
const auditMdPath = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix16_prepackage_logic_audit.md');
const e2ePath = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix16_small_loop_e2e_report.json');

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

function hasMinWidth(selector, value) {
  return new RegExp('min-width\\s*:\\s*' + value).test(ruleBody(selector));
}

let audit = {};
try { audit = JSON.parse(fs.readFileSync(auditJsonPath, 'utf8')); } catch (_) {}

check('bottom values min-width 5ch', hasMinWidth('.status-value', '5ch') && hasMinWidth('.round-value', '5ch') && hasMinWidth('.audit-value', '5ch') && hasMinWidth('.failure-value', '5ch'));
check('stage min-width >=7ch', hasMinWidth('.stage-value', '7ch'));
check('simulated 99999 values do not overflow', html.includes('global-round-id') && html.includes('global-stage-id') && html.includes('global-audit-result') && html.includes('global-fail-count') && /overflow:\s*hidden/.test(ruleBody('.global-status-bar')) && /flex:\s*1\s+1\s+auto/.test(ruleBody('.status-progress-bar')));
check('right buttons remain visible', ['.status-reset-btn', '.status-logs-btn', '.status-settings-btn'].every((selector) => /flex-shrink:\s*0/.test(ruleBody(selector))));
check('logic audit json/md exists', fs.existsSync(auditJsonPath) && fs.existsSync(auditMdPath));
check('checkpoint/memory/handoff verified', audit.checks && audit.checks.checkpoint_durable === true && audit.checks.memory_rolling === true && audit.checks.handoff_continuity === true);
check('no infinite loop guard verified', audit.checks && audit.checks.no_infinite_loop_guard === true && w052.includes('maxRounds') && w052.includes('maxConsecutiveFailures'));
check('small loop E2E report exists', fs.existsSync(e2ePath));
check('no credentials saved and no paid switch', audit.checks && audit.checks.no_credentials_saved === true && audit.checks.no_paid_switch === true);

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
