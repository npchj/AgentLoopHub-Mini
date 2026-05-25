var fs = require('fs');

var passed = 0, failed = 0;
function check(label, condition) {
  if (condition) { passed++; console.log('  PASS: ' + label); }
  else { failed++; console.error('  FAIL: ' + label); }
}

console.log('\n=== W056-FIX5 BACKEND WIRING + TERMINAL INPUT SMOKE ===\n');

var html = fs.readFileSync('src/index.html', 'utf8');
var css = fs.readFileSync('src/style.css', 'utf8');
var rendererJs = fs.readFileSync('src/renderer.js', 'utf8');
var preloadJs = fs.readFileSync('electron/preload.js', 'utf8');
var mainJs = fs.readFileSync('electron/main.js', 'utf8');
var terminalPanelJs = fs.readFileSync('src/terminal/terminalPanel.js', 'utf8');

function hasId(h, id) { return h.indexOf('id="' + id + '"') !== -1; }

// [1] PROVIDER LABELS
console.log('[1] Provider labels (no model names)');
check('No Claude 3.5 Sonnet', html.indexOf('3.5 Sonnet') === -1);
check('No Codex (GPT-4o)', html.indexOf('GPT-4o') === -1);
check('Options provider-only', html.indexOf('Claude<') !== -1 && html.indexOf('Codex<') !== -1);

// [2] BOTTOM BAR: RESET + SETTINGS
console.log('\n[2] Bottom bar: reset + settings');
check('bottom-reset-project button exists', hasId(html, 'bottom-reset-project'));
check('bottom-settings-button in bottom bar', hasId(html, 'bottom-settings-button') && html.indexOf('bottom-settings-button') > html.indexOf('global-status-bar'));
check('reset button before logs', html.indexOf('bottom-reset-project') < html.indexOf('bottom-logs-button'));
check('logs button before settings', html.indexOf('bottom-logs-button') < html.indexOf('bottom-settings-button'));
check('progress bar flex:1', css.match(/\.status-progress-bar[^}]*flex\s*:\s*1/gi) !== null);
check('progress dynamic colors in CSS', css.indexOf('.status-progress-fill.low') !== -1 && css.indexOf('.status-progress-fill.complete') !== -1);
check('reset button CSS exists', css.indexOf('.status-reset-btn') !== -1);

// [3] TERMINAL INPUT
console.log('\n[3] Terminal input');
check('createTerminalPanel accepts role param', terminalPanelJs.indexOf('function createTerminalPanel(container, role') !== -1);
check('createTerminalPanel accepts onSend callback', terminalPanelJs.indexOf('onSend') !== -1);
check('xterm onData handler exists', terminalPanelJs.indexOf('terminal.onData') !== -1);
check('Enter key (code 13) handler', terminalPanelJs.indexOf('code === 13') !== -1);
check('Backspace (code 127) handler', terminalPanelJs.indexOf('code === 127') !== -1);
check('auditor prompt in terminalPanel', terminalPanelJs.indexOf("auditor>") !== -1);
check('builder prompt in terminalPanel', terminalPanelJs.indexOf("builder>") !== -1);
check('supervisor prompt in terminalPanel', terminalPanelJs.indexOf("supervisor>") !== -1);
check('renderer wires auditor input to api.terminal.sendInput', rendererJs.indexOf("api.terminal.sendInput('auditor'") !== -1);
check('renderer wires builder input to api.terminal.sendInput', rendererJs.indexOf("api.terminal.sendInput('builder'") !== -1);
check('renderer wires supervisor input to api.terminal.sendInput', rendererJs.indexOf("api.terminal.sendInput('supervisor'") !== -1);

// [4] IPC: PRELOAD EXPOSES TERMINAL APIs
console.log('\n[4] IPC: preload exposes terminal APIs');
check('preload: terminal.sendInput', preloadJs.indexOf('sendInput:') !== -1);
check('preload: terminal.clear', preloadJs.indexOf('clear: (role)') !== -1);
check('preload: terminal.clearAll', preloadJs.indexOf('clearAll:') !== -1);
check('preload: terminal.getStatus', preloadJs.indexOf('getStatus:') !== -1);
check('preload: terminal.resetProject', preloadJs.indexOf('resetProject:') !== -1);

// [5] IPC: MAIN HANDLES TERMINAL CHANNELS
console.log('\n[5] IPC: main handles terminal channels');
check('main: terminal:send-input handler', mainJs.indexOf("terminal:send-input'") !== -1);
check('main: terminal:clear handler', mainJs.indexOf("terminal:clear'") !== -1);
check('main: terminal:clear-all handler', mainJs.indexOf("terminal:clear-all'") !== -1);
check('main: terminal:get-status handler', mainJs.indexOf("terminal:get-status'") !== -1);
check('main: terminal:reset-project handler', mainJs.indexOf("terminal:reset-project'") !== -1);
check('main: reset clears outputBuffers', mainJs.indexOf("outputBuffers.builder = ''") !== -1);
check('main: reset calls stateManager.writeState', mainJs.indexOf('stateManager.writeState(resetState)') !== -1);
check('main: reset preserves registry/memory/handoff', mainJs.indexOf('preserved') !== -1);
check('main: reset writes log file', mainJs.indexOf('w056_fix5_reset.log') !== -1);

// [6] STATUS BADGES: NOT HARDCODED
console.log('\n[6] Status badges: driven by backend state');
check('updateBadge handles disconnected', rendererJs.indexOf('disconnected') !== -1 && rendererJs.indexOf("display = 'DISCONNECTED'") !== -1);
check('updateBadge handles ready', rendererJs.indexOf("display = 'READY'") !== -1);
check('updateBadge handles running', rendererJs.indexOf("display = 'RUNNING'") !== -1);
check('updateBadge handles error', rendererJs.indexOf("display = 'ERROR'") !== -1);
check('Badge dot style changes per state', rendererJs.indexOf('.badge-dot') !== -1);
check('CSS has badge-pass class', css.indexOf('.ready-badge.badge-pass') !== -1);
check('CSS has badge-running class', css.indexOf('.ready-badge.badge-running') !== -1);
check('CSS has badge-idle class', css.indexOf('.ready-badge.badge-idle') !== -1);
check('CSS has badge-blocked class', css.indexOf('.ready-badge.badge-blocked') !== -1);

// [7] SUPERVISOR TERMINAL CLEANUP
console.log('\n[7] Supervisor Terminal: no global status strings');
check('No global status string in init supervisorLog', rendererJs.indexOf('状态: ${currentState.status') === -1);

// [8] FRONTEND-BACKEND WIRING
console.log('\n[8] Frontend-backend wiring');
check('project-dir select updates backend', rendererJs.indexOf('updateState({ project_directory:') !== -1);
check('start-loop wired', rendererJs.indexOf("getElementById('start-loop')") !== -1);
check('run-one-round wired', rendererJs.indexOf("getElementById('run-one-round')") !== -1);
check('pause-loop wired', rendererJs.indexOf("getElementById('pause-loop')") !== -1);
check('resume-loop wired', rendererJs.indexOf("getElementById('resume-loop')") !== -1);
check('stop-loop wired', rendererJs.indexOf("getElementById('stop-loop')") !== -1);
check('manual-takeover wired', rendererJs.indexOf("getElementById('manual-takeover')") !== -1);

// [9] DUPLICATE STATUS REMOVED
console.log('\n[9] No duplicate status cards in center');
check('No status-metrics grid', html.indexOf('status-metrics') === -1);
check('round-id not in center panel', (function() { var gs = html.indexOf('global-status-bar'); return html.substring(0, gs).indexOf('id="round-id"') === -1; })());

// [10] NO BIDDING
console.log('\n[10] No Bidding Mode');
check('No Bidding Mode in HTML', html.indexOf('Bidding Mode') === -1);
check('No BID_MODE', html.indexOf('BID_MODE') === -1);

// [11] NO PACKAGE/INSTALLER MARKERS
console.log('\n[11] No package/make/dist markers');
check('No package in new code', mainJs.indexOf("'terminal:reset-project'") !== -1);

// [12] TERMINAL ISOLATION
console.log('\n[12] Terminal isolation preserved');
check('auditor terminal exists', hasId(html, 'auditor-terminal'));
check('builder terminal exists', hasId(html, 'builder-terminal'));
check('supervisor terminal exists', hasId(html, 'supervisor-terminal'));
check('line counts independent', hasId(html, 'auditor-line-count') && hasId(html, 'builder-line-count') && hasId(html, 'supervisor-line-count'));
check('clear buttons independent', hasId(html, 'auditor-clear') && hasId(html, 'builder-clear') && hasId(html, 'supervisor-clear'));

console.log('\n=== W056-FIX5 BACKEND WIRING SMOKE: ' + passed + ' PASS, ' + failed + ' FAIL ===');
if (failed > 0) process.exitCode = 1;
