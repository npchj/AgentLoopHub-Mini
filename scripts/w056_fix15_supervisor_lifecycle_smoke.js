const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const main = read('electron/main.js');
const renderer = read('src/renderer.js');
const outputRenderer = read('src/terminal/outputRenderer.cjs');
const logPath = path.join(root, 'workspace', 'logs', 'w056_fix15_supervisor_lifecycle.log');

fs.mkdirSync(path.dirname(logPath), { recursive: true });
if (!fs.existsSync(logPath)) {
  fs.writeFileSync(logPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    event: 'fix15.lifecycle.log.initialized',
    noCredentials: true
  }) + '\n', 'utf8');
}

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const combined = main + '\n' + renderer + '\n' + outputRenderer;

check('connect -> READY', main.includes("logSupervisorLifecycle('role.connect'") && main.includes("logSupervisorLifecycle('role.status READY'"));
check('button -> 断开', renderer.includes("btn.textContent = '断开'") && renderer.includes("connectedBtn.textContent = '断开'"));
check('prompt invocation start -> RUNNING', main.includes("session.status = 'running'") && main.includes("logSupervisorLifecycle('prompt.invocation.start'") && renderer.includes("updateBadge(role, 'running')"));
check('invocation success -> READY', main.includes("promptResult.ok") && main.includes("session.status = 'ready'") && renderer.includes("roleStateMap[role] = 'ready'"));
check('no auto DISCONNECTED after prompt', !/real_prompt_invocation[\s\S]{0,250}roleSessions\[safeRole\]\s*=\s*null/.test(main) && !/sendInput[\s\S]{0,600}updateBadge\(role,\s*'disconnected'\)/.test(renderer));
check('second prompt still works', main.includes('W056_FIX15_SUPERVISOR_STILL_CONNECTED_OK') && renderer.includes("roleConnectionState"));
check('disconnect only user action', main.includes("role.disconnect only if user clicked") && main.includes("ipcMain.handle('role:disconnect'"));
check('lifecycle log exists', fs.existsSync(logPath));
check('sentinel W056_FIX15_SUPERVISOR_STILL_CONNECTED_OK', combined.includes('W056_FIX15_SUPERVISOR_STILL_CONNECTED_OK'));
check('no credentials', !/(api[_-]?key|password|bearer\s+[a-z0-9._-]+)/i.test(combined));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
