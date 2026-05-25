const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('src/index.html');
const css = read('src/style.css');
const renderer = read('src/renderer.js');
const main = read('electron/main.js');
const preload = read('electron/preload.js');
const providerDoctor = read('src/loop/providerDoctor.js');
const registry = JSON.parse(read('workspace/provider_registry.json'));

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

function id(idValue) { return html.includes(`id="${idValue}"`); }
function sameRowOrder(parts) {
  const indexes = parts.map((p) => html.indexOf(p));
  return indexes.every((x) => x !== -1) && indexes.every((x, i) => i === 0 || indexes[i - 1] < x);
}
function hasCss(selector, pattern) {
  const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{]*\\{[^}]*' + pattern, 's');
  return re.test(css);
}

console.log('[1] Top row layout');
check('auditor top row is single row', html.includes('role-topline auditor-topline') && !html.includes('panel-selector">\n            <label class="sel-label">Auditor'));
check('builder top row is single row', html.includes('role-topline builder-topline') && !html.includes('panel-selector">\n            <label class="sel-label">Builder'));
check('auditor select/status/connect same row', sameRowOrder(['auditor-topline', 'auditor-select', 'auditor-status-badge', 'auditor-connect-btn']));
check('builder select/status/connect same row', sameRowOrder(['builder-topline', 'builder-select', 'builder-status-badge', 'builder-connect-btn']));
check('connect button compact', hasCss('.role-connect-button', 'max-width:\\s*82px') && hasCss('.role-connect-button', 'min-width:\\s*64px'));
check('select max-width/ellipsis exists', hasCss('.role-provider-select', 'max-width:\\s*210px') && css.includes('text-overflow: ellipsis'));
check('grid columns protect status/button', css.includes('grid-template-columns: auto minmax(120px, 1fr) auto auto auto'));
check('no row overflow', hasCss('.role-topline', 'overflow:\\s*hidden') && hasCss('.role-topline', 'min-width:\\s*0'));
check('narrow width safe', hasCss('.role-provider-select', 'min-width:\\s*120px') && hasCss('.role-connect-button', 'width:\\s*72px'));

console.log('\n[2] Dynamic registry');
check('provider options generated from registry', renderer.includes('refreshProviderSelectOptions') && renderer.includes('api.providers.list'));
check('hardcoded-only provider list removed', renderer.includes('renderProviderOptions') && main.includes('providerSelectOptionsFromRegistry'));
check('opencode supported', providerDoctor.includes('opencode') && registry.providers.opencode);
check('claude supported', providerDoctor.includes('claude') && registry.providers.claude);
check('codex supported', providerDoctor.includes('codex') && registry.providers.codex);
check('gemini discovery attempted', providerDoctor.includes('gemini') && (registry.discoveryAttempted || []).includes('gemini'));
check('goose discovery attempted', providerDoctor.includes('goose') && (registry.discoveryAttempted || []).includes('goose'));
check('aider discovery attempted', providerDoctor.includes('aider') && (registry.discoveryAttempted || []).includes('aider'));
check('missing providers not shown in main select by default', main.includes('allowedStatuses') && main.includes("id === 'mock' || id === 'custom' || allowedStatuses[status]"));
check('missing providers still visible in Provider Doctor', renderer.includes('Provider Doctor') && renderer.includes('status=') && renderer.includes('installed='));
check('no model names in selects', !/(Claude\s*3\.5|Sonnet|GPT-4o|DeepSeek|Qwen|Codex \(GPT|OpenCode \(opencode\))/i.test(html));
check('registry refresh IPC exists', preload.includes('providers:refresh') && main.includes("ipcMain.handle('providers:refresh'"));
check('registry list IPC exists', preload.includes('providers:list') && main.includes("ipcMain.handle('providers:list'"));
check('registry get IPC exists', preload.includes('providers:get-registry') && main.includes("ipcMain.handle('providers:get-registry'"));
check('where.exe discovery used', providerDoctor.includes('where.exe') && providerDoctor.includes('runWhereExe'));
check('npm common paths checked', providerDoctor.includes("AppData', 'Roaming', 'npm'"));
check('WinGet Links checked', providerDoctor.includes("Microsoft', 'WinGet', 'Links'"));
check('no global PATH modification', providerDoctor.includes('noGlobalPathMutation') && !/process\.env\.PATH\s*=/.test(providerDoctor + main + renderer));
check('no credentials', providerDoctor.includes('noCredentialsStored') && !/(api[_-]?key|password|token)\s*[:=]\s*['"][^'"]+/i.test(main + renderer + providerDoctor));
check('Custom retained', html.includes('Custom') && main.includes("id === 'custom'"));
check('Mock retained', html.includes('Mock') && main.includes("id === 'mock'"));
check('Aider static registry supported', read('src/providerRegistry.js').includes("id: 'aider'"));
check('Provider labels clean', ['OpenCode', 'Claude', 'Codex', 'Gemini', 'Goose', 'Aider', 'Mock', 'Custom'].every((x) => renderer.includes(x) || html.includes(x)));
check('Settings refresh updates selects', renderer.includes('await refreshProviderSelectOptions(false)'));
check('main select ids exist', id('auditor-select') && id('builder-select'));
check('supervisor untouched select exists', id('supervisor-select'));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
