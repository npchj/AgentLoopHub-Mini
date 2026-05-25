const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const logsDir = path.join(root, 'workspace', 'logs');
fs.mkdirSync(logsDir, { recursive: true });

const providerDoctor = require('../src/loop/providerDoctor');
const { normalizeProviderOutput } = require('../src/terminal/outputRenderer.cjs');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

function read(p) {
  return fs.readFileSync(path.join(root, p), 'utf8');
}

function scrub(value) {
  return String(value || '').replace(/bearer\s+[a-z0-9._-]+/gi, 'bearer [redacted]');
}

function spawnCli(commandPath, args, timeoutMs) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let child;
    const startedAt = Date.now();
    const sentinelMatch = String(args.join(' ')).match(/W056_FIX13_[A-Z0-9_]+/);
    const sentinel = sentinelMatch ? sentinelMatch[0] : '';

    function finish(payload) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const visibleOutput = stdout.trim() ? stdout : stdout + stderr;
      resolve(Object.assign({ stdout, stderr, output: visibleOutput, durationMs: Date.now() - startedAt }, payload));
    }

    try {
      if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(commandPath)) {
        const quote = (value) => "'" + String(value).replace(/'/g, "''") + "'";
        const psCommand = '& ' + quote(commandPath) + ' ' + args.map(quote).join(' ');
        child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand], {
          cwd: root,
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        });
      } else {
        child = spawn(commandPath, args, {
          cwd: root,
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        });
      }
    } catch (e) {
      finish({ ok: false, exitCode: null, whyFailed: e.message });
      return;
    }

    function stopChildProcess() {
      if (!child || child.killed) return;
      if (process.platform === 'win32' && child.pid) {
        try {
          spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore'
          });
          return;
        } catch (_) {}
      }
      try { child.kill('SIGTERM'); } catch (_) {}
    }

    const timer = setTimeout(() => {
      stopChildProcess();
      finish({ ok: false, exitCode: null, timeout: true, whyFailed: 'timeout' });
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      stdout += d.toString();
      if (sentinel && stdout.includes(sentinel)) stopChildProcess();
    });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (e) => finish({ ok: false, exitCode: null, whyFailed: e.message }));
    child.on('close', (code) => finish({ ok: code === 0, exitCode: code, timeout: false, whyFailed: code === 0 ? '' : 'exit ' + code }));
  });
}

(async () => {
  const sentinel = 'W056_FIX13_BUILDER_CLEAN_REPLY_OK';
  const prompt = 'Print exactly: ' + sentinel;
  const registry = providerDoctor.discoverAllProviders(path.join(root, 'workspace'));
  const opencode = providerDoctor.resolveProviderEntry(registry, 'opencode') || {};
  const automation = providerDoctor.getProviderAutomationCommand(opencode, root, prompt);
  const renderer = read('src/terminal/outputRenderer.cjs');
  const main = read('electron/main.js');
  const settings = read('src/renderer.js');

  let standaloneRaw = '';
  let builderRaw = '';
  let builderClean = '';
  let standaloneOk = false;
  let builderOk = false;

  if (automation && automation.command) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const standalone = await spawnCli(automation.command, automation.args, 120000);
      standaloneRaw = standalone.output || '';
      standaloneOk = standaloneRaw.includes(sentinel);
      if (standaloneOk) break;
    }
  }

  fs.writeFileSync(path.join(logsDir, 'w056_fix13_opencode_standalone_compare_raw.log'), scrub(standaloneRaw), 'utf8');

  if (opencode.commandPath) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const builder = await providerDoctor.invokePrompt({
        providerId: 'opencode',
        commandPath: opencode.commandPath,
        supportsPromptMode: true
      }, prompt, {
        cwd: root,
        timeoutMs: 120000,
        sentinel
      });
      builderRaw = builder.output || '';
      builderClean = normalizeProviderOutput('opencode', builderRaw, { showRawProviderEvents: false }).cleanOutput;
      builderOk = builderClean.includes(sentinel);
      if (builderOk) break;
    }
  }

  fs.writeFileSync(path.join(logsDir, 'w056_fix13_builder_route_raw.log'), scrub(builderRaw), 'utf8');
  fs.writeFileSync(path.join(logsDir, 'w056_fix13_builder_route_clean.log'), scrub(builderClean), 'utf8');

  const rawJsonLinePattern = /^\s*\{.*"(type|sessionID|timestamp|usage)".*\}\s*$/m;

  console.log('[1] OpenCode standalone vs AgentLoopHub builder route');
  check('opencode standalone command path from registry', Boolean(opencode.commandPath) && /opencode/i.test(opencode.commandPath));
  check('standalone raw output captured', fs.existsSync(path.join(logsDir, 'w056_fix13_opencode_standalone_compare_raw.log')) && standaloneRaw.length > 0 && standaloneOk);
  check('builder route raw output captured', fs.existsSync(path.join(logsDir, 'w056_fix13_builder_route_raw.log')) && builderRaw.length > 0);
  check('normalizeProviderOutput applied', renderer.includes('function normalizeProviderOutput') && builderClean === normalizeProviderOutput('opencode', builderRaw).cleanOutput);
  check('builder clean output contains W056_FIX13_BUILDER_CLEAN_REPLY_OK', builderOk);
  check('builder clean output does not contain raw JSON event lines', !rawJsonLinePattern.test(builderClean));
  check('raw output log saved', fs.existsSync(path.join(logsDir, 'w056_fix13_builder_route_raw.log')));
  check('clean output log saved', fs.existsSync(path.join(logsDir, 'w056_fix13_builder_route_clean.log')));
  check('debug raw output default false', settings.includes('DEFAULT_SHOW_RAW_PROVIDER_EVENTS = false') && main.includes('debugRawOutputDefaultFalse: true'));
  check('no credentials', registry.noCredentialsStored === true && !/api[_-]?key|password|token/i.test(builderClean));
  check('no model switch', main.includes('noModelSwitch: true') && !/--model|model switch/i.test(builderClean));
  check('no paid enable', !/paid|billing|subscribe/i.test(builderClean));

  console.log(`TOTAL=${total} FAIL=${failures}`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
