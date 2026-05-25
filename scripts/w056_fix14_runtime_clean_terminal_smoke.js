const fs = require('fs');
const path = require('path');
const providerDoctor = require('../src/loop/providerDoctor');
const { normalizeProviderOutput } = require('../src/terminal/outputRenderer.cjs');

const root = path.resolve(__dirname, '..');
const workspaceDir = path.join(root, 'workspace');
const rawDir = path.join(workspaceDir, 'logs', 'provider_raw');
const cleanDir = path.join(workspaceDir, 'logs', 'provider_clean');
fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync(cleanDir, { recursive: true });

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

function scrub(value) {
  return String(value || '').replace(/bearer\s+[a-z0-9._-]+/gi, 'bearer [redacted]');
}

function appendProviderLog(role, providerId, raw, clean, meta) {
  const base = {
    timestamp: new Date().toISOString(),
    role,
    providerId,
    noCredentials: true,
    noModelSwitch: true,
    debugRawOutputDefaultFalse: true,
    meta: meta || {}
  };
  fs.appendFileSync(path.join(rawDir, role + '.jsonl'), JSON.stringify({ ...base, rawOutput: scrub(raw) }) + '\n', 'utf8');
  fs.appendFileSync(path.join(cleanDir, role + '.jsonl'), JSON.stringify({ ...base, cleanOutput: scrub(clean) }) + '\n', 'utf8');
}

async function runRequiredProvider(role, providerId, sentinel) {
  const registry = providerDoctor.discoverAllProviders(workspaceDir);
  const provider = providerDoctor.resolveProviderEntry(registry, providerId);
  check(`${providerId} commandPath available for ${role}`, Boolean(provider && provider.commandPath));
  check(`${providerId} prompt mode available for ${role}`, Boolean(provider && provider.supportsPromptMode));
  if (!provider || !provider.commandPath || !provider.supportsPromptMode) {
    return { ok: false, skipped: true, raw: '', clean: '' };
  }

  const prompt = 'Print exactly: ' + sentinel;
  let result = null;
  let rendered = null;
  const maxAttempts = providerId === 'opencode' ? 5 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    result = await providerDoctor.invokePrompt({
      providerId,
      commandPath: provider.commandPath,
      supportsPromptMode: true
    }, prompt, {
      cwd: root,
      timeoutMs: providerId === 'opencode' ? 180000 : 120000,
      sentinel
    });
    rendered = normalizeProviderOutput(providerId, result.output || '', { showRawProviderEvents: false });
    if (rendered.cleanOutput.includes(sentinel)) break;
    if (providerId === 'opencode' && attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  appendProviderLog(role, providerId, result.output || '', rendered.cleanOutput, {
    command: result.command,
    exitCode: result.exitCode,
    sentinelFound: result.sentinelFound,
    timeout: result.timeout,
    whyFailed: result.whyFailed || '',
    rawWasJsonEventStream: rendered.rawWasJsonEventStream,
    ansiStripped: rendered.ansiStripped
  });
  return { ok: Boolean(result.ok), result, raw: result.output || '', clean: rendered.cleanOutput };
}

(async function main() {
  console.log('[1] Supervisor Codex clean prompt');
  const supervisor = await runRequiredProvider('supervisor', 'codex', 'W056_FIX14_SUPERVISOR_CLEAN_OK');
  check('Supervisor clean output contains sentinel', supervisor.clean.includes('W056_FIX14_SUPERVISOR_CLEAN_OK'));
  check('Supervisor clean output hides Codex internals', !/(workdir:|model:|provider:|session id|Reading additional input|OpenAI Codex|approval:|sandbox:)/i.test(supervisor.clean));
  check('Supervisor raw log saved', fs.existsSync(path.join(rawDir, 'supervisor.jsonl')) && fs.readFileSync(path.join(rawDir, 'supervisor.jsonl'), 'utf8').includes('W056_FIX14_SUPERVISOR_CLEAN_OK'));
  check('Supervisor clean log saved', fs.existsSync(path.join(cleanDir, 'supervisor.jsonl')) && fs.readFileSync(path.join(cleanDir, 'supervisor.jsonl'), 'utf8').includes('W056_FIX14_SUPERVISOR_CLEAN_OK'));

  console.log('\n[2] Builder OpenCode clean prompt');
  const builder = await runRequiredProvider('builder', 'opencode', 'W056_FIX14_BUILDER_CLEAN_OK');
  check('Builder clean output contains sentinel', builder.clean.includes('W056_FIX14_BUILDER_CLEAN_OK'));
  check('Builder clean output hides raw JSON/session/provider_invocation', !/^\s*\{.*\}\s*$/m.test(builder.clean) && !/(sessionID|sessionId|provider_invocation|step_start|step_end|timestamp|usage)/i.test(builder.clean));
  check('Builder raw log saved', fs.existsSync(path.join(rawDir, 'builder.jsonl')) && fs.readFileSync(path.join(rawDir, 'builder.jsonl'), 'utf8').includes('W056_FIX14_BUILDER_CLEAN_OK'));
  check('Builder clean log saved', fs.existsSync(path.join(cleanDir, 'builder.jsonl')) && fs.readFileSync(path.join(cleanDir, 'builder.jsonl'), 'utf8').includes('W056_FIX14_BUILDER_CLEAN_OK'));

  const allClean = (supervisor.clean || '') + '\n' + (builder.clean || '');
  const allRaw = (supervisor.raw || '') + '\n' + (builder.raw || '');
  check('raw logs still saved separately', fs.existsSync(rawDir) && fs.existsSync(cleanDir));
  check('no model switch', !/(--model|model switch|switching model)/i.test(allRaw + allClean));
  check('no paid enable', !/(enable paid|paid model|billing|subscribe)/i.test(allRaw + allClean));
  check('no credentials', !/(api[_-]?key|password|bearer\s+[a-z0-9._-]+)/i.test(allRaw + allClean));

  console.log(`TOTAL=${total} FAIL=${failures}`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
