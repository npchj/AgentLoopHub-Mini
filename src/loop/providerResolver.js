const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex'); }
function pathHash(absPath) { return sha256(absPath).slice(0, 16); }

const SUPPORTED_PROVIDERS = ['opencode', 'codex', 'claude', 'gemini', 'goose'];
const ALWAYS_BLOCKED_PROVIDERS = ['custom'];

function redactPath(absPath) {
  if (!absPath) return '[none]';
  const p = String(absPath).toLowerCase();
  if (p.includes('appdata\\roaming\\npm')) return '%APPDATA%\\npm\\' + path.basename(absPath);
  if (p.includes('appdata\\local\\microsoft\\winget\\links')) return '%LOCALAPPDATA%\\Microsoft\\WinGet\\Links\\' + path.basename(absPath);
  if (p.includes('program files')) return '%PROGRAMFILES%\\...\\' + path.basename(absPath);
  if (p.includes('node_modules')) return '%NODE_MODULES%\\...\\' + path.basename(absPath);
  const dirs = p.split(path.sep);
  if (dirs.length > 2) return dirs[0] + '\\...\\' + dirs[dirs.length - 1];
  return '[REDACTED]\\' + path.basename(absPath);
}

function getWindowsCandidateFolders() {
  const folders = [];
  if (process.env.APPDATA) folders.push(path.join(process.env.APPDATA, 'npm'));
  if (process.env.LOCALAPPDATA) folders.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'));
  return folders;
}

function getPathCandidates() {
  const pathEnv = process.env.PATH || '';
  return pathEnv.split(path.delimiter).filter(Boolean);
}

function resolveWindowsShim(providerName, baseDir) {
  const candidates = [];

  // Check .exe
  const exePath = path.join(baseDir, providerName + '.exe');
  if (fs.existsSync(exePath)) {
    candidates.push({ path: exePath, kind: 'exe', priority: 1 });
  }

  // Check .cmd (npm shim)
  const cmdPath = path.join(baseDir, providerName + '.cmd');
  if (fs.existsSync(cmdPath)) {
    candidates.push({ path: cmdPath, kind: 'cmd-shim', priority: 2 });
  }

  // Check extensionless npm shim
  const shimPath = path.join(baseDir, providerName);
  if (fs.existsSync(shimPath)) {
    // Verify paired .cmd exists
    if (fs.existsSync(shimPath + '.cmd')) {
      candidates.push({ path: cmdPath, kind: 'cmd-shim', priority: 2 });
    } else {
      try {
        const stat = fs.statSync(shimPath);
        if (stat.isFile()) {
          candidates.push({ path: shimPath, kind: 'shell-shim', priority: 3 });
        }
      } catch (_) {}
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates;
}

function resolveProvider(providerName) {
  if (providerName === 'mock' || providerName === 'mock-builder' || providerName === 'mock-auditor') {
    return {
      provider: providerName,
      status: 'MOCK',
      commandBase: 'mock',
      platform: process.platform,
      candidatesCheckedCount: 0,
      selectedLaunchKind: 'mock',
      selectedStrategy: 'mock',
      selectedPathRedacted: '[mock-internal]',
      selectedPathHash: 'mock',
      safeToLaunchAfterApproval: true,
      requiresFreshApproval: false,
      configRead: false,
      credentialRead: false,
      commandExecuted: false,
      whereExeUsed: false,
      providerVersionCommandUsed: false,
      binaryDetectionUsed: false,
      pathModified: false,
      resolvedAt: nowIso()
    };
  }

  if (ALWAYS_BLOCKED_PROVIDERS.includes(providerName)) {
    return {
      provider: providerName,
      status: 'BLOCKED',
      commandBase: providerName,
      platform: process.platform,
      candidatesCheckedCount: 0,
      selectedLaunchKind: 'none',
      selectedStrategy: 'blocked',
      selectedPathRedacted: '[blocked-custom]',
      selectedPathHash: 'blocked',
      safeToLaunchAfterApproval: false,
      requiresFreshApproval: true,
      configRead: false,
      credentialRead: false,
      commandExecuted: false,
      whereExeUsed: false,
      providerVersionCommandUsed: false,
      binaryDetectionUsed: false,
      pathModified: false,
      resolvedAt: nowIso()
    };
  }

  if (!SUPPORTED_PROVIDERS.includes(providerName)) {
    return {
      provider: providerName,
      status: 'UNSUPPORTED',
      commandBase: providerName,
      platform: process.platform,
      candidatesCheckedCount: 0,
      selectedLaunchKind: 'none',
      selectedStrategy: 'unsupported',
      selectedPathRedacted: '[unsupported]',
      selectedPathHash: 'unsupported',
      safeToLaunchAfterApproval: false,
      requiresFreshApproval: true,
      configRead: false,
      credentialRead: false,
      commandExecuted: false,
      whereExeUsed: false,
      providerVersionCommandUsed: false,
      binaryDetectionUsed: false,
      pathModified: false,
      resolvedAt: nowIso()
    };
  }

  const allCandidates = [];
  let candidatesCheckedCount = 0;

  // Check PATH entries
  const pathDirs = getPathCandidates();
  for (const dir of pathDirs) {
    const shims = resolveWindowsShim(providerName, dir);
    candidatesCheckedCount += (shims.length > 0 ? 1 : 0);
    allCandidates.push(...shims.map(s => ({ ...s, source: 'PATH', sourceDir: dir })));
  }

  // Check known Windows candidate folders
  const winFolders = getWindowsCandidateFolders();
  for (const folder of winFolders) {
    if (fs.existsSync(folder)) {
      const shims = resolveWindowsShim(providerName, folder);
      candidatesCheckedCount += (shims.length > 0 ? 1 : 0);
      allCandidates.push(...shims.map(s => ({ ...s, source: 'WIN_FOLDER', sourceDir: folder })));
    }
  }

  allCandidates.sort((a, b) => a.priority - b.priority);

  if (allCandidates.length === 0) {
    return {
      provider: providerName,
      status: 'NOT_FOUND',
      commandBase: providerName,
      platform: process.platform,
      candidatesCheckedCount,
      allCandidatesSearched: getPathCandidates().length + getWindowsCandidateFolders().length,
      selectedLaunchKind: 'none',
      selectedStrategy: 'user_action_required',
      selectedPathRedacted: '[not-found]',
      selectedPathHash: 'not-found',
      safeToLaunchAfterApproval: false,
      requiresFreshApproval: true,
      configRead: false,
      credentialRead: false,
      commandExecuted: false,
      whereExeUsed: false,
      providerVersionCommandUsed: false,
      binaryDetectionUsed: false,
      pathModified: false,
      resolvedAt: nowIso()
    };
  }

  const best = allCandidates[0];
  let strategy;
  if (best.kind === 'exe') strategy = 'direct_exe';
  else if (best.kind === 'cmd-shim') strategy = 'windows_cmd_shim_shell';
  else strategy = 'shell';

  return {
    provider: providerName,
    status: 'FOUND',
    commandBase: providerName,
    platform: process.platform,
    candidatesCheckedCount,
    allCandidatesChecked: allCandidates.map(c => ({ kind: c.kind, source: c.source, priority: c.priority })),
    selectedLaunchKind: best.kind,
    selectedStrategy: strategy,
    selectedPathRedacted: redactPath(best.path),
    selectedPathHash: pathHash(best.path),
    selectedPathFull: best.path,
    safeToLaunchAfterApproval: true,
    requiresFreshApproval: true,
    configRead: false,
    credentialRead: false,
    commandExecuted: false,
    whereExeUsed: false,
    providerVersionCommandUsed: false,
    binaryDetectionUsed: false,
    pathModified: false,
    resolvedAt: nowIso()
  };
}

function resolveAllProviders() {
  const results = {};
  for (const p of SUPPORTED_PROVIDERS) {
    results[p] = resolveProvider(p);
  }
  results.mock = resolveProvider('mock');
  results.custom = resolveProvider('custom');
  return results;
}

function getResolutionSummary() {
  const results = resolveAllProviders();
  const summary = {};
  for (const [name, r] of Object.entries(results)) {
    summary[name] = {
      status: r.status,
      strategy: r.selectedStrategy,
      launchKind: r.selectedLaunchKind,
      pathRedacted: r.selectedPathRedacted,
      requiresApproval: r.requiresFreshApproval,
      safeToLaunch: r.safeToLaunchAfterApproval
    };
  }
  return { results, summary, resolvedAt: nowIso() };
}

function writeResolutionCache(workspaceDir) {
  const wp = workspaceDir || path.join(process.cwd(), 'workspace');
  fs.mkdirSync(wp, { recursive: true });

  const { results, summary, resolvedAt } = getResolutionSummary();

  // Safe cache: redacted paths only
  const cacheEntries = [];
  for (const [name, r] of Object.entries(results)) {
    cacheEntries.push({
      provider: name,
      status: r.status,
      selectedLaunchKind: r.selectedLaunchKind,
      selectedStrategy: r.selectedStrategy,
      selectedPathRedacted: r.selectedPathRedacted,
      selectedPathHash: r.selectedPathHash,
      // Store full path for future launch (local app cache only, never in ledger/audit)
      selectedPathFull: r.selectedPathFull,
      lastCheckedAt: r.resolvedAt,
      staleCache: false,
      commandExecuted: false,
      configRead: false,
      credentialRead: false
    });
  }

  const cachePath = path.join(wp, 'provider_resolution_cache.json');
  const cacheMd = path.join(wp, 'provider_resolution_cache.md');

  // Cache JSON: includes full path for app use, mark as private
  fs.writeFileSync(cachePath, JSON.stringify({
    _private: true,
    _note: 'Full paths are for local app use only. Never include in ledger, audit, or reports.',
    resolvedAt,
    entries: cacheEntries
  }, null, 2), 'utf8');

  // Cache MD: public-safe, redacted paths only
  const rows = [
    '# Provider Resolution Cache',
    '',
    'Resolved: ' + resolvedAt,
    '',
    '| Provider | Status | Strategy | Launch Kind | Path (Redacted) | Approval Required |',
    '| --- | --- | --- | --- | --- | --- |'
  ];
  for (const e of cacheEntries) {
    rows.push('| ' + e.provider + ' | ' + e.status + ' | ' + e.selectedStrategy + ' | ' + e.selectedLaunchKind + ' | ' + e.selectedPathRedacted + ' | ' + (e.status !== 'MOCK') + ' |');
  }
  fs.writeFileSync(cacheMd, rows.join('\n'), 'utf8');

  return { cachePath, cacheMd, summary };
}

module.exports = {
  SUPPORTED_PROVIDERS,
  ALWAYS_BLOCKED_PROVIDERS,
  resolveProvider,
  resolveAllProviders,
  getResolutionSummary,
  writeResolutionCache,
  redactPath,
  pathHash
};
