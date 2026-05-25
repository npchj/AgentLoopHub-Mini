const fs = require('fs');
const path = require('path');
const providerDoctor = require('../src/loop/providerDoctor');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

const root = path.resolve(__dirname, '..');
const workspaceDir = path.join(root, 'workspace');
const registry = providerDoctor.discoverAllProviders(workspaceDir);
const registryPath = path.join(workspaceDir, 'provider_registry.json');
const source = fs.readFileSync(path.join(root, 'src', 'loop', 'providerDoctor.js'), 'utf8');

check('registry exists', fs.existsSync(registryPath));
check('registry has providers object', registry && registry.providers && typeof registry.providers === 'object');
check('opencode discovery attempted', Boolean(registry.providers.opencode && registry.providers.opencode.discovery));
check('claude discovery attempted', Boolean(registry.providers.claude && registry.providers.claude.discovery));
check('codex discovery attempted', Boolean(registry.providers.codex && registry.providers.codex.discovery));
check('where.exe opencode result recorded', Array.isArray(registry.providers.opencode.discovery.whereExe));
check('where.exe claude result recorded', Array.isArray(registry.providers.claude.discovery.whereExe));
check('where.exe codex result recorded', Array.isArray(registry.providers.codex.discovery.whereExe));
check('common npm opencode path checked', registry.providers.opencode.discovery.commonPathsChecked.some((p) => /AppData\\Roaming\\npm\\opencode\.cmd$/i.test(p)));
check('common npm claude path checked', registry.providers.claude.discovery.commonPathsChecked.some((p) => /AppData\\Roaming\\npm\\claude\.cmd$/i.test(p)));
check('common npm codex path checked', registry.providers.codex.discovery.commonPathsChecked.some((p) => /AppData\\Roaming\\npm\\codex\.cmd$/i.test(p)));
check('common WinGet claude path checked', registry.providers.claude.discovery.commonPathsChecked.some((p) => /Microsoft\\WinGet\\Links\\claude\.exe$/i.test(p)));
check('normalization Mock -> mock', providerDoctor.normalizeProviderId('Mock') === 'mock');
check('normalization OpenCode -> opencode', providerDoctor.normalizeProviderId('OpenCode') === 'opencode');
check('normalization Claude -> claude', providerDoctor.normalizeProviderId('Claude') === 'claude');
check('normalization Codex -> codex', providerDoctor.normalizeProviderId('Codex') === 'codex');
check('selected provider resolves case-insensitive registry providerId', providerDoctor.resolveProviderEntry(registry, 'OpenCode').providerId === 'opencode');
check('opencode not missing when path exists', !registry.providers.opencode.commandPath || registry.providers.opencode.status !== 'missing');
check('claude not missing when path exists', !registry.providers.claude.commandPath || registry.providers.claude.status !== 'missing');
check('codex not missing when path exists', !registry.providers.codex.commandPath || registry.providers.codex.status !== 'missing');
check('no global PATH modification in source', source.indexOf('process.env.PATH =') === -1 && source.indexOf('setx PATH') === -1);
check('no install attempt in source', source.indexOf('npm install -g') === -1 && source.indexOf('winget install') === -1);
check('no credentials stored marker', registry.noCredentialsStored === true);
check('no credential fields stored', JSON.stringify(registry).toLowerCase().match(/api[_-]?key|token|password/) === null);
check('prompt template retained for opencode compatibility', registry.providers.opencode.promptCommandTemplate === '"{commandPath}" "{projectDir}" --prompt "{prompt}"');

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
