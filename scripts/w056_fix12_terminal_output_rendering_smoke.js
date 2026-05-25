const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const rendererFile = read('src/terminal/outputRenderer.cjs');
const rendererJs = read('src/terminal/outputRenderer.js');
const terminalPanel = read('src/terminal/terminalPanel.js');
const main = read('electron/main.js');
const html = read('src/index.html');
const renderer = read('src/renderer.js');
const { normalizeProviderOutput } = require('../src/terminal/outputRenderer.cjs');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const opencodeSample = [
  '{"type":"step_start","id":"s1","timestamp":"x"}',
  '{"type":"text","text":"我是 OpenCode"}',
  '{"type":"text","text":"，一个交互式 CLI 工具。"}',
  '{"type":"usage","tokens":123,"sessionID":"abc"}'
].join('\n');
const codexSample = [
  '{"type":"metadata","sessionID":"codex-session"}',
  '{"type":"text","content":"W056_FIX12_SUPERVISOR_DISPLAY_OK"}',
  '{"type":"timing","duration":1}'
].join('\n');
const claudeSample = 'Claude pure text response';

const openClean = normalizeProviderOutput('opencode', opencodeSample).cleanOutput;
const codexClean = normalizeProviderOutput('codex', codexSample).cleanOutput;
const ansiClean = normalizeProviderOutput('opencode', '\u001b[31mhello\u001b[0m').cleanOutput;

console.log('[1] Renderer exists');
check('normalizeProviderOutput exists', rendererFile.includes('function normalizeProviderOutput') && rendererJs.includes('export function normalizeProviderOutput'));
check('raw JSON event stream parsed', normalizeProviderOutput('opencode', opencodeSample).rawWasJsonEventStream === true);
check('type=text extracts text', openClean.includes('我是 OpenCode'));
check('step_start hidden or simplified', openClean.includes('[system] step started...') || !openClean.includes('step_start'));
check('usage/timestamp/sessionID hidden from UI by default', !/usage|timestamp|sessionID|tokens/.test(openClean));
check('non-JSON text preserved', normalizeProviderOutput('claude', claudeSample).cleanOutput === claudeSample);
check('ANSI stripped/safe', ansiClean === 'hello');
check('multi chunk text merged', openClean.includes('OpenCode，一个'));
check('raw log path exists', main.includes('workspace') && main.includes('provider_raw') && fs.existsSync(path.join(root, 'workspace', 'logs', 'provider_raw')));
check('clean log path exists', main.includes('workspace') && main.includes('provider_clean') && fs.existsSync(path.join(root, 'workspace', 'logs', 'provider_clean')));
check('OpenCode sample JSON renders clean text', openClean.includes('我是 OpenCode') && !openClean.includes('{"type"'));
check('Codex sample JSON renders clean text', codexClean.includes('W056_FIX12_SUPERVISOR_DISPLAY_OK') && !codexClean.includes('sessionID'));
check('Claude pure text preserved', normalizeProviderOutput('claude', claudeSample).cleanOutput === claudeSample);
check('Builder terminal does not display raw JSON by default', terminalPanel.includes('normalizeProviderOutput') && terminalPanel.includes('showRawProviderEvents()'));
check('Supervisor terminal does not display raw JSON by default', main.includes('normalizeProviderOutput(session.providerId || session.provider') && !main.includes("output.slice(-12000)"));
check('debug raw output setting exists and defaults false', renderer.includes('DEFAULT_SHOW_RAW_PROVIDER_EVENTS = false') && html.includes('settings-show-raw-provider-events'));
check('raw output logged', main.includes('writeProviderOutputLogs') && main.includes('rawOutput'));
check('clean output logged', main.includes('writeProviderOutputLogs') && main.includes('cleanOutput'));
check('text/part/content fields supported', rendererFile.includes('value.part') && rendererFile.includes('value.content'));
check('messages/content/parts supported', rendererFile.includes('value.messages') && rendererFile.includes('value.parts'));
check('metadata hidden', !normalizeProviderOutput('x', '{"type":"metadata","content":"hide"}').cleanOutput.includes('hide'));
check('token hidden', normalizeProviderOutput('x', '{"type":"token","text":"hide"}').cleanOutput === '');
check('raw mode optional', normalizeProviderOutput('x', '{"type":"usage","tokens":1}', { showRawProviderEvents: true }).cleanOutput.includes('"usage"'));
check('terminal auto scroll after append', terminalPanel.includes('scrollTerminalToBottom') && terminalPanel.includes('terminal.scrollToBottom'));
check('line count still increments in renderer', renderer.includes('incrementLineCount(role, data)'));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
