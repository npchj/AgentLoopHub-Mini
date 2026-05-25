const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const lifecycle = fs.readFileSync(path.join(root, 'src', 'loop', 'runLifecycle.js'), 'utf8');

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

function handlerBody(source, id) {
  const idx = source.indexOf("document.getElementById('" + id + "')");
  if (idx < 0) return '';
  const next = source.indexOf("document.getElementById('", idx + 1);
  return source.slice(idx, next < 0 ? source.length : next);
}

console.log('\n=== W056 FIX20 CLEAR BUTTON SAFE DURING LOOP SMOKE ===\n');

const clearHandler = handlerBody(renderer, 'bottom-reset-project');
const syncBodyStart = renderer.indexOf('async function syncProjectDirBeforeLoop');
const syncBodyEnd = renderer.indexOf('async function loadSupervisorMonitorInterval', syncBodyStart);
const syncBody = renderer.slice(syncBodyStart, syncBodyEnd);

check('bottom clear button remains present', html.includes('id="bottom-reset-project"') && html.includes('>清空<'));
check('bottom clear title remains present', html.includes('清空'));
check('bottom clear uses resetProject lifecycle reset', clearHandler.includes('api.terminal.resetProject()'));
check('bottom clear shows running terminal-only hint', clearHandler.includes('visibleTerminalOnly') && clearHandler.includes('result.message'));
check('bottom clear re-reads state after clearing terminal output', clearHandler.includes('await api.state.read()'));
check('Start sync preserves projectDir and targetDir', syncBody.includes('project_directory: projectDir') && syncBody.includes('target_dir: projectDir'));
check('Start sync preserves total prompt from UI', syncBody.includes('project_plan: controls.projectPlan') && syncBody.includes('total_prompt: controls.projectPlan'));
check('Start sync preserves decomposition prompt from UI', syncBody.includes('decompose_prompt: controls.decomposePrompt'));
check('backend resetProject is safe while loop is running', main.includes('visibleTerminalOnly: true') && main.includes('loopRuntimeControl.running'));
check('backend resetProject preserves prompts and targetDir when idle', main.includes('resetInactiveRunState') && lifecycle.includes('total_prompt: state.total_prompt') && lifecycle.includes('target_dir: targetDir'));
check('backend clear-all still only clears output buffers', main.includes("ipcMain.handle('terminal:clear-all'") && main.includes("outputBuffers.builder = ''"));
check('backend resetProject clears inactive run state', main.includes('resetInactiveRunState') && main.includes('activeRunId'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
