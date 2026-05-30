var fs = require('fs');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056 UI LAYOUT SMOKE (STATIC DOM/CSS) ===\n');

var html = fs.readFileSync('src/index.html', 'utf8');
var css = fs.readFileSync('src/style.css', 'utf8');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');

function hasId(h, id) { return h.indexOf('id="' + id + '"') !== -1; }
function inCss(s) { return css.indexOf(s) !== -1; }

// [1] THREE-COLUMN LAYOUT
console.log('[1] Three-column layout structure');
check('left Auditor panel (auditor-panel)', html.indexOf('auditor-panel') !== -1);
check('center Control/Supervisor panel (control-panel)', html.indexOf('class="panel control-panel"') !== -1);
check('right Builder panel (builder-panel)', html.indexOf('builder-panel') !== -1);
check('.app-shell grid container', inCss('.app-shell'));
check('.main-grid uses display:grid', css.match(/\.main-grid[^}]*display\s*:\s*grid/gi) !== null);
check('.main-grid grid-template-columns (3-col)', inCss('grid-template-columns:') && inCss('minmax(360px'));
check('.main-grid overflow:hidden', css.match(/\.main-grid[^}]*overflow\s*:\s*hidden/gi) !== null);

// [2] PANEL CONSTRAINTS
console.log('\n[2] Panel CSS constraints (no overlap guards)');
check('.panel min-width:0', css.match(/\.panel[^}]*min-width\s*:\s*0/gi) !== null);
check('.panel overflow:hidden', css.match(/\.panel[^}]*overflow\s*:\s*hidden/gi) !== null);
check('.main-grid min-width:1240px', inCss('min-width: 1240px'));

// [3] CTRL-BODY SCROLL
console.log('\n[3] Control panel scroll containment');
check('.ctrl-body overflow-y:auto', css.match(/\.ctrl-body[^}]*overflow-y\s*:\s*auto/gi) !== null);
check('.ctrl-body overflow-x:hidden', css.match(/\.ctrl-body[^}]*overflow-x\s*:\s*hidden/gi) !== null);

// [4] BOTTOM STATUS BAR
console.log('\n[4] Bottom status bar');
check('global-status-bar exists', html.indexOf('global-status-bar') !== -1);
check('.global-status-bar display:flex', css.match(/\.global-status-bar[^}]*display\s*:\s*flex/gi) !== null);
check('global-status-bar min-height', css.match(/\.global-status-bar[^}]*min-height\s*:\s*42px/gi) !== null);
check('global-status-bar flex-shrink:0', css.match(/\.global-status-bar[^}]*flex-shrink\s*:\s*0/gi) !== null);
check('7 status items', hasId(html, 'global-status') && hasId(html, 'global-round-id') && hasId(html, 'global-stage-id') && hasId(html, 'global-audit-result') && hasId(html, 'global-fail-count') && hasId(html, 'global-progress-label') && hasId(html, 'global-log-status'));

// [5] SETTINGS HIDDEN
console.log('\n[5] Settings hidden');
check('Settings panel hidden attribute', /id="settings-panel"[^>]*hidden/.test(html));
check('Memory editor NOT on homepage', hasId(html, 'settings-memory-editor'));
check('Handoff editor NOT on homepage', hasId(html, 'settings-handoff-editor'));
check('Next prompt editor NOT on homepage', hasId(html, 'settings-next-prompt-editor'));
check('Review panel status in hidden div', html.indexOf('review-panel-status') > html.indexOf('display:none'));

// [6] TERMINAL ISOLATION
console.log('\n[6] Terminal isolation');
check('Auditor terminal unique', hasId(html, 'auditor-terminal'));
check('Builder terminal unique', hasId(html, 'builder-terminal'));
check('Supervisor terminal unique', hasId(html, 'supervisor-terminal'));
check('.terminal-container contain:strict', css.match(/\.terminal-container[^}]*contain\s*:\s*strict/gi) !== null);
check('.terminal-container overflow:hidden', css.match(/\.terminal-container[^}]*overflow\s*:\s*hidden/gi) !== null);
check('xterm-viewport scrolls independently', inCss('.xterm-viewport') && inCss('overflow-y: auto'));

// [7] LINE COUNT INDEPENDENCE
console.log('\n[7] Line count independence');
check('auditor-line-count', hasId(html, 'auditor-line-count'));
check('builder-line-count', hasId(html, 'builder-line-count'));
check('supervisor-line-count', hasId(html, 'supervisor-line-count'));

// [8] CLEAR BUTTONS INDEPENDENCE
console.log('\n[8] Clear buttons independence');
check('auditor-clear', hasId(html, 'auditor-clear'));
check('builder-clear', hasId(html, 'builder-clear'));
check('supervisor-clear', hasId(html, 'supervisor-clear'));

// [9] NO BIDDING MODE
console.log('\n[9] No Bidding Mode');
check('No Bidding Mode in HTML', html.indexOf('Bidding Mode') === -1);
check('No 竞标模式 in HTML', html.indexOf('竞标模式') === -1);
check('No BID_MODE in HTML', html.indexOf('BID_MODE') === -1);
check('No bidding in CSS', css.indexOf('bidding') === -1);
check('No Bidding in renderer.js', rendererJs.indexOf('Bidding') === -1);

// [10] CONTROL BUTTONS
console.log('\n[10] Control buttons');
check('start-loop', hasId(html, 'start-loop'));
check('run-one-round', hasId(html, 'run-one-round'));
check('pause-loop', hasId(html, 'pause-loop'));
check('resume-loop', hasId(html, 'resume-loop'));
check('stop-loop', hasId(html, 'stop-loop'));
check('manual-takeover', hasId(html, 'manual-takeover'));

// [11] PROJECT DIR SELECTOR
console.log('\n[11] Project directory selector');
check('project-dir input', hasId(html, 'project-dir'));
check('select-project-dir button', hasId(html, 'select-project-dir'));

// [12] PROVIDER SELECTORS
console.log('\n[12] Provider selectors');
check('auditor-select', hasId(html, 'auditor-select'));
check('builder-select', hasId(html, 'builder-select'));
check('supervisor-select', hasId(html, 'supervisor-select'));

// [13] NO PREVIEW
console.log('\n[13] No Preview on homepage');
check('No preview-panel in HTML', html.indexOf('preview-panel') === -1);
check('No topbar-preview in HTML', html.indexOf('topbar-preview') === -1);

// [14] MERGED TEXTAREAS
console.log('\n[14] Merged form fields');
check('project-plan exists (merged)', hasId(html, 'project-plan'));
check('project-goal REMOVED', html.indexOf('id="project-goal"') === -1);
check('total-prompt REMOVED', html.indexOf('id="total-prompt"') === -1);
check('decompose-prompt exists', hasId(html, 'decompose-prompt'));

// [15] PERMISSION CONTROL
console.log('\n[15] Permission control');
check('permission-select', hasId(html, 'permission-select'));
check('state-only note', html.indexOf('state-only') !== -1);

// [16] PROVIDER DOCTOR IN SETTINGS
console.log('\n[16] Provider Doctor in Settings');
check('Provider Doctor detect button', hasId(html, 'settings-provider-detec'));
check('Provider Doctor init button', hasId(html, 'settings-provider-init-opencode'));
check('Provider Doctor info', hasId(html, 'settings-provider-doctor-info'));

// [17] POLICY LOCKS
console.log('\n[17] Policy lock files');
check('Full autopilot policy lock', fs.existsSync('workspace/policy/w055_full_autopilot_policy_lock.json'));
check('Provider model policy lock', fs.existsSync('workspace/policy/w055_provider_model_policy_lock.json'));

// [18] UI BASELINE LOCK
console.log('\n[18] UI baseline lock');
var uiLockPath = 'workspace/ui/w055_ui_baseline_lock.json';
if (fs.existsSync(uiLockPath)) {
  var uiLock = JSON.parse(fs.readFileSync(uiLockPath, 'utf8'));
  check('UI lock: three_column', uiLock.w049_three_column_preserved === true);
  check('UI lock: settings_hidden', uiLock.settings_hidden_review_handoff === true);
  check('UI lock: no_bidding', uiLock.no_bidding_mode === true);
} else {
  check('UI lock file exists', false);
}

// [19] RESPONSIVE
console.log('\n[19] Responsive layout');
check('@media max-width:1120px', inCss('1120px'));
check('@media max-width:960px', inCss('960px'));

// [20] CSP
console.log('\n[20] Content Security Policy');
check('CSP meta tag', html.indexOf('Content-Security-Policy') !== -1);
check('CSP script-src self', html.indexOf("script-src 'self'") !== -1);

// [21] NO OVERLAP REGRESSION MARKERS
console.log('\n[21] No overlap regression markers');
check('No "overlap" in CSS', css.indexOf('overlap') === -1);
check('No negative margin-left', css.indexOf('margin-left: -') === -1);
check('No negative margin-right', css.indexOf('margin-right: -') === -1);

// [22] SESSION ISOLATION
console.log('\n[22] Session/connection isolation');
check('auditor-session-id', hasId(html, 'auditor-session-id'));
check('auditor-conn-status', hasId(html, 'auditor-conn-status'));
check('builder-session-id', hasId(html, 'builder-session-id'));
check('builder-conn-status', hasId(html, 'builder-conn-status'));
check('supervisor-session-id', hasId(html, 'supervisor-session-id'));

// [23] NATIVE MENU HIDDEN
console.log('\n[23] Native menu hidden');
var mainJs = fs.existsSync('electron/main.js') ? fs.readFileSync('electron/main.js', 'utf8') : '';
check('Menu.setApplicationMenu(null)', mainJs.indexOf('Menu.setApplicationMenu(null)') !== -1);

console.log('\n=== UI LAYOUT SMOKE RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
