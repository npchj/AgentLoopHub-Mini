const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

const auditJsonPath = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix17_role_session_logic_audit.json');
let audit = {};
try { audit = JSON.parse(fs.readFileSync(auditJsonPath, 'utf8')); } catch (_) {}

const main = read('electron/main.js');
const preload = read('electron/preload.js');
const renderer = read('src/renderer.js');
const roleSessionManager = read('src/loop/roleSessionManager.js');
const providerAdapter = read('src/loop/providerAdapter.js');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

check('role session logic audit exists', exists('workspace/runtime_acceptance/w056_fix17_role_session_logic_audit.json') && exists('workspace/runtime_acceptance/w056_fix17_role_session_logic_audit.md'));
check('terminal:send-input role routing exists', preload.includes('terminal:send-input') && main.includes("ipcMain.handle('terminal:send-input'") && main.includes('normalizeRole(role)'));
check('roleSessionManager path exists', exists('src/loop/roleSessionManager.js') && main.includes('createRoleSessionManager') && main.includes('roleSessionManager.get(safeRole)'));
check('providerAdapter path exists', exists('src/loop/providerAdapter.js') && main.includes('providerAdapter.invokeRealPrompt'));
check('raw output log path exists', main.includes('provider_raw') && main.includes('writeProviderOutputLogs') && main.includes('rawOutputPath'));
check('clean output terminal path exists', main.includes('provider_clean') && main.includes("_event.sender.send('terminal:data', safeRole") && renderer.includes('terminals[role].appendData(data)'));
check('READY->RUNNING->READY documented', roleSessionManager.includes('READY -> RUNNING -> READY') && audit.lifecycle && audit.lifecycle.input === 'READY -> RUNNING -> READY');
check('child exit not disconnect role', main.includes('markPromptFailure(safeRole') && roleSessionManager.includes("session.status = 'ready'") && roleSessionManager.includes('session.connected = true'));
check('role isolation auditor/builder/supervisor', roleSessionManager.includes("auditor: null") && roleSessionManager.includes("builder: null") && roleSessionManager.includes("supervisor: null") && !/terminal:data',\s*'auditor',\s*renderedOutput/.test(main));
check('readiness_only not counted as input success', main.includes("session.mode === 'readiness_only'") && main.includes("return { ok: false, status: 'readiness_only'") && audit.readiness_only_counts_as_success === false);

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
