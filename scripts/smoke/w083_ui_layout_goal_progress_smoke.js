const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failed += 1;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

const root = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');

function between(source, startNeedle, endNeedle) {
  const start = source.indexOf(startNeedle);
  if (start < 0) return '';
  const end = source.indexOf(endNeedle, start);
  return source.slice(start, end >= 0 ? end : source.length);
}

const projectLine = between(html, 'class="project-dir-line"', '</div>');
const modal = between(html, 'id="goal-edit-modal"', '<!-- W082: Decompose prompt');
const permissionRow = between(html, 'class="compact-control-row permission-monitor-row"', '</div>');
const statusArea = between(html, 'id="supervisor-status-area"', '<div class="action-bar">');

check('project directory controls are one row',
  projectLine.includes('project-dir') &&
  projectLine.indexOf('project-dir') < projectLine.indexOf('select-project-dir') &&
  projectLine.indexOf('select-project-dir') < projectLine.indexOf('goal-edit-btn') &&
  css.includes('.project-dir-line') &&
  css.includes('grid-template-columns: auto minmax(120px, 1fr) auto auto'));

check('goal summary is hidden from main UI',
  !html.includes('id="goal-compact-bar"') &&
  html.includes('id="goal-compact-summary"') &&
  html.includes('id="goal-compact-summary" class="goal-summary-text" hidden') &&
  renderer.includes('summary.hidden = true') &&
  renderer.includes("summary.style.display = 'none'"));

check('goal clear button lives inside modal only',
  modal.includes('id="goal-clear-btn"') &&
  !projectLine.includes('goal-clear-btn') &&
  html.indexOf('id="goal-clear-btn"') > html.indexOf('id="goal-edit-modal"'));

check('permission and monitor controls share one row',
  permissionRow.includes('权限控制') &&
  permissionRow.includes('permission-select') &&
  permissionRow.includes('监控间隔') &&
  permissionRow.includes('supervisor-monitor-interval') &&
  css.includes('.permission-monitor-row'));

check('supervisor status label is compact',
  html.includes('class="ctrl-label supervisor-status-label">状态</span>') &&
  !html.includes('Supervisor 状态') &&
  !html.includes('Supervisor (Optional)'));

check('mode status mini-panel hidden but DOM retained',
  statusArea.includes('supervisor-mode-badge') &&
  statusArea.includes('SUPERVISOR_AGENT') &&
  css.includes('.supervisor-status-area') &&
  css.includes('display: none !important'));

check('running progress uses animated scan and dynamic renderer path',
  css.includes('.status-progress-fill.running') &&
  css.includes('progress-scan') &&
  renderer.includes("case 'RUNNING':") &&
  renderer.includes('updateProgressBarDynamic(status') &&
  renderer.includes("case 'RUNTIME_ERROR':") &&
  renderer.includes('progressPercentText') &&
  !renderer.includes("text.textContent = 'RUNNING'"));

check('finished and abnormal progress states are explicit',
  renderer.includes("case 'FINISHED':") &&
  renderer.includes("bar.className = 'status-progress-fill complete'") &&
  renderer.includes("case 'BLOCKED':") &&
  renderer.includes("case 'HUMAN_REQUIRED':") &&
  renderer.includes("bar.className = 'status-progress-fill blocked'") &&
  renderer.includes("bar.className = 'status-progress-fill error'") &&
  renderer.includes('formatGlobalStatusLabel') &&
  renderer.includes("FINISHED: 'Completed'"));

check('three terminal panels are xterm-backed',
  renderer.includes("auditor: createTerminalPanel") &&
  renderer.includes("builder: createTerminalPanel") &&
  renderer.includes("supervisor: createTerminalPanel") &&
  html.includes('id="auditor-terminal"') &&
  html.includes('id="supervisor-terminal"') &&
  html.includes('id="builder-terminal"'));

check('supervisor pty stream is not hidden by worker reviewer auto logs',
  renderer.includes('isAutoPtyRoleStream = isAutoPty && role !==') &&
  renderer.includes("role !== 'supervisor'"));

check('compact supervisor controls avoid clipping',
  css.includes('.supervisor-top-controls') &&
  css.includes('.supervisor-provider-row') &&
  css.includes('.supervisor-status-badge') &&
  css.includes('min-width: 78px') &&
  css.includes('.connect-supervisor-inline') &&
  css.includes('min-width: 48px'));

console.log('\nw083 ui layout goal progress smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
