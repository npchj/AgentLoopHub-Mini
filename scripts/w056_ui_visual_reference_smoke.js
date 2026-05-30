var fs = require('fs');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056-FIX3 UI VISUAL REFERENCE SMOKE ===\n');

var html = fs.readFileSync('src/index.html', 'utf8');
var css = fs.readFileSync('src/style.css', 'utf8');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');
var mainJs = fs.existsSync('electron/main.js') ? fs.readFileSync('electron/main.js', 'utf8') : '';

function hasId(h, id) { return h.indexOf('id="' + id + '"') !== -1; }
function inCss(s) { return css.indexOf(s) !== -1; }

// [1] NO PREVIEW
console.log('[1] No Preview button or panel on homepage');
check('No topbar-preview button in HTML', html.indexOf('topbar-preview') === -1);
check('No preview-panel in HTML', html.indexOf('preview-panel') === -1);
check('No preview-close in HTML', html.indexOf('preview-close') === -1);
check('No topbar-preview in renderer.js', rendererJs.indexOf('topbar-preview') === -1);
check('No preview-panel in renderer.js', rendererJs.indexOf('preview-panel') === -1);
check('No preview-close in renderer.js', rendererJs.indexOf('preview-close') === -1);

// [2] PANEL TITLES
console.log('\n[2] Panel titles');
check('Supervisor console title exists', html.indexOf('title-control') !== -1 && html.indexOf('\u63a7\u5236\u53f0</h1>') !== -1);
check('Reviewer slot title exists', html.indexOf('Reviewer (Slot)</h1>') !== -1);
check('Worker slot title exists', html.indexOf('Worker (Slot)</h1>') !== -1);

// [3] PROVIDER SELECTORS AT TOP
console.log('\n[3] Auditor/Builer provider selectors at top');
var auditorSelectorPos = html.indexOf('id="auditor-select"');
var auditorTerminalPos = html.indexOf('id="auditor-terminal"');
check('Auditor selector before terminal', auditorSelectorPos > 0 && auditorSelectorPos < auditorTerminalPos);

var builderSelectorPos = html.indexOf('id="builder-select"');
var builderTerminalPos = html.indexOf('id="builder-terminal"');
check('Builder selector before terminal', builderSelectorPos > 0 && builderSelectorPos < builderTerminalPos);

// [4] READY BADGES
console.log('\n[4] READY badges');
check('Auditor READY badge exists', html.indexOf('auditor-status-badge') !== -1 && html.indexOf('READY') !== -1);
check('Builder READY badge exists', html.indexOf('builder-status-badge') !== -1);
check('Badge dot CSS exists', inCss('.badge-dot'));
check('Badge pill capsule style', inCss('border-radius: 10px') || inCss('border-radius:10px'));

// [5] TERMINALS EXIST
console.log('\n[5] Terminals exist');
check('Auditor terminal exists', hasId(html, 'auditor-terminal'));
check('Builder terminal exists', hasId(html, 'builder-terminal'));
check('Supervisor terminal exists', hasId(html, 'supervisor-terminal'));

// [6] TERMINAL DEFAULT CONTENT
console.log('\n[6] Terminal default content');
check('Auditor default: [system] initialized', html.indexOf('[system] terminal initialized') !== -1);
check('Auditor default: waiting for connection', html.indexOf('waiting for connection') !== -1);
check('No fake 审计角色 in terminal', html.indexOf('审计角色') === -1);
check('auditor> prompt exists', html.indexOf('auditor&gt;') !== -1 || html.indexOf('auditor>') !== -1);

check('Builder default: [system] initialized', html.match(/\[system\] terminal initialized/g).length >= 3);
check('No fake 施工角色 in terminal', html.indexOf('施工角色') === -1);
check('builder> prompt exists', html.indexOf('builder&gt;') !== -1 || html.indexOf('builder>') !== -1);

check('Supervisor default: [system] initialized', html.match(/\[system\] terminal initialized/g).length >= 3);
check('No fake 施工作用 in terminal', html.indexOf('施工作用') === -1);
check('supervisor> prompt exists', html.indexOf('supervisor&gt;') !== -1 || html.indexOf('supervisor>') !== -1);

// [7] MERGED TEXTAREAS
console.log('\n[7] Merged textareas (project-goal/total-prompt removed)');
check('project-plan textarea exists (merged)', hasId(html, 'project-plan'));
check('Label: 项目方案 / 目标 / 总提示词', html.indexOf('项目方案 / 目标 / 总提示词') !== -1);
check('project-goal textarea REMOVED', html.indexOf('id="project-goal"') === -1);
check('total-prompt textarea REMOVED', html.indexOf('id="total-prompt"') === -1);
check('renderer.js no projectGoal ref', rendererJs.indexOf('projectGoal') === -1);
check('renderer.js no totalPrompt ref', rendererJs.indexOf('totalPrompt') === -1);

// [8] DECOMPOSITION PROMPT
console.log('\n[8] Decomposition prompt');
check('decompose-prompt exists', hasId(html, 'decompose-prompt'));
check('Label: 分解提示词', html.indexOf('分解提示词') !== -1);

// [9] PERMISSION CONTROL
console.log('\n[9] Permission control');
check('permission-select exists', hasId(html, 'permission-select'));
check('state-only note exists', html.indexOf('state-only') !== -1);

// [10] SIX CONTROL BUTTONS
console.log('\n[10] Six control buttons');
check('start-loop button', hasId(html, 'start-loop'));
check('run-one-round button', hasId(html, 'run-one-round'));
check('pause-loop button', hasId(html, 'pause-loop'));
check('resume-loop button', hasId(html, 'resume-loop'));
check('stop-loop button', hasId(html, 'stop-loop'));
check('manual-takeover button', hasId(html, 'manual-takeover'));

// [11] COLOR-CODED BUTTONS IN CSS
console.log('\n[11] Color-coded buttons in CSS');
check('Start button: green themed (.act-start)', inCss('.act-start') && inCss('var(--green)'));
check('Run button: blue themed (.act-run)', inCss('.act-run') && inCss('var(--blue)'));
check('Pause button: amber themed (.act-pause)', inCss('.act-pause') && inCss('var(--amber)'));
check('Resume button: styled (.act-resume)', inCss('.act-resume'));
check('Stop button: red themed (.act-stop)', inCss('.act-stop') && inCss('var(--red)'));
check('Takeover button: purple themed (.act-takeover)', inCss('.act-takeover') && inCss('var(--purple)'));

// [12] BOTTOM GLOBAL STATUS BAR
console.log('\n[12] Bottom global status bar');
check('global-status-bar exists', html.indexOf('global-status-bar') !== -1);
check('7 status items', hasId(html, 'global-status') && hasId(html, 'global-round-id') && hasId(html, 'global-stage-id') && hasId(html, 'global-audit-result') && hasId(html, 'global-fail-count') && hasId(html, 'global-progress-label') && hasId(html, 'global-log-status'));
check('Progress bar exists', html.indexOf('status-progress-bar') !== -1 || html.indexOf('global-progress-bar-fill') !== -1);
check('Log dot CSS exists', inCss('.log-dot'));
check('Status bar styled in CSS', inCss('.global-status-bar'));

// [13] SESSION IDs
console.log('\n[13] Session IDs');
check('Auditor session id', hasId(html, 'auditor-session-id'));
check('Builder session id', hasId(html, 'builder-session-id'));
check('Supervisor session id', hasId(html, 'supervisor-session-id'));

// [14] LINE COUNTS INDEPENDENT
console.log('\n[14] Line counts independent');
check('auditor-line-count', hasId(html, 'auditor-line-count'));
check('builder-line-count', hasId(html, 'builder-line-count'));
check('supervisor-line-count', hasId(html, 'supervisor-line-count'));

// [15] CLEAR BUTTONS INDEPENDENT
console.log('\n[15] Clear buttons independent');
check('auditor-clear', hasId(html, 'auditor-clear'));
check('builder-clear', hasId(html, 'builder-clear'));
check('supervisor-clear', hasId(html, 'supervisor-clear'));

// [16] SETTINGS HIDDEN CONTENT
console.log('\n[16] Settings hidden content not on homepage');
check('Settings panel has hidden attribute', /id="settings-panel"[^>]*hidden/.test(html));
check('Memory editor in Settings only', hasId(html, 'settings-memory-editor'));
check('Handoff editor in Settings only', hasId(html, 'settings-handoff-editor'));
check('Next prompt editor in Settings only', hasId(html, 'settings-next-prompt-editor'));
check('Provider Doctor in Settings', hasId(html, 'settings-provider-doctor-info'));

// [17] NO BIDDING MODE
console.log('\n[17] No Bidding Mode');
check('No Bidding Mode in HTML', html.indexOf('Bidding Mode') === -1);
check('No 竞标模式 in HTML', html.indexOf('竞标模式') === -1);
check('No topbar-bidding in HTML', html.indexOf('topbar-bidding') === -1);
check('No BID_MODE in HTML', html.indexOf('BID_MODE') === -1);
check('No bidding in CSS', css.indexOf('bidding') === -1);
check('No Bidding in renderer.js', rendererJs.indexOf('Bidding') === -1);

// [18] CSS COLOR VARIABLES
console.log('\n[18] CSS color variables');
check('--bg-page: #05080d', inCss('--bg-page: #05080d'));
check('--green: #37f29a', inCss('--green: #37f29a'));
check('--green-2: #22c55e', inCss('--green-2: #22c55e'));
check('--green-bg defined', inCss('--green-bg:'));
check('--blue: #60a5fa', inCss('--blue: #60a5fa'));
check('--blue-2: #3b82f6', inCss('--blue-2: #3b82f6'));
check('--blue-bg defined', inCss('--blue-bg:'));
check('--purple: #a78bfa', inCss('--purple: #a78bfa'));
check('--purple-2: #8b5cf6', inCss('--purple-2: #8b5cf6'));
check('--purple-bg defined', inCss('--purple-bg:'));
check('--amber: #facc15', inCss('--amber: #facc15'));
check('--amber-bg defined', inCss('--amber-bg:'));
check('--red: #ef4444', inCss('--red: #ef4444'));
check('--red-bg defined', inCss('--red-bg:'));

// [19] DARK THEME
console.log('\n[19] Dark theme');
check('color-scheme: dark', css.indexOf('color-scheme: dark') !== -1);
check('Dark page background', inCss('--bg-page: #05080d'));
check('Dark panel background', inCss('--bg-panel: #0b1118'));
check('Dark terminal background', inCss('--bg-terminal: #02060a'));
check('Radial gradient background', inCss('radial-gradient'));

// [20] PANEL STYLING
console.log('\n[20] Panel styling');
check('Panel border-radius: 10px', inCss('border-radius: 10px'));
check('Panel box-shadow', inCss('box-shadow:'));
check('Panel border color', inCss('var(--border-soft)'));

// [21] TITLE COLORS
console.log('\n[21] Title colors');
check('.title-auditor green', inCss('.title-auditor') && css.indexOf('.title-auditor { color: var(--green); }') !== -1);
check('.title-control blue', inCss('.title-control') && css.indexOf('.title-control { color: var(--blue); }') !== -1);
check('.title-builder purple', inCss('.title-builder') && css.indexOf('.title-builder { color: var(--purple); }') !== -1);

// [22] THREE-COLUMN GRID
console.log('\n[22] Three-column grid');
check('.main-grid uses grid-template-columns', inCss('grid-template-columns:') && inCss('minmax(360px'));
check('.main-grid overflow:hidden', css.match(/\.main-grid[^}]*overflow\s*:\s*hidden/gi) !== null);
check('Panel min-width:0', css.match(/\.panel[^}]*min-width\s*:\s*0/gi) !== null);

// [23] NATIVE MENU HIDDEN
console.log('\n[23] Native menu hidden');
check('Menu.setApplicationMenu(null) in main.js', mainJs.indexOf('Menu.setApplicationMenu(null)') !== -1);
check('Menu imported from electron', mainJs.indexOf('Menu } = require') !== -1);

// [24] FLOATING CLOSE X SCOPED TO MODAL
console.log('\n[24] Floating close X not always visible');
check('settings-close inside settings-panel', html.indexOf('settings-close') > html.indexOf('settings-panel'));
check('close-btn styled (only visible in settings)', inCss('.close-btn'));

// [25] TERMINAL CARD STYLING
console.log('\n[25] Terminal card styling');
check('.panel-term-card exists', inCss('.panel-term-card'));
check('.term-card-head exists', inCss('.term-card-head'));
check('.term-card-body exists', inCss('.term-card-body'));
check('Terminal cursor blink animation', inCss('@keyframes blink'));

// [26] CREDENTIALS & SECURITY
console.log('\n[26] Credentials & Security');
check('No credentials in HTML source', html.indexOf('api-key') === -1 && html.indexOf('token=') === -1);
check('CSP meta tag exists', html.indexOf('Content-Security-Policy') !== -1);

// SUMMARY
console.log('\n=== W056-FIX3 VISUAL REFERENCE SMOKE RESULTS: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
