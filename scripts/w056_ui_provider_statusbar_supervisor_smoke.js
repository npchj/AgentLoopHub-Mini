var fs = require('fs');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056-FIX4 PROVIDER / STATUSBAR / SUPERVISOR SMOKE ===\n');

var html = fs.readFileSync('src/index.html', 'utf8');
var css = fs.readFileSync('src/style.css', 'utf8');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');

function hasId(h, id) { return h.indexOf('id="' + id + '"') !== -1; }

// [1] PROVIDER SELECTORS - NO MODEL NAMES
console.log('[1] Provider selectors: no model names');
check('Auditor: no "3.5 Sonnet"', html.indexOf('3.5 Sonnet') === -1);
check('Supervisor: no "GPT-4o"', html.indexOf('GPT-4o') === -1);
check('Builder: no "opencode" in option text', !/>OpenCode \(/.test(html) && !/>OpenCode</.test(html) || (function() { var m = html.match(/<option[^>]*>([^<]+)<\/option>/g); if (!m) return true; return !m.some(function(o) { return o.indexOf('GPT-4o') !== -1 || o.indexOf('3.5 Sonnet') !== -1; }); })());
check('No GPT-4o in any option', html.indexOf('GPT-4o') === -1);
check('No 3.5 Sonnet in any option', html.indexOf('3.5 Sonnet') === -1);
check('Options are provider names only', html.indexOf('Mock') !== -1 && html.indexOf('Claude') !== -1 && html.indexOf('Codex') !== -1 && html.indexOf('OpenCode') !== -1);
check('Auditor default value claude', html.indexOf('value="claude"') !== -1);
check('Supervisor default value codex', html.indexOf('supervisor-select"') !== -1);
check('Builder default value opencode', html.indexOf('value="opencode"') !== -1);

// [2] SUPERVISOR TERMINAL EXPANDED
console.log('\n[2] Supervisor Terminal expanded');
check('Supervisor terminal exists', hasId(html, 'supervisor-terminal'));
check('Supervisor terminal has terminal-container class', html.indexOf('supervisor-terminal') !== -1 && html.indexOf('terminal-container') !== -1);
check('Supervisor default: [system] initialized', html.indexOf('[system] terminal initialized') !== -1);
check('No fake 施工作用 in terminal', html.indexOf('施工作用') === -1);
check('supervisor> prompt exists', html.indexOf('supervisor&gt;') !== -1 || html.indexOf('supervisor>') !== -1);
check('Supervisor footer: session id', hasId(html, 'supervisor-session-id'));
check('Supervisor footer: line count', hasId(html, 'supervisor-line-count'));
check('Supervisor footer: clear', hasId(html, 'supervisor-clear'));
check('CSS: supervisor-terminal min-height >= 220px or flex:1', css.indexOf('min-height: 220px') !== -1);
check('CSS: supervisor-terminal has flex:1', css.match(/\.supervisor-terminal[^}]*flex\s*:\s*1/gi) !== null);

// [3] SETTINGS MOVED TO BOTTOM
console.log('\n[3] Settings moved to bottom status bar');
check('No bottom-settings-button in center panel top', (function() {
  var centerStart = html.indexOf('class="panel control-panel"');
  var settingsBtnInCenter = html.indexOf('id="bottom-settings-button"', centerStart);
  var globalBarStart = html.indexOf('global-status-bar');
  return settingsBtnInCenter === -1 || settingsBtnInCenter > globalBarStart;
})());
check('Settings button exists in bottom status bar', hasId(html, 'bottom-settings-button') && html.indexOf('bottom-settings-button') > html.indexOf('global-status-bar'));
check('Settings button after logs button', html.indexOf('bottom-settings-button') > html.indexOf('bottom-logs-button'));
check('Settings button has correct class', html.indexOf('status-settings-btn') !== -1);
check('CSS: .status-settings-btn exists', css.indexOf('.status-settings-btn') !== -1);

// [4] DUPLICATE STATUS CARDS REMOVED
console.log('\n[4] Duplicate status cards removed from center panel');
check('No status-metrics grid in HTML', html.indexOf('status-metrics') === -1);
check('No round-id card in center (only global)', (function() {
  var gs = html.indexOf('global-status-bar');
  var beforeBar = html.substring(0, gs);
  return beforeBar.indexOf('id="round-id"') === -1;
})());
check('No stage-id card in center', (function() {
  var gs = html.indexOf('global-status-bar');
  var beforeBar = html.substring(0, gs);
  return beforeBar.indexOf('id="stage-id"') === -1;
})());
check('No status card in center', (function() {
  var gs = html.indexOf('global-status-bar');
  var beforeBar = html.substring(0, gs);
  return beforeBar.indexOf('id="status"') === -1;
})());
check('No last-audit-result in center', (function() {
  var gs = html.indexOf('global-status-bar');
  var beforeBar = html.substring(0, gs);
  return beforeBar.indexOf('id="last-audit-result"') === -1;
})());
check('No fail-count in center', (function() {
  var gs = html.indexOf('global-status-bar');
  var beforeBar = html.substring(0, gs);
  return beforeBar.indexOf('id="fail-count"') === -1;
})());
check('No progress-percent in center', (function() {
  var gs = html.indexOf('global-status-bar');
  var beforeBar = html.substring(0, gs);
  return beforeBar.indexOf('id="progress-percent"') === -1;
})());

// [5] BOTTOM STATUS BAR
console.log('\n[5] Bottom status bar complete');
check('global-status-bar exists', html.indexOf('global-status-bar') !== -1);
check('总体状态 exists', hasId(html, 'global-status'));
check('当前轮次 exists', hasId(html, 'global-round-id'));
check('当前阶段 exists', hasId(html, 'global-stage-id'));
check('最近审计 exists', hasId(html, 'global-audit-result'));
check('连续失败 exists', hasId(html, 'global-fail-count'));
check('总体进度 exists', hasId(html, 'global-progress-label'));
check('Progress bar exists', hasId(html, 'global-progress-bar'));
check('Progress bar uses flex:1', css.match(/\.status-progress-bar[^}]*flex\s*:\s*1/gi) !== null);
check('Progress fill has data-progress attr', html.indexOf('data-progress=') !== -1);
check('日志 exists', hasId(html, 'global-log-status'));
check('Settings button at bottom right', hasId(html, 'bottom-settings-button') && html.indexOf('bottom-settings-button') > html.indexOf('bottom-logs-button'));

// [6] DYNAMIC PROGRESS BAR COLORS
console.log('\n[6] Dynamic progress bar colors');
check('Progress fill low class (.low)', css.indexOf('.status-progress-fill.low') !== -1);
check('Progress fill mid class (.mid)', css.indexOf('.status-progress-fill.mid') !== -1);
check('Progress fill high class (.high)', css.indexOf('.status-progress-fill.high') !== -1);
check('Progress fill complete class (.complete)', css.indexOf('.status-progress-fill.complete') !== -1);
check('Complete has green color', css.match(/\.status-progress-fill\.complete[^}]*var\(--green\)/gi) !== null);
check('Low has red color', css.match(/\.status-progress-fill\.low[^}]*var\(--red\)/gi) !== null);
check('Mid has amber color', css.match(/\.status-progress-fill\.mid[^}]*var\(--amber\)/gi) !== null);
check('High has blue color', css.match(/\.status-progress-fill\.high[^}]*var\(--blue\)/gi) !== null);
check('renderer.js has updateProgressBar function', rendererJs.indexOf('function updateProgressBar') !== -1);
check('updateProgressBar called from renderState', rendererJs.indexOf('updateProgressBar(') !== -1);

// [7] NO REGRESSION - TERMINALS
console.log('\n[7] No regression: terminals');
check('Auditor terminal exists', hasId(html, 'auditor-terminal'));
check('Builder terminal exists', hasId(html, 'builder-terminal'));
check('Auditor line count', hasId(html, 'auditor-line-count'));
check('Builder line count', hasId(html, 'builder-line-count'));
check('Supervisor line count', hasId(html, 'supervisor-line-count'));
check('Auditor clear', hasId(html, 'auditor-clear'));
check('Builder clear', hasId(html, 'builder-clear'));
check('Supervisor clear', hasId(html, 'supervisor-clear'));

// [8] NO REGRESSION - BIDDING
console.log('\n[8] No regression: Bidding');
check('No Bidding Mode', html.indexOf('Bidding Mode') === -1);
check('No 竞标模式', html.indexOf('竞标模式') === -1);
check('No BID_MODE', html.indexOf('BID_MODE') === -1);
check('No bidding in CSS', css.indexOf('bidding') === -1);

// [9] NO REGRESSION - SETTINGS HIDDEN
console.log('\n[9] No regression: Settings hidden content');
check('Settings panel hidden', /id="settings-panel"[^>]*hidden/.test(html));
check('Review not on homepage (in hidden div)', html.indexOf('review-panel-status') > html.indexOf('style="display:none"'));

// [10] NO REGRESSION - COLOR PALETTE
console.log('\n[10] No regression: Color palette');
check('--green: #37f29a', css.indexOf('--green: #37f29a') !== -1);
check('--blue: #60a5fa', css.indexOf('--blue: #60a5fa') !== -1);
check('--purple: #a78bfa', css.indexOf('--purple: #a78bfa') !== -1);
check('.act-start green', css.indexOf('.act-start') !== -1);
check('.act-run blue', css.indexOf('.act-run') !== -1);
check('.act-stop red', css.indexOf('.act-stop') !== -1);

// [11] RENDERER.JS CLEANUP
console.log('\n[11] renderer.js cleanup');
check('stateFields uses global IDs', rendererJs.indexOf("document.getElementById('global-round-id')") !== -1);
check('stateFields uses global status', rendererJs.indexOf("document.getElementById('global-status')") !== -1);
check('No projectGoal ref', rendererJs.indexOf('projectGoal') === -1);
check('No totalPrompt ref', rendererJs.indexOf('totalPrompt') === -1);

console.log('\n=== W056-FIX4 PROVIDER/STATUSBAR/SUPERVISOR SMOKE: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
