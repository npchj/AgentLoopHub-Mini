const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const renderer = read('src/renderer.js');
const main = read('electron/main.js');
const providerDoctor = read('src/loop/providerDoctor.js');
const terminalPanel = read('src/terminal/terminalPanel.js');
const { normalizeProviderOutput } = require('../src/terminal/outputRenderer.cjs');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const supervisorJson = [
  '{"type":"metadata","sessionID":"hidden","timestamp":"hidden"}',
  '{"type":"text","text":"W056_FIX13_SUPERVISOR_VISIBLE_REPLY_OK"}',
  '{"type":"usage","tokens":888}'
].join('\n');
const clean = normalizeProviderOutput('codex', supervisorJson).cleanOutput;

console.log('[1] Supervisor input visibility');
check('supervisor local echo path exists', renderer.includes("wireTerminalInput('supervisor-terminal-input', 'supervisor'") && renderer.includes("'supervisor> '"));
check('disconnected input visible not connected', renderer.includes('[system] not connected. Click') && main.includes('terminal.input.rejected_not_connected'));
check('connected Codex invocation path exists', main.includes('real_prompt_invocation') && providerDoctor.includes("providerId === 'codex'") && main.includes('running real CLI prompt invocation'));
check('W056_FIX13_SUPERVISOR_VISIBLE_REPLY_OK sentinel supported', main.includes('W056_FIX13_SUPERVISOR_VISIBLE_REPLY_OK') && clean.includes('W056_FIX13_SUPERVISOR_VISIBLE_REPLY_OK'));
check('clean output visible path exists', main.includes("_event.sender.send('terminal:data', safeRole") && main.includes('renderedOutput.cleanOutput.slice(-12000)'));
check('outputShownInUi marker exists', main.includes('outputShownInUi: true') && main.includes('w056_fix13_supervisor_visible_reply.log'));
check('role isolation from auditor/builder', main.includes("_event.sender.send('terminal:data', safeRole") && !main.includes("terminal:data', 'auditor', renderedOutput") && !main.includes("terminal:data', 'builder', renderedOutput"));
check('no raw JSON in supervisor terminal by default', terminalPanel.includes('showRawProviderEvents()') && !clean.includes('{"type"') && !clean.includes('sessionID'));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
