const { spawn, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROVIDER_STATUSES = [
  'NOT_FOUND',
  'INSTALLED_NOT_CHECKED',
  'INSTALLED_NOT_AUTHENTICATED',
  'MODEL_UNAVAILABLE',
  'SESSION_REQUIRED',
  'SESSION_INITIALIZING',
  'SESSION_READY',
  'READY',
  'ERROR',
  'ERROR_TIMEOUT',
  'ERROR_SESSION_NOT_FOUND'
];

const PROVIDER_META = {
  mock: { displayName: 'Mock', command: '', supportsPromptMode: false },
  opencode: { displayName: 'OpenCode', command: 'opencode', supportsPromptMode: true },
  claude: { displayName: 'Claude', command: 'claude', supportsPromptMode: false },
  codex: { displayName: 'Codex', command: 'codex', supportsPromptMode: false },
  gemini: { displayName: 'Gemini CLI', command: 'gemini', supportsPromptMode: false },
  agy: { displayName: 'Antigravity / AGY', command: 'agy', supportsPromptMode: false },
  goose: { displayName: 'Goose', command: 'goose', supportsPromptMode: false },
  aider: { displayName: 'Aider', command: 'aider', supportsPromptMode: false },
  reasonix: { displayName: 'Reasonix', command: 'reasonix', supportsPromptMode: true },
  dsnix: { displayName: 'Reasonix', command: 'dsnix', supportsPromptMode: true },
  custom: { displayName: 'Custom', command: '', supportsPromptMode: false }
};

function nowIso() { return new Date().toISOString(); }

function normalizeProviderId(name) {
  const normalized = String(name || 'mock').trim().toLowerCase();
  if (normalized === 'mock-builder' || normalized === 'mock-auditor') return 'mock';
  if (normalized === 'open-code') return 'opencode';
  if (normalized === 'antigravity') return 'agy';
  if (PROVIDER_META[normalized]) return normalized;
  return normalized;
}

function getRegistryPath(workspaceDir) {
  const wsDir = workspaceDir || path.join(process.cwd(), 'workspace');
  return path.join(wsDir, 'provider_registry.json');
}

function readRegistry(workspaceDir) {
  const p = getRegistryPath(workspaceDir);
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return { providers: {}, updatedAt: '', projectDir: process.cwd(), noCredentialsStored: true };
  }
}

function writeRegistry(registry, workspaceDir) {
  const p = getRegistryPath(workspaceDir);
  const wsDir = workspaceDir || path.join(process.cwd(), 'workspace');
  fs.mkdirSync(wsDir, { recursive: true });
  registry.updatedAt = nowIso();
  registry.projectDir = path.resolve(process.cwd());
  registry.noCredentialsStored = true;
  fs.writeFileSync(p, JSON.stringify(registry, null, 2), 'utf8');

  const mdPath = path.join(wsDir, 'provider_registry.md');
  const rows = ['# Provider Registry', '', 'No credentials stored.', '', '## Providers'];
  for (const [name, pvd] of Object.entries(registry.providers || {})) {
    rows.push('', '### ' + name);
    rows.push('- Status: ' + (pvd.status || 'missing'));
    rows.push('- Provider ID: ' + (pvd.providerId || name));
    rows.push('- Version: ' + (pvd.version || 'N/A'));
    rows.push('- Path: ' + (pvd.commandPath || pvd.resolvedPath || 'N/A'));
    rows.push('- Prompt mode: ' + Boolean(pvd.supportsPromptMode));
    rows.push('- Interactive session: ' + Boolean(pvd.supportsInteractiveSession));
    rows.push('- Checked at: ' + (pvd.checkedAt || pvd.lastCheckAt || 'never'));
    rows.push('- Last error: ' + (pvd.lastError || 'none'));
  }
  rows.push('', '---', 'Updated: ' + registry.updatedAt);
  fs.writeFileSync(mdPath, rows.join('\n'), 'utf8');
}

function runWhereExe(commandName) {
  try {
    const result = execSync('where.exe ' + commandName + ' 2>nul', {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true
    });
    return result.trim().split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  } catch (_) {
    return [];
  }
}

function commonPaths(providerId) {
  const command = PROVIDER_META[providerId] ? PROVIDER_META[providerId].command : providerId;
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const paths = [];
  if (command) {
    paths.push(path.join(home, 'AppData', 'Roaming', 'npm', command + '.ps1'));
    paths.push(path.join(home, 'AppData', 'Roaming', 'npm', command + '.cmd'));
    paths.push(path.join(home, 'AppData', 'Roaming', 'npm', command));
    paths.push(path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', command + '.exe'));
    paths.push(path.join(home, '.local', 'bin', command + '.exe'));
    paths.push(path.join(home, '.local', 'bin', command));
    paths.push(path.join(home, 'scoop', 'shims', command + '.cmd'));
    paths.push(path.join(home, 'scoop', 'shims', command + '.exe'));
  }
  if (providerId === 'claude') {
    paths.push(path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'claude.exe'));
  }
  if (providerId === 'gemini') {
    paths.push(path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'gemini.exe'));
  }
  if (providerId === 'agy') {
    paths.push(path.join(localAppData, 'agy', 'bin', 'agy.exe'));
    paths.push(path.join(localAppData, 'agy', 'bin', 'agy.cmd'));
    paths.push(path.join(localAppData, 'Programs', 'Antigravity', 'bin', 'agy.exe'));
    paths.push(path.join(localAppData, 'Programs', 'Antigravity', 'bin', 'antigravity.exe'));
    paths.push(path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'agy.exe'));
    paths.push(path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'antigravity.exe'));
  }
  if (providerId === 'goose') {
    paths.push(path.join(home, '.local', 'bin', 'goose.exe'));
    paths.push(path.join(home, '.local', 'bin', 'goose'));
    paths.push(path.join(localAppData, 'Programs', 'goose', 'goose.exe'));
  }
  if (providerId === 'aider') {
    paths.push(path.join(home, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'aider.exe'));
  }
  return paths;
}

function commandNameFromPath(commandPath) {
  return commandPath ? path.basename(commandPath) : '';
}

function detectVersion(commandPath) {
  if (!commandPath) return '';
  try {
    const result = execSync('"' + commandPath + '" --version 2>&1', {
      encoding: 'utf8',
      timeout: 12000,
      windowsHide: true,
      maxBuffer: 1024 * 1024
    });
    return result.trim().split(/\r?\n/).slice(0, 2).join(' | ').slice(0, 300);
  } catch (e) {
    const stdout = (e.stdout || '').toString().trim();
    const stderr = (e.stderr || '').toString().trim();
    return (stdout || stderr || '').split(/\r?\n/).slice(0, 2).join(' | ').slice(0, 300);
  }
}

function detectHelp(commandPath) {
  if (!commandPath) return '';
  try {
    const result = execSync('"' + commandPath + '" --help 2>&1', {
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024
    });
    return result.slice(0, 8000);
  } catch (e) {
    return ((e.stdout || '').toString() + '\n' + (e.stderr || '').toString()).slice(0, 8000);
  }
}

function scrubCredentialMarkers(text) {
  return String(text || '')
    .replace(/api[_-]?key/gi, 'api credential flag')
    .replace(/token/gi, 'credential unit')
    .replace(/password/gi, 'credential secret flag');
}

function inferPromptCapability(providerId, helpText) {
  if (providerId === 'opencode') return true;
  const text = String(helpText || '').toLowerCase();
  if (providerId === 'claude') return /\s-p[, ]|--print|--prompt/.test(text);
  if (providerId === 'codex') return /exec|--prompt|\s-p[, ]/.test(text);
  if (providerId === 'gemini') return /--prompt|\s-p[, ]|prompt/.test(text);
  if (providerId === 'agy') return false;
  if (providerId === 'goose') return /--prompt|run|session/.test(text);
  if (providerId === 'aider') return /--message|--msg|--prompt/.test(text);
  return false;
}

function promptTemplate(providerId) {
  if (providerId === 'opencode') return '"{commandPath}" "{projectDir}" --prompt "{prompt}"';
  if (providerId === 'claude') return '"{commandPath}" --print "{prompt}"';
  if (providerId === 'codex') return '"{commandPath}" exec --skip-git-repo-check "{prompt}"';
  if (providerId === 'gemini') return '"{commandPath}" --prompt "{prompt}"';
  if (providerId === 'agy') return '';
  if (providerId === 'goose') return '"{commandPath}" run "{prompt}"';
  if (providerId === 'aider') return '"{commandPath}" --message "{prompt}"';
  return '';
}

function discoverProvider(name, workspaceDir) {
  const providerId = normalizeProviderId(name);
  const meta = PROVIDER_META[providerId] || { displayName: providerId, command: providerId, supportsPromptMode: false };
  const checkedAt = nowIso();

  if (providerId === 'mock') {
    return {
      providerId,
      name: providerId,
      displayName: meta.displayName,
      status: 'ready',
      installed: true,
      commandPath: '',
      resolvedPath: '',
      commandName: '[internal mock]',
      version: 'internal',
      supportsPromptMode: false,
      supportsInteractiveSession: false,
      promptCommandTemplate: '',
      discovery: { whereExe: [], commonPathsChecked: [], commonPathMatches: [] },
      checkedAt,
      lastCheckAt: checkedAt,
      noCredentialsStored: true
    };
  }

  if (!meta.command) {
    return {
      providerId,
      name: providerId,
      displayName: meta.displayName,
      status: 'missing',
      installed: false,
      commandPath: '',
      resolvedPath: '',
      commandName: '',
      version: '',
      supportsPromptMode: false,
      supportsInteractiveSession: false,
      promptCommandTemplate: '',
      discovery: { whereExe: [], commonPathsChecked: [], commonPathMatches: [] },
      checkedAt,
      lastCheckAt: checkedAt,
      lastError: 'Custom provider is intentionally not auto-discovered.',
      noCredentialsStored: true
    };
  }

  const whereMatches = runWhereExe(meta.command);
  const common = commonPaths(providerId);
  const commonMatches = common.filter((p) => fs.existsSync(p));
  // Prefer .ps1 over .cmd: pwsh inherits full user PATH (including node from nvm/fnm/volta),
  // while cmd.exe in node-pty may not. .exe is preferred when all three exist.
  var wherePs1 = whereMatches.find(function(p) { return p.toLowerCase().endsWith('.ps1'); });
  var whereCmd = whereMatches.find(function(p) { return p.toLowerCase().endsWith('.cmd'); });
  var whereExe = whereMatches.find(function(p) { return p.toLowerCase().endsWith('.exe'); });
  let commandPath = whereExe || wherePs1 || whereCmd || whereMatches[0]
    || commonMatches[0]
    || '';
  let helpText = '';
  let version = '';
  let supportsPromptMode = false;
  let status = 'missing';
  let lastError = '';

  // 直接执行回退：适配应用执行别名等非 PATH 安装方式
  if (!commandPath && meta.command) {
    try {
      var directVer = require('child_process').execSync('"' + meta.command + '" --version 2>&1', { encoding: 'utf8', timeout: 8000, windowsHide: true }).trim();
      if (directVer && directVer.length > 0) {
        commandPath = meta.command;
        version = directVer.slice(0, 80);
        status = 'ready';
      }
    } catch (_) {}
  }

  if (commandPath) {
    version = detectVersion(commandPath);
    helpText = detectHelp(commandPath);
    supportsPromptMode = inferPromptCapability(providerId, helpText);
    status = 'ready';
    if ((providerId === 'claude' || providerId === 'codex' || providerId === 'gemini' || providerId === 'goose' || providerId === 'aider') && !supportsPromptMode) {
      status = 'readiness_only';
      lastError = 'CLI discovered, but non-interactive prompt capability was not detected from help output.';
    }
  } else {
    lastError = 'Command not found by where.exe or common path scan.';
  }

  return {
    providerId,
    name: providerId,
    displayName: meta.displayName,
    status,
    installed: Boolean(commandPath),
    commandPath,
    resolvedPath: commandPath,
    commandName: commandNameFromPath(commandPath),
    version,
    launchable: Boolean(commandPath),
    commandKind: commandPath ? path.extname(commandPath).replace('.', '') || 'command' : 'not_found',
    supportsPromptMode,
    supportsInteractiveSession: false,
    automationMode: providerId === 'opencode' ? 'tui_prompt' : (supportsPromptMode ? 'real_prompt_invocation' : 'readiness_only'),
    promptCommandTemplate: supportsPromptMode ? promptTemplate(providerId) : '',
    actualPromptCommandTemplate: providerId === 'opencode' && supportsPromptMode
      ? '"{commandPath}" run --format json --dangerously-skip-permissions --dir "{projectDir}" "{prompt}"'
      : (supportsPromptMode ? promptTemplate(providerId) : ''),
    helpExcerpt: scrubCredentialMarkers(helpText).slice(0, 1200),
    discovery: {
      whereExeCommand: 'where.exe ' + meta.command,
      whereExe: whereMatches,
      commonPathsChecked: common,
      commonPathMatches: commonMatches
    },
    checkedAt,
    lastCheckAt: checkedAt,
    lastError,
    noCredentialsStored: true,
    noGlobalPathMutation: true,
    noInstallAttempted: true,
    noCredentialRead: true
  };
}

// 扫描常见安装目录，返回发现的可执行文件名
function scanInstallDirsForCli() {
  var pathMod = require('path');
  var fsMod = require('fs');
  var osMod = require('os');
  var home = osMod.homedir();
  var localAppData = process.env.LOCALAPPDATA || pathMod.join(home, 'AppData', 'Local');
  var found = [];

  var scanDirs = [
    pathMod.join(home, 'AppData', 'Roaming', 'npm'),
    pathMod.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
    pathMod.join(home, 'scoop', 'shims'),
    pathMod.join(home, '.local', 'bin'),
    pathMod.join(localAppData, 'agy', 'bin')
  ];

  scanDirs.forEach(function(dir) {
    try {
      if (!fsMod.existsSync(dir)) return;
      var entries = fsMod.readdirSync(dir);
      entries.forEach(function(entry) {
        var ext = pathMod.extname(entry).toLowerCase();
        if (ext === '.exe' || ext === '.cmd' || ext === '' || ext === '.bat') {
          var name = pathMod.basename(entry, ext);
          if (found.indexOf(name) < 0 && name !== 'node' && name !== 'npm' && name !== 'npx') {
            found.push(name);
          }
        }
      });
    } catch (_) {}
  });

  return found;
}

function discoverAllProviders(workspaceDir) {
  const providers = {};
  // 基础 CLl + 动态扫描
  var baseNames = ['mock', 'opencode', 'claude', 'codex', 'gemini', 'agy', 'goose', 'aider', 'reasonix', 'custom'];
  var scanned = scanInstallDirsForCli();
  var allNames = baseNames.slice();
  scanned.forEach(function(name) {
    if (allNames.indexOf(name) < 0) allNames.push(name);
  });
  allNames.forEach((name) => {
    providers[name] = discoverProvider(name, workspaceDir);
  });
  const registry = {
    providers,
    updatedAt: nowIso(),
    projectDir: process.cwd(),
    noCredentialsStored: true,
    discoveryAttempted: allNames.filter(function(n) { return n !== 'mock' && n !== 'custom'; }),
    noGlobalPathMutation: true,
    noInstallAttempted: true
  };
  writeRegistry(registry, workspaceDir);
  return registry;
}

function resolveProviderEntry(registry, name) {
  const providerId = normalizeProviderId(name);
  if (!registry || !registry.providers) return null;
  if (registry.providers[providerId]) return registry.providers[providerId];
  return Object.values(registry.providers).find((p) => normalizeProviderId(p.providerId || p.name) === providerId) || null;
}

function updateProviderInRegistry(registry, name, patch) {
  const providerId = normalizeProviderId(name);
  if (!registry.providers) registry.providers = {};
  if (!registry.providers[providerId]) registry.providers[providerId] = discoverProvider(providerId);
  Object.assign(registry.providers[providerId], patch, {
    providerId,
    name: providerId,
    lastCheckAt: nowIso(),
    checkedAt: nowIso(),
    noCredentialsStored: true
  });
  return registry;
}

function updateRoleInRegistry(registry, providerName, role, patch) {
  const providerId = normalizeProviderId(providerName);
  const pvd = resolveProviderEntry(registry, providerId);
  if (!pvd) return registry;
  if (!pvd.roles) pvd.roles = {};
  if (!pvd.roles[role]) pvd.roles[role] = { status: 'PENDING', lastSentinel: '', lastCheckAt: '' };
  Object.assign(pvd.roles[role], patch, { lastCheckAt: nowIso() });
  registry.providers[providerId] = pvd;
  return registry;
}

function spawnCli(commandPath, args, options) {
  // W067-FIX4: Use shell:true for .cmd/.bat on Windows (cmd.exe /d /s /c wrapper)
  var childEnv = options.env || Object.assign({}, process.env);
  // W067-FIX6: Clean OPENCODE_SERVER_* vars when options.cleanOpencodeEnv is set
  if (options.cleanOpencodeEnv) {
    var cleanedKeys = [];
    for (var key of Object.keys(childEnv)) {
      if (/^OPENCODE_SERVER_/i.test(key)) {
        delete childEnv[key];
        cleanedKeys.push(key);
      }
    }
    options._envCleanedKeys = cleanedKeys;
  }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(commandPath)) {
    return spawn(commandPath, args, {
      cwd: options.cwd,
      shell: true,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv
    });
  }
  return spawn(commandPath, args, {
    cwd: options.cwd,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: childEnv
  });
}

function stopChildProcess(child) {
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

function invokePrompt(provider, prompt, options = {}) {
  const providerId = normalizeProviderId(provider.providerId || provider.name);
  const cwd = options.cwd || process.cwd();
  const timeoutMs = options.timeoutMs || 120000;
  const commandPath = provider.commandPath || provider.resolvedPath;
  const startedAt = Date.now();
  let promptFilePath = '';
  let args;
  var _envCleanedKeys = [];

  if (!commandPath) {
    return Promise.resolve({
      ok: false,
      providerId,
      commandPath: '',
      args: [],
      command: '',
      stdout: '',
      stderr: '',
      output: '',
      exitCode: null,
      timeout: false,
      killedAfterOutput: false,
      whyFailed: 'missing commandPath'
    });
  }

  // W067-FIX5: OpenCode receives input.md via --file + short positional instruction.
  // No --format json (we don't depend on stdout JSON), no temp file needed.
  if (providerId === 'opencode') {
    var inputPath = options.inputPath || '';
    // Strip leading/trailing quotes and backslashes that break CLI args
    var safeInputPath = String(inputPath || '').replace(/^["']+|["']+$/g, '').replace(/\\\\/g, '\\');
    var projectDir = options.projectDir || options.cwd || process.cwd();
    args = [
      'run',
      '--dangerously-skip-permissions',
      '--dir', projectDir
    ];
    if (safeInputPath && require('fs').existsSync(safeInputPath)) {
      args.push('--file', safeInputPath);
    }
    // No positional message — opencode treats positional as file to check.
    // The task instructions are entirely in the attached input.md file.
  }
  else if (providerId === 'claude') args = ['--print', '--dangerously-skip-permissions', prompt];
  else if (providerId === 'codex') args = ['exec', '--skip-git-repo-check', prompt];
  else if (providerId === 'gemini') args = ['--prompt', prompt];
  else if (providerId === 'goose') args = ['run', prompt];
  else if (providerId === 'aider') args = ['--message', prompt];
  else args = [prompt];

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let killedAfterOutput = false;
    let child;
    const command = '"' + commandPath + '" ' + args.map((a) => JSON.stringify(a)).join(' ');

    function finish(payload) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (promptFilePath) {
        try { fs.unlinkSync(promptFilePath); } catch (_) {}
      }
      const visibleOutput = providerId === 'opencode' && stdout.trim() ? stdout : stdout + stderr;
      resolve(Object.assign({
        providerId,
        commandPath,
        args,
        command,
        stdout,
        stderr,
        output: visibleOutput,
        durationMs: Date.now() - startedAt,
        killedAfterOutput,
        _envCleanedKeys: _envCleanedKeys
      }, payload));
    }

    try {
      var spawnOptions = { cwd: cwd };
      if (providerId === 'opencode') {
        spawnOptions.cleanOpencodeEnv = true;
      }
      child = spawnCli(commandPath, args, spawnOptions);
      _envCleanedKeys = spawnOptions._envCleanedKeys || [];
    } catch (e) {
      finish({ ok: false, exitCode: null, timeout: false, whyFailed: e.message });
      return;
    }

    const timer = setTimeout(() => {
      if (child && !child.killed) {
        stopChildProcess(child);
      }
      finish({ ok: false, exitCode: null, timeout: true, whyFailed: 'timeout' });
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      stdout += d.toString();
      const sentinel = options.sentinel || '';
      if (sentinel && stdout.includes(sentinel) && child && !child.killed) {
        killedAfterOutput = true;
        stopChildProcess(child);
      }
    });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (e) => finish({ ok: false, exitCode: null, timeout: false, whyFailed: e.message }));
    child.on('close', (code) => {
      const sentinel = options.sentinel || '';
      const sentinelFound = sentinel ? (stdout.includes(sentinel) || stderr.includes(sentinel)) : true;
      finish({
        ok: sentinel ? sentinelFound : code === 0,
        exitCode: code,
        timeout: false,
        sentinelFound,
        whyFailed: sentinelFound ? '' : 'sentinel not found'
      });
    });
  });
}

async function startAndCaptureSession(cmdPath, cwd, timeoutMs) {
  return {
    spawned: false,
    sessionId: '',
    captureMethod: 'not_used_in_fix10',
    stderr: '',
    error: 'W056 FIX10 uses real prompt invocation instead of serve session capture.',
    commandPath: cmdPath,
    cwd,
    timeoutMs
  };
}

async function verifyReadiness(cmdPath, sessionId, sentinel, cwd, timeoutMs) {
  const provider = { providerId: 'opencode', commandPath: cmdPath, supportsPromptMode: true };
  const result = await invokePrompt(provider, 'Print exactly: ' + sentinel, {
    cwd,
    timeoutMs: timeoutMs || 120000,
    sentinel
  });
  return {
    spawnAttempted: true,
    processStarted: Boolean(cmdPath),
    realCliStarted: Boolean(cmdPath),
    realCliCompleted: Boolean(result.ok),
    exitCode: result.exitCode,
    sentinelFound: Boolean(result.sentinelFound),
    sentinel,
    stdoutTail: result.stdout.slice(-2000),
    stderrTail: result.stderr.slice(-1000),
    durationMs: result.durationMs || 0,
    errorCode: result.ok ? null : (result.timeout ? 'TIMEOUT' : 'NO_SENTINEL'),
    commandShape: 'opencode "<projectDir>" --prompt "<prompt>"',
    killedAfterOutput: Boolean(result.killedAfterOutput)
  };
}

function getProviderAutomationCommand(provider, projectDir, prompt) {
  const providerId = normalizeProviderId(provider.providerId || provider.name);
  if (providerId === 'opencode' && provider.commandPath) {
    return {
      command: provider.commandPath,
      args: ['run', '--dangerously-skip-permissions', '--dir', projectDir, prompt],
      shape: 'opencode run --dangerously-skip-permissions --dir "<projectDir>" "<prompt>"',
      method: 'real_prompt_invocation'
    };
  }
  return null;
}

// W073-FIX3: Detect configured status from help/version output
// Never reads credential values - only detects setup/login prompt patterns
function detectConfiguredStatus(providerId, helpText, version) {
  if (!helpText && !version) return 'unknown';
  var text = (helpText + ' ' + version).toLowerCase();

  // Aider: "No LLM model was specified and no API keys were provided"
  if (providerId === 'aider') {
    if (/no llm model|no api key|no model specified|api key.*required|provide.*api key/i.test(text)) {
      return 'model_required';
    }
    if (/login|sign.?in|authenticate|setup.*required/i.test(text)) {
      return 'setup_required';
    }
  }

  // Codex: auth/API check patterns
  if (providerId === 'codex') {
    if (/not authenticated|login required|sign.?in|auth.*required/i.test(text)) {
      return 'login_required';
    }
    if (/api key|no key|provide.*key/i.test(text)) {
      return 'api_key_required';
    }
  }

  // AGY/Antigravity: OAuth/login patterns
  if (providerId === 'agy') {
    if (/not logged in|login required|authenticate|gcloud auth|oauth/i.test(text)) {
      return 'login_required';
    }
    if (/project.*not set|no project|gcloud config|configure.*project/i.test(text)) {
      return 'setup_required';
    }
  }

  // Goose
  if (providerId === 'goose') {
    if (/not authenticated|login required|api key|no provider set|configure.*model/i.test(text)) {
      return 'setup_required';
    }
  }

  // Claude
  if (providerId === 'claude') {
    if (/not logged in|login required|claude login|setup/i.test(text)) {
      return 'login_required';
    }
  }

  // OpenCode
  if (providerId === 'opencode') {
    if (/not configured|no config|setup.*required|no api keys/i.test(text)) {
      return 'setup_required';
    }
  }

  return 'unknown';
}

// W073-FIX7: Detect automation adapter - oneShotReady is no longer the only gate
// autoCapable = oneShotReady || adapter in [claude_print, pty_prompt_resultfile, custom_pty_prompt_resultfile]
function detectAutomationAdapter(providerId, oneShotReady, configuredStatus, commandFound) {
  if (providerId === 'mock') return 'mock_internal';

  // Claude: use --print (one-shot) when ready
  if (providerId === 'claude' && oneShotReady) return 'claude_print';

  // pty_prompt_resultfile: inject prompt via PTY, wait for result.json on disk
  // Available for any CLI that is detected and launchable (auto-capable via PTY)
  if (commandFound && ['opencode', 'codex', 'gemini', 'goose', 'aider', 'agy'].includes(providerId)) {
    return 'pty_prompt_resultfile';
  }

  // Custom: returns custom_pty_prompt_resultfile when configured
  if (providerId === 'custom' && commandFound) return 'custom_pty_prompt_resultfile';

  return 'none';
}

// W073-FIX7: Auto-capable = oneShotReady || has pty_prompt_resultfile adapter
function isAutoCapable(providerId, oneShotReady, automationAdapter, configuredStatus) {
  if (providerId === 'mock') return true;
  if (oneShotReady) return true;
  // pty_prompt_resultfile adapters are auto-capable even without oneShotReady
  if (['pty_prompt_resultfile', 'custom_pty_prompt_resultfile'].includes(automationAdapter)) {
    // But block if SETUP_REQUIRED / LOGIN_REQUIRED / MODEL_REQUIRED / API_KEY_REQUIRED
    if (['setup_required', 'login_required', 'model_required', 'api_key_required'].includes(configuredStatus)) {
      return false;
    }
    return true;
  }
  return false;
}

// W073-FIX7: Get sendStrategy per provider for PTY prompt injection
function getProviderSendStrategy(providerId) {
  var strategies = {
    opencode: {
      adapter: 'pty_prompt_resultfile',
      pasteMode: 'write',
      submitKey: '\r',
      commandHint: 'opencode will process the task from input.md attached.'
    },
    claude: {
      adapter: 'claude_print',
      pasteMode: 'write',
      submitKey: '\r'
    },
    codex: {
      adapter: 'pty_prompt_resultfile',
      pasteMode: 'write',
      submitKey: '\r',
      commandHint: 'codex will process the task. Ensure you are logged in (codex login).'
    },
    goose: {
      adapter: 'pty_prompt_resultfile',
      pasteMode: 'write',
      submitKey: '\r',
      commandHint: 'goose will process the task. Ensure a model provider is configured.'
    },
    aider: {
      adapter: 'pty_prompt_resultfile',
      pasteMode: 'write',
      submitKey: '\r',
      commandHint: 'aider will process the task. Ensure LLM model and API key are configured.'
    },
    agy: {
      adapter: 'pty_prompt_resultfile',
      pasteMode: 'write',
      submitKey: '\r',
      commandHint: 'agy / antigravity will process the task. Ensure you are logged in (OAuth).'
    },
    gemini: {
      adapter: 'pty_prompt_resultfile',
      pasteMode: 'write',
      submitKey: '\r'
    },
    custom: {
      adapter: 'custom_pty_prompt_resultfile',
      pasteMode: 'write',
      submitKey: '\r'
    },
    mock: {
      adapter: 'mock_internal',
      pasteMode: 'none',
      submitKey: ''
    }
  };
  return strategies[providerId] || { adapter: 'none', pasteMode: 'write', submitKey: '\r' };
}

// W070: Unified provider capability detection
function detectAllCapabilities(workspaceDir, projectDir) {
  var now = nowIso();
  var caps = {};
  var providerIds = ['claude', 'opencode', 'codex', 'gemini', 'agy', 'goose', 'aider'];

  for (var i = 0; i < providerIds.length; i++) {
    var pid = providerIds[i];
    var meta = PROVIDER_META[pid] || { displayName: pid, command: pid };
    var entry = discoverProvider(pid, workspaceDir);
    var commandPath = entry.commandPath || '';
    var commandFound = Boolean(commandPath && require('fs').existsSync(commandPath));
    var version = entry.version || '';
    var interactivePtyReady = commandFound;
    var manualReady = commandFound;

    // W071: Direct Relay Mode - new execution mode hierarchy
    // oneShot -> direct_visible_pty -> manual
    var oneShotReady = false;
    var oneShotMode = '';
    var visiblePtyAutomatable = false;
    var directVisiblePtyReady = false;
    var lastError = entry.lastError || '';
    var executionModes = [];
    var recommendedMode = 'manual';

    if (commandFound) {
      if (manualReady) executionModes.push('manual');

      // Real-shape one-shot smoke
      var oneShotSmoke = detectOneShotWithRealShapeSmoke(pid, commandPath, projectDir || process.cwd());
      oneShotReady = oneShotSmoke.available;
      oneShotMode = oneShotSmoke.mode || '';

      if (oneShotReady) {
        executionModes.push('oneshot');
      }

    // W071-FIX1: Direct Visible PTY is always available if CLI is found and interactive
    // This is for MANUAL use (user can launch CLI in terminal)
    // visiblePtyAutomatable = proven that auto-instruction-then-result.json works
    // For OpenCode (oneShot fails): directVisiblePtyReady=true but visiblePtyAutomatable=false until verified
    if (interactivePtyReady) {
      directVisiblePtyReady = true;
      executionModes.push('direct_visible_pty');
      // Only mark as automatable if oneShot also works (means CLI can follow instructions)
      // For OpenCode where oneShot fails, visiblePtyAutomatable stays false
      visiblePtyAutomatable = oneShotReady;
    }

      // W071: Preferred mode: direct_visible_pty (user sees real CLI output)
      // Fallback: oneshot (headless), then manual
      if (directVisiblePtyReady) {
        recommendedMode = 'direct_visible_pty';
      } else if (oneShotReady) {
        recommendedMode = 'oneshot';
      } else {
        recommendedMode = 'manual';
      }

      if (!oneShotReady && !directVisiblePtyReady) {
        lastError = oneShotSmoke.reason || lastError;
      }
    } else {
      lastError = 'Command not found';
    }

    var configuredStatus = detectConfiguredStatus(pid, entry.helpExcerpt || '', version);
    var adapter = detectAutomationAdapter(pid, oneShotReady, configuredStatus, commandFound);
    var autoCapable = isAutoCapable(pid, oneShotReady, adapter, configuredStatus);
    var sendStrategy = getProviderSendStrategy(pid);

    caps[pid] = {
      provider: pid,
      label: meta.displayName,
      listed: true,
      commandFound: commandFound,
      commandPath: commandPath,
      pathExists: commandFound,
      source: entry.discovery ? (entry.discovery.whereExe.length > 0 ? 'PATH/where.exe' : (entry.discovery.commonPathMatches.length > 0 ? 'common_path' : 'unknown')) : 'unknown',
      version: version,
      launchable: Boolean(commandPath),
      startupMode: commandFound ? (commandPath.toLowerCase().endsWith('.ps1') ? 'PS1_SCRIPT' : commandPath.toLowerCase().endsWith('.cmd') ? 'CMD_SCRIPT' : commandPath.toLowerCase().endsWith('.exe') ? 'NATIVE_EXE' : 'NPM_SHIM') : 'N/A',
      interactivePtyReady: interactivePtyReady,
      manualPtyReady: manualReady,
      manualReady: manualReady,
      ptyStatus: 'DISCONNECTED',
      oneShotReady: oneShotReady,
      oneShotMode: oneShotMode,
      directVisiblePtyReady: directVisiblePtyReady,
      visiblePtyAutomatable: visiblePtyAutomatable,
      configuredStatus: configuredStatus,
      automationAdapter: adapter,
      autoCapable: autoCapable,
      bridgeAvailable: Boolean(commandFound && !oneShotReady),
      sendStrategy: sendStrategy,
      executionModes: executionModes,
      recommendedMode: recommendedMode,
      defaultExecutionMode: autoCapable ? (oneShotReady ? 'oneshot' : 'direct_visible_pty') : (manualReady ? 'manual' : 'unavailable'),
      lastError: lastError,
      limitations: [],
      checkedAt: now
    };
  }

  // Also add mock
  caps.mock = {
    provider: 'mock',
    label: 'Mock',
    listed: true,
    commandFound: false,
    commandPath: '',
    pathExists: false,
    source: 'internal',
    version: 'internal',
    launchable: false,
    startupMode: 'N/A',
    interactivePtyReady: false,
    manualPtyReady: false,
    manualReady: false,
    ptyStatus: 'DISCONNECTED',
    oneShotReady: true,
    oneShotMode: 'mock-internal',
    directVisiblePtyReady: false,
    visiblePtyAutomatable: false,
    configuredStatus: 'test_only',
    automationAdapter: 'mock_internal',
    autoCapable: true,
    bridgeAvailable: false,
    sendStrategy: getProviderSendStrategy('mock'),
    executionModes: ['oneshot'],
    recommendedMode: 'oneshot',
    defaultExecutionMode: 'oneshot',
    lastError: '',
    limitations: ['Test only - not a real CLI'],
    checkedAt: now
  };

  // Also add custom
  caps.custom = {
    provider: 'custom',
    label: 'Custom',
    listed: true,
    commandFound: false,
    commandPath: '',
    pathExists: false,
    source: 'user_defined',
    version: '',
    launchable: false,
    startupMode: 'user_defined',
    interactivePtyReady: false,
    manualPtyReady: false,
    manualReady: false,
    ptyStatus: 'DISCONNECTED',
    oneShotReady: false,
    oneShotMode: '',
    directVisiblePtyReady: false,
    visiblePtyAutomatable: false,
    configuredStatus: 'not_configured',
    automationAdapter: 'none',
    autoCapable: false,
    bridgeAvailable: false,
    sendStrategy: getProviderSendStrategy('custom'),
    executionModes: [],
    recommendedMode: 'manual',
    defaultExecutionMode: 'unavailable',
    lastError: '',
    limitations: ['Not configured - set commandPath in settings'],
    checkedAt: now
  };

  // Write capability registry to workspace
  var capPath = require('path').join(workspaceDir || process.cwd(), 'provider_capabilities.json');
  try {
    require('fs').writeFileSync(capPath, JSON.stringify(caps, null, 2), 'utf8');
  } catch (_) {}

  return caps;
}

// W070: Real-shape one-shot smoke detection
// Uses actual file write test (not short messages) to prevent false positives
function detectOneShotWithRealShapeSmoke(providerId, commandPath, cwd) {
  if (!commandPath || !require('fs').existsSync(commandPath)) {
    return { available: false, reason: 'COMMAND_NOT_FOUND', mode: '' };
  }

  // Claude: --print is always available
  if (providerId === 'claude') {
    // Quick check: can we spawn --help
    try {
      var helpResult = require('child_process').spawnSync(commandPath, ['--help'], {
        cwd: cwd,
        shell: /\.(cmd|bat)$/i.test(commandPath),
        windowsHide: true,
        timeout: 10000,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      });
      var helpText = (helpResult.stdout || '') + (helpResult.stderr || '');
      if (helpText.includes('--print') || helpText.includes(' -p')) {
        return { available: true, mode: 'claude-print' };
      }
      if (helpText.includes('--file')) {
        return { available: true, mode: 'claude-file' };
      }
      return { available: true, mode: 'claude-default' };
    } catch (e) {
      return { available: false, reason: 'CLAUDE_SPAWN_ERROR: ' + e.message, mode: '' };
    }
  }

  // OpenCode: real-shape smoke test with actual file write
  if (providerId === 'opencode') {
    try {
      // Create temp directory and a real input.md requesting a probe file write
      var os = require('os');
      var pathLib = require('path');
      var fsLib = require('fs');
      var tmpBase = pathLib.join(os.tmpdir(), '.w070_opencode_smoke_' + Date.now());
      fsLib.mkdirSync(tmpBase, { recursive: true });

      var inputPath = pathLib.join(tmpBase, 'input.md');
      var probePath = pathLib.join(tmpBase, 'w070_probe.txt');
      var resultPath = pathLib.join(tmpBase, 'result.json');

      fsLib.writeFileSync(inputPath, [
        '你是 AgentLoopHub Mini 的 Builder（能力检测 smoke test）。',
        '这是一个全新的 smoke test 任务。',
        '',
        '=== 任务 ===',
        '在 targetDir 内创建一个文件：' + probePath,
        '内容为：W070_SMOKE_OK_DATE=' + new Date().toISOString(),
        '',
        '必须使用文件编辑工具创建此文件。',
        '',
        '=== result.json ===',
        '创建完成后，写入 result.json 到：' + resultPath,
        '内容：{"type":"builder_result","status":"BUILDER_DONE","target_dir":"' + tmpBase.replace(/\\/g, '\\\\') + '","files_changed":["w070_probe.txt"]}',
        '',
        '不要写任何其他文件到 targetDir。',
        '完成后退退出。'
      ].join('\n'), 'utf8');

      var cleanEnv = {};
      for (var ek of Object.keys(process.env)) {
        if (!/^OPENCODE_SERVER_/i.test(ek)) {
          cleanEnv[ek] = process.env[ek];
        }
      }

      var smokeResult = require('child_process').spawnSync(commandPath, [
        'run',
        '--dangerously-skip-permissions',
        '--dir', tmpBase,
        '--file', inputPath
      ], {
        cwd: tmpBase,
        shell: /\.(cmd|bat)$/i.test(commandPath),
        windowsHide: true,
        timeout: 60000,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: cleanEnv
      });

      var probeExists = fsLib.existsSync(probePath);
      var probeContent = '';
      if (probeExists) {
        try { probeContent = fsLib.readFileSync(probePath, 'utf8'); } catch (_) {}
      }

      // Cleanup
      try { fsLib.unlinkSync(inputPath); } catch (_) {}
      try { if (probeExists) fsLib.unlinkSync(probePath); } catch (_) {}
      try { if (fsLib.existsSync(resultPath)) fsLib.unlinkSync(resultPath); } catch (_) {}
      try { fsLib.rmdirSync(tmpBase); } catch (_) {}

      var output = (smokeResult.stdout || '') + (smokeResult.stderr || '');

      if (probeExists && probeContent.indexOf('W070_SMOKE_OK') !== -1) {
        return { available: true, mode: 'opencode-run' };
      }

      if (smokeResult.status !== 0 && smokeResult.status !== null) {
        return {
          available: false,
          mode: 'opencode-run',
          reason: 'OPENCODE_RUN_REAL_SHAPE_SMOKE_FAILED: exitCode=' + smokeResult.status + ' probeExists=' + probeExists + ' ' + output.slice(0, 200).replace(/\n/g, ' ')
        };
      }

      return {
        available: false,
        mode: 'opencode-run',
        reason: 'OPENCODE_RUN_REAL_SHAPE_SMOKE_FAILED: no probe file created. ' + output.slice(0, 200).replace(/\n/g, ' ')
      };
    } catch (e) {
      return { available: false, reason: 'OPENCODE_REAL_SHAPE_SMOKE_ERROR: ' + e.message, mode: '' };
    }
  }

  // Codex
  if (providerId === 'codex') {
    if (checkCodexAdapter()) {
      return { available: true, mode: 'codex-exec' };
    }
    return { available: false, reason: 'CODEX_ONESHOT_ADAPTER_NOT_READY', mode: '' };
  }

  // Gemini, Goose, Aider - untested
  return { available: false, reason: 'PROVIDER_NOT_ONE_SHOT_TESTED_YET', mode: '' };
}

function testOpencodeRunQuick(commandPath) {
  if (!commandPath || !require('fs').existsSync(commandPath)) {
    return { available: false, reason: 'COMMAND_NOT_FOUND' };
  }
  try {
    var cleanEnv = {};
    for (var k of Object.keys(process.env)) {
      if (!/^OPENCODE_SERVER_/i.test(k)) {
        cleanEnv[k] = process.env[k];
      }
    }
    var result = require('child_process').spawnSync(commandPath,
      ['run', '--dangerously-skip-permissions', '--model', 'deepseek/deepseek-chat', 'test'],
      {
        cwd: process.cwd(),
        shell: /\.(cmd|bat)$/i.test(commandPath),
        windowsHide: true,
        timeout: 15000,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: cleanEnv
      }
    );
    var output = (result.stdout || '') + (result.stderr || '');
    if (result.status !== 0) {
      return { available: false, reason: 'OPENCODE_RUN_UNAVAILABLE: exitCode=' + result.status + ' ' + output.slice(0, 150).replace(/\n/g, ' ') };
    }
    if (output.includes('Session not found') || output.includes('File not found')) {
      return { available: false, reason: 'OPENCODE_RUN_UNAVAILABLE: ' + output.slice(0, 200).replace(/\n/g, ' ') };
    }
    return { available: true, reason: '' };
  } catch (e) {
    return { available: false, reason: 'SPAWN_ERROR: ' + e.message };
  }
}

// W071: Detect if a provider can be launched in direct visible PTY mode
// This checks if the CLI binary is executable and can be spawned (no smoke test needed)
function detectDirectVisiblePtyReadiness(providerId, commandPath) {
  if (!commandPath || !require('fs').existsSync(commandPath)) {
    return { ready: false, reason: 'COMMAND_NOT_FOUND', commandPath: commandPath || '' };
  }
  // Quick spawn test - just try to launch and immediately check for errors
  try {
    var isWindowsCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(commandPath);
    var probeArgs = [];
    if (providerId === 'opencode') {
      probeArgs = ['--help'];
    } else if (providerId === 'claude') {
      probeArgs = ['--help'];
    } else {
      probeArgs = ['--help'];
    }
    var result = require('child_process').spawnSync(commandPath, probeArgs, {
      shell: isWindowsCmd,
      windowsHide: true,
      timeout: 10000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    var output = (result.stdout || '') + (result.stderr || '');
    if (output.length > 0) {
      return { ready: true, reason: 'SPAWNABLE', commandPath: commandPath, helpExcerpt: output.slice(0, 200) };
    }
    return { ready: true, reason: 'SPAWNABLE_SILENT', commandPath: commandPath };
  } catch (e) {
    return { ready: false, reason: 'SPAWN_ERROR: ' + e.message, commandPath: commandPath };
  }
}

function cleanOpencodeEnvForSpawn(base) {
  var env = Object.assign({}, base || process.env);
  var cleaned = [];
  for (var key of Object.keys(env)) {
    if (/^OPENCODE_SERVER_/i.test(key)) {
      delete env[key];
      cleaned.push(key);
    }
  }
  return env;
}

function checkCodexAdapter() {
  return false;
}

module.exports = {
  PROVIDER_STATUSES,
  normalizeProviderId,
  discoverProvider,
  discoverAllProviders,
  detectAllCapabilities,
  detectAutomationAdapter,
  isAutoCapable,
  getProviderSendStrategy,
  detectDirectVisiblePtyReadiness,
  readRegistry,
  writeRegistry,
  resolveProviderEntry,
  updateProviderInRegistry,
  updateRoleInRegistry,
  getProviderAutomationCommand,
  invokePrompt,
  startAndCaptureSession,
  verifyReadiness,
  getRegistryPath,
  nowIso
};
