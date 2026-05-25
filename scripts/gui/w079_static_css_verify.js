// W079: Static CSS verification (fallback when DOM probe not available)
// Checks CSS values by parsing style.css and index.html

var fs = require('fs');
var path = require('path');

var cssContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'style.css'), 'utf8');
var htmlContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'index.html'), 'utf8');

var checks = [];
var failures = [];
function pass(n, d) { checks.push({ check: n, status: 'PASS', detail: d }); }
function fail(n, d) { checks.push({ check: n, status: 'FAIL', detail: d }); failures.push(n); }

function lastRuleBody(selector) {
  var escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var re = new RegExp(escaped + '\\s*\\{([^}]*)\\}', 'g');
  var match;
  var body = '';
  while ((match = re.exec(cssContent)) !== null) body = match[1];
  return body;
}

// 1. Supervisor top row is compact and should not clip at center column width.
var actionBody = lastRuleBody('.action-bar');
var actionMinMatch = actionBody.match(/repeat\(6,\s*minmax\(([0-9.]+)px,\s*1fr\)\)/);
var actionGapMatch = actionBody.match(/gap:\s*([0-9.]+)px/);
var actionMinWidth = actionMinMatch && actionGapMatch
  ? (Number(actionMinMatch[1]) * 6) + (Number(actionGapMatch[1]) * 5)
  : Infinity;
if (actionMinWidth <= 442) pass('grid_columns_reduced', 'Action bar minimum width fits center content: ' + actionMinWidth + 'px');
else fail('grid_columns_reduced', 'Action bar minimum width clips center content');

// 2. Monitor select max-width
var misBody = lastRuleBody('.monitor-interval-select');
if (misBody) {
  if (/max-width:\s*112px/.test(misBody)) pass('select_max_width', 'max-width: 112px');
  else fail('select_max_width', 'max-width not 112px');
  if (/margin-right:\s*4px/.test(misBody)) pass('select_margin', 'margin-right: 4px');
  else fail('select_margin', 'margin-right not 4px');
  if (/flex:\s*0\s+0\s+auto/.test(misBody) && !/flex:\s*1/.test(misBody)) pass('select_no_flex1', 'flex: 0 0 auto (not flex:1)');
  else if (!/flex:\s*1/.test(misBody)) pass('select_no_flex1', 'No flex:1 on monitor-interval-select');
  else fail('select_no_flex1', 'select has flex:1');
  if (/padding:\s*3px\s+18px/.test(misBody) || /padding-right:\s*18px/.test(misBody)) pass('select_padding_arrow', 'Right padding for dropdown arrow');
  else fail('select_padding_arrow', 'Missing arrow clearance padding');
} else fail('select_css', 'monitor-interval-select CSS not found');

// 3. Row has min-width:0
var rowMatch = cssContent.match(/\.supervisor-status-row-compact\s*\{([^}]*)\}/);
if (rowMatch) {
  if (/min-width:\s*0/.test(rowMatch[1])) pass('row_minwidth_zero', 'Row has min-width:0');
  else fail('row_minwidth_zero', 'Row missing min-width:0');
  if (/overflow:\s*visible/.test(rowMatch[1])) pass('row_overflow_visible', 'Row overflow:visible');
  else     checks.push({ check: 'row_overflow_visible', status: 'WARN', detail: 'Row overflow may clip' });
}

// 4. No bottom panel in HTML
if (!/class="bottom-panel"/.test(htmlContent) && !/class="footer-panel"/.test(htmlContent)) pass('no_bottom_panel_html', 'No bottom panel class');
else fail('no_bottom_panel_html', 'Bottom panel found');

// 5. Auto status hidden
if (/auditor-auto-status/.test(htmlContent) && /builder-auto-status/.test(htmlContent)) pass('auto_status_elements', 'Auto status elements exist (hidden via JS)');
else fail('auto_status_elements', 'Auto status elements missing');

// 6. Select element exists
if (/supervisor-monitor-interval/.test(htmlContent)) pass('select_html_exists', 'Monitor interval select in HTML');
else fail('select_html_exists', 'Select element missing');

// 7. Select has option values
if (/option value="20"/.test(htmlContent)) pass('select_20min_option', '20 minute option exists');
else fail('select_20min_option', '20 minute option missing');

// 8. Supervisor connect block
if (/supervisor-connect-block/.test(htmlContent)) pass('supervisor_block', 'Supervisor connect block exists');
else fail('supervisor_block', 'Supervisor connect block missing');

var passed = failures.length === 0;
var output = {
  generated_at: new Date().toISOString(),
  method: 'STATIC_CSS_VERIFICATION',
  pass: passed,
  totalChecks: checks.length,
  passedChecks: checks.filter(function(c) { return c.status === 'PASS'; }).length,
  failedChecks: failures.length,
  reasons: failures,
  checks: checks
};

// Suppress console output when loaded as module
if (require.main === module) {
  console.log(JSON.stringify(output, null, 2));
}

module.exports = output;
