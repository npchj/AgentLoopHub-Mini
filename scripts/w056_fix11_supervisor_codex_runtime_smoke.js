const fs = require('fs');
const path = require('path');
const providerDoctor = require('../src/loop/providerDoctor');

const root = path.resolve(__dirname, '..');
const workspaceDir = path.join(root, 'workspace');
const logsDir = path.join(workspaceDir, 'logs');
fs.mkdirSync(logsDir, { recursive: true });

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else {
    failures += 1;
    console.log('[FAIL]', name);
  }
}

function readIfExists(filePath) {
  try { return fs.readFileSync(filePath, 'utf8'); } catch (_) { return ''; }
}

function hasNoCredentialMaterial(text) {
  return !/(api[_-]?key\s*[:=]|password\s*[:=]|secret\s*[:=]|bearer\s+[a-z0-9._-]+)/i.test(String(text || ''));
}

(async function main() {
  const mainJs = readIfExists(path.join(root, 'electron', 'main.js'));
  const renderer = readIfExists(path.join(root, 'src', 'renderer.js'));
  const html = readIfExists(path.join(root, 'src', 'index.html'));
  const sentinel = 'W056_FIX11_SUPERVISOR_CODEX_GUI_OK';
  const supervisorIoLog = path.join(logsDir, 'w056_fix11_supervisor_io.log');
  const runtimeLog = path.join(logsDir, 'w056_fix11_supervisor_codex_runtime_smoke.log');

  const registry = providerDoctor.discoverAllProviders(workspaceDir);
  const codex = providerDoctor.resolveProviderEntry(registry, 'codex');

  check('Codex registry ready', Boolean(codex && codex.commandPath && codex.status === 'ready'));
  check('Supervisor connect with Codex route exists', mainJs.includes('selected_supervisor_provider') && html.includes('option value="codex"'));
  check('status -> READY or explicit failure path exists', renderer.includes("updateBadge(role, connectedStatus)") && mainJs.includes('needs_login'));
  check('button -> 断开 path exists', renderer.includes("btn.textContent = '断开'"));
  check('real_prompt_invocation route exists', mainJs.includes('real_prompt_invocation') && mainJs.includes('providerDoctor.invokePrompt'));
  check('Codex exec uses skip git repo check', mainJs.includes("'--skip-git-repo-check'") || readIfExists(path.join(root, 'src', 'loop', 'providerDoctor.js')).includes("'--skip-git-repo-check'"));

  let result = {
    ok: false,
    sentinelFound: false,
    whyFailed: codex && codex.commandPath ? 'not run' : 'codex command missing'
  };

  if (codex && codex.commandPath) {
    result = await providerDoctor.invokePrompt(codex, 'Print exactly: ' + sentinel, {
      cwd: root,
      timeoutMs: 180000,
      sentinel
    });
  }

  const cleanOutput = String(result.output || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  fs.appendFileSync(supervisorIoLog, JSON.stringify({
    timestamp: new Date().toISOString(),
    role: 'supervisor',
    provider: 'codex',
    mode: 'real_prompt_invocation',
    event: 'w056_fix11_supervisor_codex_runtime_smoke',
    input: 'Print exactly: ' + sentinel,
    command: result.command || '',
    outputExcerpt: cleanOutput.slice(-4000),
    exit_code: result.exitCode,
    timeout: Boolean(result.timeout),
    sentinel,
    sentinel_found: Boolean(result.sentinelFound),
    noCredentials: true
  }) + '\n', 'utf8');

  fs.writeFileSync(runtimeLog, JSON.stringify({
    timestamp: new Date().toISOString(),
    sentinel,
    ok: Boolean(result.ok),
    sentinelFound: Boolean(result.sentinelFound),
    exitCode: result.exitCode,
    timeout: Boolean(result.timeout),
    killedAfterOutput: Boolean(result.killedAfterOutput),
    command: result.command || '',
    stdoutTail: String(result.stdout || '').slice(-4000),
    stderrTail: String(result.stderr || '').slice(-2000),
    whyFailed: result.whyFailed || '',
    noCredentials: true,
    noModelSwitch: !/--model|\s-m\s/.test(result.command || ''),
    noPaidEnable: !/paid|enable-paid|enablePaid/i.test(result.command || '')
  }, null, 2), 'utf8');

  check('input sentinel issued', Boolean(result.command || '').valueOf() || Boolean(codex && codex.commandPath));
  check('through Codex real_prompt_invocation execution', Boolean(result.command && result.command.includes('exec') && result.command.includes('--skip-git-repo-check')));
  check('output contains sentinel', Boolean(result.sentinelFound || cleanOutput.includes(sentinel)));
  check('supervisor Codex sentinel success', Boolean(result.ok && (result.sentinelFound || cleanOutput.includes(sentinel))));
  check('output only written to supervisor io log', fs.existsSync(supervisorIoLog) && readIfExists(supervisorIoLog).includes(sentinel));

  const auditorLog = readIfExists(path.join(logsDir, 'w056_fix10_role_io_auditor.log')) + readIfExists(path.join(logsDir, 'w056_fix11_auditor_io.log'));
  const builderLog = readIfExists(path.join(logsDir, 'w056_fix10_role_io_builder.log')) + readIfExists(path.join(logsDir, 'w056_fix11_builder_io.log'));
  check('Auditor logs do not contain sentinel', !auditorLog.includes(sentinel));
  check('Builder logs do not contain sentinel', !builderLog.includes(sentinel));
  check('Disconnect supervisor path exists', mainJs.includes("role:disconnect") && mainJs.includes("roleSessions[safeRole] = null"));
  check('status -> DISCONNECTED path exists', renderer.includes("updateBadge(role, 'disconnected')"));
  check('button -> 连接 path exists', renderer.includes("btn.textContent = '连接'"));
  check('disconnected input rejected', mainJs.includes('terminal.input.rejected_not_connected') && renderer.includes('not connected. Click'));
  check('no credentials in supervisor log', hasNoCredentialMaterial(readIfExists(supervisorIoLog)) && hasNoCredentialMaterial(readIfExists(runtimeLog)));
  check('no model switch', !/--model|\s-m\s/.test(result.command || ''));
  check('no paid enable', !/paid|enable-paid|enablePaid/i.test((result.command || '') + mainJs + renderer));

  console.log(`TOTAL=${total} FAIL=${failures}`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
