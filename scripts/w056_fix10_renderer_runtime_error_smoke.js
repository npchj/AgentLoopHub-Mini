const fs = require('fs');
const path = require('path');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const root = path.resolve(__dirname, '..');
const rendererPath = path.join(root, 'src', 'renderer.js');
const preloadPath = path.join(root, 'electron', 'preload.js');
const mainPath = path.join(root, 'electron', 'main.js');
const renderer = fs.readFileSync(rendererPath, 'utf8');
const preload = fs.readFileSync(preloadPath, 'utf8');
const main = fs.readFileSync(mainPath, 'utf8');

check('renderer.js exists', fs.existsSync(rendererPath));
check('wireBlockedButtons function is defined', /function\s+wireBlockedButtons\s*\(/.test(renderer));
check('wireBlockedButtons call is not dangling undefined', renderer.indexOf('wireBlockedButtons();') !== -1 && /function\s+wireBlockedButtons\s*\(/.test(renderer));
check('wireButtons function is defined', /function\s+wireButtons\s*\(/.test(renderer));
check('wireTerminalInput function is defined', /function\s+wireTerminalInput\s*\(/.test(renderer));
check('wireSupervisorToggle function is defined', /function\s+wireSupervisorToggle\s*\(/.test(renderer));
check('refreshSettingsDiagnostics function is defined', /async\s+function\s+refreshSettingsDiagnostics\s*\(/.test(renderer));
check('initRenderer function is defined', /async\s+function\s+initRenderer\s*\(/.test(renderer));
check('DOMContentLoaded path is unique', (renderer.match(/DOMContentLoaded/g) || []).length === 1);
check('renderer init has catch path', renderer.indexOf('initRenderer().catch') !== -1);
check('renderer init catch logs to backend', renderer.indexOf("logRendererInit('renderer.init.error'") !== -1);
check('renderer init ready logs configured path', renderer.indexOf('workspace/logs/w056_fix10_renderer_init.log') !== -1);
check('preload exposes renderer.logInit', preload.indexOf('renderer:log-init') !== -1);
check('main handles renderer:log-init', main.indexOf("ipcMain.handle('renderer:log-init'") !== -1);
check('no default Renderer init failed terminal literal in src renderer', renderer.indexOf('Renderer init failed') === -1);
check('safeOn DOM guard exists', /function\s+safeOn\s*\(/.test(renderer));
check('connect buttons wired with safeOn', renderer.indexOf("safeOn('auditor-connect-btn'") !== -1 && renderer.indexOf("safeOn('builder-connect-btn'") !== -1 && renderer.indexOf("safeOn('supervisor-connect-btn'") !== -1);
check('no obvious dangling }); near refreshSettingsDiagnostics', renderer.indexOf('async function refreshSettingsDiagnostics') < renderer.indexOf('function wireSupervisorToggle'));
check('readiness_only status handled by badge', renderer.indexOf("READINESS_ONLY") !== -1);
check('needs_login status handled by badge', renderer.indexOf("NEEDS_LOGIN") !== -1);

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
