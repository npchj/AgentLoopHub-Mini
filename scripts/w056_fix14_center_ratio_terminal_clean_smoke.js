const fs = require('fs');
const path = require('path');
const { normalizeProviderOutput } = require('../src/terminal/outputRenderer.cjs');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('src/index.html');
const css = read('src/style.css');
const renderer = read('src/renderer.js');
const main = read('electron/main.js');
const rawDir = path.join(root, 'workspace', 'logs', 'provider_raw');
const cleanDir = path.join(root, 'workspace', 'logs', 'provider_clean');
fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync(cleanDir, { recursive: true });

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

function cssRule(selector, body) {
  return new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{]*\\{[^}]*' + body, 's').test(css);
}

const codexRaw = [
  'Reading additional input from stdin',
  'OpenAI Codex v0.128.0',
  'workdir: C:\\AgentLoopHub Mini',
  'model: hidden',
  'provider: openai',
  'approval: never',
  'sandbox: danger-full-access',
  'reasoning effort: medium',
  'session id: abc',
  'ERROR: Reconnecting...',
  'W056_FIX14_SUPERVISOR_CLEAN_OK'
].join('\n');
const openCodeRaw = [
  '{"type":"provider_invocation","sessionID":"hidden","timestamp":"hidden"}',
  '{"type":"step_start","name":"run"}',
  '{"type":"message","text":"W056_FIX14_BUILDER_CLEAN_OK"}',
  '{"type":"usage","tokens":123}',
  '{"type":"step_end","name":"run"}'
].join('\n');
const codexClean = normalizeProviderOutput('codex', codexRaw).cleanOutput;
const openCodeClean = normalizeProviderOutput('opencode', openCodeRaw).cleanOutput;

console.log('[1] Prompt accordion layout');
check('prompt accordion textarea width 100%', cssRule('.prompt-accordion-body textarea', 'width:\\s*100%') && cssRule('.prompt-accordion', 'width:\\s*100%'));
check('accordion header compact', cssRule('.prompt-accordion-header', 'height:\\s*32px') && html.includes('prompt-accordion-header'));
check('collapse preserves content', css.includes('.prompt-accordion.is-collapsed .prompt-accordion-body') && html.includes('id="project-plan"') && html.includes('id="decompose-prompt"'));
check('textarea compact and vertical resize', cssRule('.ctrl-textarea', 'height:\\s*(6[8-9]|7[0-9]|8[0-9])px') && cssRule('.ctrl-textarea', 'resize:\\s*vertical'));
check('summary shows fill/count state', renderer.includes('未填写') && renderer.includes('已填写 / 字数'));

console.log('\n[2] Center terminal layout');
check('center panel flex layout exists', cssRule('.ctrl-body', 'display:\\s*flex') && cssRule('.ctrl-body', 'flex-direction:\\s*column'));
check('supervisor terminal flex:1 equivalent', cssRule('.supervisor-terminal-card', 'flex:\\s*1\\s+1\\s+0') && cssRule('.supervisor-terminal-card', 'min-height:\\s*320px'));
check('supervisor output viewport overflow-y auto', cssRule('#supervisor-terminal .xterm-viewport', 'overflow-y:\\s*scroll') || cssRule('.terminal-container .xterm-viewport', 'overflow-y:\\s*auto'));
check('no default double-scroll layout marker', cssRule('.ctrl-body', 'overflow-y:\\s*hidden') && cssRule('#supervisor-terminal', 'overflow:\\s*hidden'));
check('supervisor input/footer not overlay output', cssRule('.supervisor-terminal-footer', 'flex:\\s*0\\s+0\\s+auto') && cssRule('.supervisor-terminal-input-row', 'flex:\\s*0\\s+0\\s+auto'));
check('status/ready/button/interval same row', html.includes('supervisor-status-row-compact') && cssRule('.supervisor-status-row-compact.monitor-interval-control', 'grid-template-columns'));
check('six buttons still single row', cssRule('.action-bar', 'grid-template-columns:\\s*repeat\\(6,\\s*minmax\\(68px,\\s*1fr\\)\\)'));

console.log('\n[3] Output renderer hardening');
check('outputRenderer filters Codex banner/config', codexClean.includes('W056_FIX14_SUPERVISOR_CLEAN_OK') && !/(OpenAI Codex|workdir:|model:|provider:|approval:|sandbox:|session id|Reading additional input)/i.test(codexClean));
check('outputRenderer compacts reconnecting', codexClean.includes('[error] Codex connection retrying...') && !/ERROR:\s*Reconnecting/i.test(codexClean));
check('outputRenderer filters provider_invocation/session/timestamp', !/(provider_invocation|sessionID|timestamp)/i.test(openCodeClean));
check('outputRenderer filters OpenCode raw JSON events', openCodeClean.includes('W056_FIX14_BUILDER_CLEAN_OK') && !/^\s*\{.*\}\s*$/m.test(openCodeClean));
check('raw log path exists', fs.existsSync(rawDir));
check('clean log path exists', fs.existsSync(cleanDir));
check('debug raw default false', renderer.includes('DEFAULT_SHOW_RAW_PROVIDER_EVENTS = false') && main.includes('debugRawOutputDefaultFalse: true'));
check('no package marker', !/npm\s+run\s+(package|make|dist|release)|electron-forge\s+(package|make)|installer/i.test(renderer + '\n' + main));
check('no credentials', main.includes('noCredentials: true') && !/(localStorage|writeFileSync|appendFileSync)\([^)]*(api[_-]?key|password|bearer)/i.test(renderer + '\n' + main));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
