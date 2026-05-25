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
const css = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const terminalPanel = fs.readFileSync(path.join(root, 'src', 'terminal', 'terminalPanel.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');

function block(source, selector) {
  const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{[^}]*\\}', 'm');
  const match = source.match(re);
  return match ? match[0] : '';
}

const mainGrid = block(css, '.main-grid');
const panel = block(css, '.panel');
const appShell = block(css, '.app-shell');
const terminalContainer = block(css, '.terminal-container');
const progressFill = block(css, '.status-progress-fill');
const runningFill = block(css, '.status-progress-fill.running');
const blockedFill = block(css, '.status-progress-fill.blocked');
const progressText = block(css, '.status-progress-text');

check('main layout allows children to shrink',
  appShell.includes('min-width: 0') &&
  appShell.includes('min-height: 0') &&
  mainGrid.includes('min-width: 0') &&
  mainGrid.includes('min-height: 0') &&
  panel.includes('min-width: 0') &&
  panel.includes('min-height: 0'));

check('main grid no longer forces wide outer overflow',
  !mainGrid.includes('min-width: 1240px') &&
  mainGrid.includes('overflow: hidden') &&
  mainGrid.includes('minmax(280px'));

check('terminal output is contained and wraps long fallback text',
  terminalContainer.includes('overflow: hidden') &&
  css.includes('white-space: pre-wrap') &&
  css.includes('overflow-wrap: anywhere') &&
  css.includes('scrollbar-gutter: stable'));

check('xterm resize uses ResizeObserver with debounce',
  terminalPanel.includes('new ResizeObserver') &&
  terminalPanel.includes('scheduleFitTerminal') &&
  terminalPanel.includes('clearTimeout(resizeTimer)') &&
  terminalPanel.includes('window.agentLoopHub.pty.resize') &&
  terminalPanel.includes('lastFit.cols === dims.cols'));

check('progress bar is determinate with stable track',
  css.includes('.status-progress-bar') &&
  css.includes('width: 210px') &&
  progressFill.includes('transition: width') &&
  renderer.includes('buildProgressModel') &&
  renderer.includes('bar.style.width = model.percent'));

check('running progress keeps determinate width with subtle activity',
  runningFill.includes('background-size') &&
  css.includes('.status-progress-fill.active') &&
  css.includes('@keyframes progress-scan') &&
  !renderer.includes("case 'RUNNING':\n      bar.style.width = '100%'"));

check('blocked and completed progress stop activity',
  blockedFill.includes('background: var(--red)') &&
  !blockedFill.includes('animation') &&
  renderer.includes("case 'BLOCKED':") &&
  renderer.includes("case 'NEEDS_REVIEW':") &&
  renderer.includes("case 'COMPLETED':") &&
  renderer.includes("bar.className = 'status-progress-fill complete'"));

check('progress text shows round/planned/extended semantics',
  renderer.includes("'Round ' + current + ' / ' + planned") &&
  renderer.includes("' / ' + planned + ' planned · Extended Round '") &&
  renderer.includes('displayReason') &&
  renderer.includes("'COMPLETED'") &&
  renderer.includes("'NEEDS_REVIEW'") &&
  progressText.includes('text-overflow: ellipsis'));

check('UI state labels distinguish planning execution review verification',
  renderer.includes("PLANNING: 'Planning'") &&
  renderer.includes("BUILDER_ROUND: 'Executing Step'") &&
  renderer.includes("AUDITOR_REVIEW: 'Reviewing'") &&
  renderer.includes("VERIFICATION_REVIEW: 'Verifying'") &&
  renderer.includes("EXTENDED: 'Extended'"));

check('backend exposes semantic loop state for progress UI',
  main.includes('semanticLoopStatus') &&
  main.includes('plannedRounds') &&
  main.includes('executionRound') &&
  main.includes('planStep') &&
  main.includes('reviewTarget') &&
  main.includes('extendedReason'));

console.log('\nw086 ui layout progress smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
