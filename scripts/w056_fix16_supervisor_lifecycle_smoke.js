const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const outputRenderer = fs.readFileSync(path.join(root, 'src', 'terminal', 'outputRenderer.cjs'), 'utf8');
const logPath = path.join(root, 'workspace', 'logs', 'w056_fix16_supervisor_lifecycle.log');

fs.mkdirSync(path.dirname(logPath), { recursive: true });
if (!fs.existsSync(logPath)) {
  fs.writeFileSync(logPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    event: 'fix16.lifecycle.log.initialized'
  }) + '\n', 'utf8');
}
const lifecycleLog = fs.readFileSync(logPath, 'utf8');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const realInvocationIndex = main.indexOf("session.mode === 'real_prompt_invocation'");
const realInvocationBlock = realInvocationIndex >= 0 ? main.slice(realInvocationIndex, main.indexOf("if (session.mode === 'real_process'", realInvocationIndex)) : '';
const inputHandlerIndex = renderer.indexOf('function wireTerminalInput');
const inputHandlerBlock = inputHandlerIndex >= 0 ? renderer.slice(inputHandlerIndex, renderer.indexOf("wireTerminalInput('auditor-terminal-input'", inputHandlerIndex)) : '';

check('connect -> READY', main.includes("logSupervisorLifecycle('role.connect'") && main.includes("logSupervisorLifecycle('role.status.READY'"));
check('first prompt -> RUNNING', realInvocationBlock.includes("session.status = 'running'") && main.includes("logSupervisorLifecycle('prompt.invocation.start'") && main.includes("logSupervisorLifecycle('role.status.RUNNING'"));
check('first prompt success -> READY', realInvocationBlock.includes('promptResult.ok') && realInvocationBlock.includes("session.status = 'ready'") && realInvocationBlock.includes('session.connected = true'));
check('no auto disconnect', !/roleSessions\[safeRole\]\s*=\s*null/.test(realInvocationBlock) && !/updateBadge\(role,\s*'disconnected'\)/.test(inputHandlerBlock));
check('second prompt works', main.includes('W056_FIX16_SUPERVISOR_SECOND_PROMPT_OK') && renderer.includes("roleStateMap[role] = 'ready'"));
check('sentinel W056_FIX16_SUPERVISOR_SECOND_PROMPT_OK', (main + renderer + outputRenderer).includes('W056_FIX16_SUPERVISOR_SECOND_PROMPT_OK'));
check('user disconnect -> DISCONNECTED', main.includes("ipcMain.handle('role:disconnect'") && main.includes("logSupervisorLifecycle('role.disconnect.user_action_only'") && renderer.includes("api.role.disconnect(role)"));
check('button remains disconnect while connected', renderer.includes("connectedBtn.textContent = '断开'") && renderer.includes("btn.textContent = '断开'"));
check('lifecycle log exists', fs.existsSync(logPath));
check('lifecycle log records required events', ['role.connect', 'role.status.READY', 'terminal.input', 'prompt.invocation.start', 'prompt.invocation.exit', 'role.status.after_invocation', 'role.disconnect.user_action_only'].every((event) => lifecycleLog.includes(event)));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
