const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const KNOWN_PATHS = {
  opencode: [
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'opencode.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'opencode'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'opencode.exe'),
    () => path.join(os.homedir(), 'scoop', 'shims', 'opencode.cmd'),
    () => path.join(os.homedir(), 'scoop', 'shims', 'opencode.exe')
  ]
};

function getNpmGlobalBinDir() {
  try {
    const prefix = execSync('npm config get prefix 2>nul', { encoding: 'utf8', timeout: 5000 }).trim();
    if (prefix) {
      return {
        prefix,
        cmdPath: path.join(prefix, 'opencode.cmd'),
        shimPath: path.join(prefix, 'opencode')
      };
    }
  } catch (_) {}
  return null;
}

function runWhereExe(target) {
  try {
    const result = execSync(`where.exe ${target} 2>nul`, { encoding: 'utf8', timeout: 8000 });
    const lines = result.trim().split('\r\n').filter(Boolean);
    return lines.length > 0 ? lines : [];
  } catch (_) {
    return [];
  }
}

function checkKnownPaths() {
  const results = [];
  for (const fn of KNOWN_PATHS.opencode) {
    try {
      const p = fn();
      if (fs.existsSync(p)) {
        results.push({ path: p, source: 'known_path', exists: true });
      }
    } catch (_) {}
  }
  return results;
}

function checkFileKind(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.exe') return 'exe';
  if (ext === '.cmd') return 'cmd';
  if (ext === '.bat') return 'bat';
  if (ext === '.ps1') return 'ps1';
  if (ext === '') {
    const content = fs.readFileSync(filePath, 'utf8').slice(0, 200);
    if (content.includes('node')) return 'node_shim';
    if (content.includes('#!/')) return 'unix_shell';
    if (content.includes('@echo') || content.includes('@ECHO')) return 'bat_content';
    return 'unknown_no_ext';
  }
  return 'unknown';
}

function checkVersion(resolvedPath, fileKind) {
  try {
    let command, args;
    if (process.platform === 'win32' && (fileKind === 'cmd' || fileKind === 'bat_content')) {
      command = 'cmd.exe';
      args = ['/d', '/s', '/c', `"${resolvedPath}" --version 2>&1`];
    } else {
      command = resolvedPath;
      args = ['--version'];
    }
    const result = execSync(`"${command}" ${args.join(' ')}`, { encoding: 'utf8', timeout: 10000, windowsHide: true });
    return { success: true, version: result.trim(), error: null };
  } catch (e) {
    return { success: false, version: null, error: e.message };
  }
}

function resolveOpenCodeExecutable() {
  const diagnostics = [];
  const startTime = new Date().toISOString();

  let found = false;
  let resolvedPath = '';
  let commandKind = 'not_found';
  let launchable = false;
  let versionResult = { success: false, version: null, error: '' };
  let discoverySource = 'none';
  let spawnCommand = '';
  let spawnArgs = '[]';

  diagnostics.push('--- OpenCode CLI Discovery ---');
  diagnostics.push(`Timestamp: ${startTime}`);

  const wherePaths = runWhereExe('opencode');
  if (wherePaths.length > 0) {
    diagnostics.push(`where.exe opencode: FOUND ${wherePaths.length} matches`);
    wherePaths.forEach((p) => diagnostics.push(`  -> ${p}`));
    resolvedPath = wherePaths[0];
    discoverySource = 'where.exe';
    found = true;
  } else {
    diagnostics.push('where.exe opencode: NO MATCHES');
  }

  if (!found) {
    const known = checkKnownPaths();
    if (known.length > 0) {
      diagnostics.push(`Known path scan: FOUND ${known.length} matches`);
      known.forEach((k) => diagnostics.push(`  -> ${k.path} (${k.source})`));
      resolvedPath = known[0].path;
      discoverySource = 'known_path_scan';
      found = true;
    } else {
      diagnostics.push('Known path scan: NO MATCHES');
    }
  }

  if (!found) {
    const npmBin = getNpmGlobalBinDir();
    if (npmBin) {
      diagnostics.push(`npm global prefix: ${npmBin.prefix}`);
      if (fs.existsSync(npmBin.cmdPath)) {
        diagnostics.push(`FOUND: ${npmBin.cmdPath}`);
        resolvedPath = npmBin.cmdPath;
        discoverySource = 'npm_global_bin';
        found = true;
      } else if (fs.existsSync(npmBin.shimPath)) {
        diagnostics.push(`FOUND: ${npmBin.shimPath}`);
        resolvedPath = npmBin.shimPath;
        discoverySource = 'npm_global_bin';
        found = true;
      }
    }
  }

  let fileKind = 'not_found';

  if (found && resolvedPath) {
    if (process.platform === 'win32' && discoverySource === 'where.exe') {
      const cmdMatch = wherePaths.find((p) => p.toLowerCase().endsWith('.cmd'));
      if (cmdMatch && fs.existsSync(cmdMatch)) {
        resolvedPath = cmdMatch;
      }
    }

    fileKind = checkFileKind(resolvedPath);
    commandKind = fileKind;
    diagnostics.push(`File kind: ${fileKind}`);
    diagnostics.push(`Resolved path: ${resolvedPath}`);

    versionResult = checkVersion(resolvedPath, fileKind);
    if (versionResult.success) {
      diagnostics.push(`Version check: ${versionResult.version}`);
      launchable = true;
    } else {
      diagnostics.push(`Version check FAILED: ${versionResult.error}`);
    }

    if (process.platform === 'win32') {
      if (fileKind === 'cmd' || fileKind === 'bat_content') {
        spawnCommand = 'cmd.exe';
        spawnArgs = JSON.stringify(['/d', '/s', '/c', `"${resolvedPath}"`]);
      } else if (fileKind === 'exe') {
        spawnCommand = resolvedPath;
        spawnArgs = '[]';
      } else if (fileKind === 'node_shim' || fileKind === 'unix_shell') {
        spawnCommand = process.execPath;
        spawnArgs = JSON.stringify([resolvedPath]);
      } else {
        spawnCommand = resolvedPath;
        spawnArgs = '[]';
      }
    } else {
      spawnCommand = resolvedPath || 'opencode';
      spawnArgs = '[]';
    }
  } else {
    diagnostics.push('OpenCode CLI NOT FOUND');
    diagnostics.push('Suggested action: Run "where.exe opencode" in PowerShell or reinstall via npm i -g @anthropic-ai/claude-code');
  }

  return {
    found,
    resolvedPath,
    commandKind,
    versionCheckResult: versionResult.success ? versionResult.version : null,
    launchable,
    diagnostics: diagnostics.join('\n'),
    discoverySource,
    fileKind,
    spawnCommand,
    spawnArgs: JSON.parse(spawnArgs || '[]'),
    timestamp: startTime,
    noGlobalPathMutation: true,
    noInstallAttempted: true,
    noCredentialRead: true,
    noFullDiskScan: true,
    noGlobalConfigRead: true,
    scanMethod: 'where_exe + known_paths + npm_global_bin'
  };
}

function resolveProviderExecutable(providerId) {
  if (providerId === 'opencode') return resolveOpenCodeExecutable();
  return {
    found: false,
    resolvedPath: '',
    commandKind: 'not_supported',
    launchable: false,
    diagnostics: `Provider '${providerId}' not yet supported for discovery.`,
    spawnCommand: '',
    spawnArgs: [],
    timestamp: new Date().toISOString()
  };
}

function buildSpawnOptionsForWindows(resolution) {
  if (!resolution.found || !resolution.launchable) return null;

  if (process.platform === 'win32') {
    if (resolution.fileKind === 'cmd') {
      return {
        command: 'cmd.exe',
        args: ['/d', '/s', '/c', `"${resolution.resolvedPath}"`],
        options: { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
      };
    }
    if (resolution.fileKind === 'exe') {
      return {
        command: resolution.resolvedPath,
        args: [],
        options: { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
      };
    }
    return {
      command: resolution.resolvedPath,
      args: [],
      options: { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    };
  }

  return {
    command: resolution.resolvedPath,
    args: [],
    options: { stdio: ['pipe', 'pipe', 'pipe'] }
  };
}

module.exports = {
  resolveProviderExecutable,
  resolveOpenCodeExecutable,
  buildSpawnOptionsForWindows,
  checkFileKind,
  checkVersion,
  runWhereExe,
  checkKnownPaths,
  getNpmGlobalBinDir,
  KNOWN_PATHS
};
