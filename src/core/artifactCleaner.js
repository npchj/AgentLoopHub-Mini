// W081: Artifact Cleaner
// Core cleanup logic - shared between CLI script and UI
// Scans and safely removes old AgentLoopHub test artifacts

const fs = require('fs');
const path = require('path');
const permissionGuard = require('./permissionGuard');

function nowIso() { return new Date().toISOString(); }

// ---- Category definitions ----
const CATEGORIES = {
  old_run: { label: '旧测试 run', priority: 'high' },
  old_report: { label: '旧报告', priority: 'high' },
  old_ui_session: { label: '旧 UI 事件会话', priority: 'medium' },
  old_cdp_probe: { label: '旧 CDP probe', priority: 'medium' },
  old_screenshot: { label: '旧截图', priority: 'medium' },
  old_test_output: { label: '旧测试输出', priority: 'high' },
  old_prompt_cache: { label: '旧 prompt 缓存', priority: 'medium' },
  old_provider_detection_cache: { label: '旧 provider 检测缓存', priority: 'medium' },
  old_log: { label: '旧日志', priority: 'low' }
};

// ---- Protected paths - NEVER delete ----
function getProtectedPaths(projectDir) {
  const base = path.resolve(projectDir || '.');
  return [
    path.join(base, '.git'),
    path.join(base, 'package.json'),
    path.join(base, 'package-lock.json'),
    path.join(base, 'node_modules'),
    path.join(base, 'src'),
    path.join(base, 'electron'),
    path.join(base, 'scripts', 'maintenance'),
    path.join(base, '.env'),
    path.join(base, '.gitignore'),
    path.join(base, 'provider_capabilities.json'),
    path.join(base, 'local_config.json'),
    path.join(base, 'SECURITY_NOTES.md'),
    path.join(base, 'README.md')
  ];
}

function isProtected(filePath, protectedPaths) {
  const normalized = path.resolve(filePath).toLowerCase();
  for (const pp of protectedPaths) {
    const np = path.resolve(pp).toLowerCase();
    if (normalized.startsWith(np + path.sep) || normalized === np) {
      return true;
    }
  }
  return false;
}

function isSystemPath(filePath) {
  const normalized = path.resolve(filePath).toLowerCase();
  const systemRoots = [
    'c:\\windows',
    'c:\\program files',
    'c:\\program files (x86)',
    'c:\\$recycle.bin',
    'c:\\system volume information'
  ];
  for (const r of systemRoots) {
    if (normalized.startsWith(r + path.sep) || normalized === r) {
      return true;
    }
  }
  return false;
}

function isCredentialPath(filePath) {
  const normalized = path.resolve(filePath).toLowerCase();
  const credentialPatterns = ['.env', 'credentials', 'secrets', '.npmrc', '.git-credentials', 'token', '.ssh'];
  const fileName = path.basename(normalized);
  for (const p of credentialPatterns) {
    if (fileName.includes(p) && !normalized.includes('test') && !normalized.includes('mock')) {
      return true;
    }
  }
  return false;
}

// ---- Scan for candidates ----
function scanCandidates(targetDir, projectDir, keepLatestRuns = 3) {
  const candidates = [];
  const blocked = [];

  if (!targetDir || !fs.existsSync(targetDir)) {
    return { candidates, blocked, error: 'targetDir does not exist: ' + targetDir };
  }

  const tDir = path.resolve(targetDir);
  const pDir = path.resolve(projectDir || '.');
  const protectedPaths = getProtectedPaths(pDir);
  const allowlistRoots = [
    path.join(tDir, '.agentloophub'),
    path.join(tDir, 'auto_adapter_test'),
    path.join(pDir, 'reports'),
    path.join(pDir, 'tmp'),
    path.join(pDir, 'cache'),
    path.join(pDir, 'logs')
  ];

  // ---- A. Scan targetDir\.agentloophub\runs ----
  const runsDir = path.join(tDir, '.agentloophub', 'runs');
  if (fs.existsSync(runsDir)) {
    const runDirs = fs.readdirSync(runsDir)
      .filter(d => fs.statSync(path.join(runsDir, d)).isDirectory())
      .sort();

    // Keep latest N runs
    const keep = runDirs.slice(-keepLatestRuns);
    const deleteDirs = runDirs.slice(0, -keepLatestRuns);

    for (const d of deleteDirs) {
      const fullPath = path.join(runsDir, d);
      candidates.push({
        path: fullPath,
        category: 'old_run',
        reason: '旧测试 run，超出保留最新 ' + keepLatestRuns + ' 个',
        safetyClassification: 'agentloophub_test_artifact',
        allowed: true,
        action: 'delete'
      });
    }
  }

  // ---- B. Scan targetDir\.agentloophub\reports ----
  const reportsDir = path.join(tDir, '.agentloophub', 'reports');
  if (fs.existsSync(reportsDir)) {
    try {
      const items = fs.readdirSync(reportsDir);
      for (const item of items) {
        const fullPath = path.join(reportsDir, item);
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          candidates.push({
            path: fullPath,
            category: 'old_report',
            reason: '旧 report 目录',
            safetyClassification: 'agentloophub_test_artifact',
            allowed: true,
            action: 'delete'
          });
        } else {
          const cat = item.includes('cdp') || item.includes('probe') ? 'old_cdp_probe' :
                       item.includes('screenshot') || item.includes('png') ? 'old_screenshot' :
                       item.includes('provider') ? 'old_provider_detection_cache' :
                       'old_report';
          candidates.push({
            path: fullPath,
            category: cat,
            reason: '旧 report 文件: ' + item,
            safetyClassification: 'agentloophub_test_artifact',
            allowed: true,
            action: 'delete'
          });
        }
      }
    } catch (_) {}
  }

  // ---- C. Scan targetDir\.agentloophub\ui_sessions ----
  const uiSessionsDir = path.join(tDir, '.agentloophub', 'ui_sessions');
  if (fs.existsSync(uiSessionsDir)) {
    try {
      const items = fs.readdirSync(uiSessionsDir);
      for (const item of items) {
        const fullPath = path.join(uiSessionsDir, item);
        candidates.push({
          path: fullPath,
          category: 'old_ui_session',
          reason: '旧 UI 事件会话',
          safetyClassification: 'agentloophub_test_artifact',
          allowed: true,
          action: 'delete'
        });
      }
    } catch (_) {}
  }

  // ---- D. Scan targetDir\auto_adapter_test ----
  const autoAdapterDir = path.join(tDir, 'auto_adapter_test');
  if (fs.existsSync(autoAdapterDir)) {
    try {
      const items = fs.readdirSync(autoAdapterDir);
      for (const item of items) {
        const fullPath = path.join(autoAdapterDir, item);
        if (item.includes('output') || item.includes('w080') || item.includes('cdp') || item.includes('e2e') || item.includes('test')) {
          candidates.push({
            path: fullPath,
            category: 'old_test_output',
            reason: '旧测试输出文件: ' + item,
            safetyClassification: 'agentloophub_test_artifact',
            allowed: true,
            action: 'delete'
          });
        } else {
          blocked.push({
            path: fullPath,
            category: 'unknown',
            reason: '非 AgentLoopHub 明确测试产物，保守跳过',
            safetyClassification: 'unknown',
            allowed: false,
            action: 'skip'
          });
        }
      }
    } catch (_) {}
  }

  // ---- E. Scan projectDir reports/tmp/cache/logs ----
  const projectDirs = [
    { dir: path.join(pDir, 'reports'), category: 'old_report' },
    { dir: path.join(pDir, 'tmp'), category: 'old_test_output' },
    { dir: path.join(pDir, 'cache'), category: 'old_prompt_cache' },
    { dir: path.join(pDir, 'logs'), category: 'old_log' }
  ];

  for (const { dir, category } of projectDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const items = fs.readdirSync(dir);
      for (const item of items) {
        const fullPath = path.join(dir, item);
        if (isProtected(fullPath, protectedPaths)) {
          blocked.push({
            path: fullPath,
            category,
            reason: '在受保护路径中',
            safetyClassification: 'protected',
            allowed: false,
            action: 'skip'
          });
          continue;
        }
        if (isSystemPath(fullPath)) {
          blocked.push({
            path: fullPath,
            category,
            reason: '系统路径，禁止删除',
            safetyClassification: 'system',
            allowed: false,
            action: 'skip'
          });
          continue;
        }
        if (isCredentialPath(fullPath)) {
          blocked.push({
            path: fullPath,
            category,
            reason: '可疑凭证路径，禁止删除',
            safetyClassification: 'credential',
            allowed: false,
            action: 'skip'
          });
          continue;
        }

        // Only mark as cleanup candidate if it's clearly ALH artifact
        const isClearALH = item.includes('agentloophub') || item.includes('w05') ||
                           item.includes('w06') || item.includes('w07') || item.includes('w08') ||
                           item.includes('cdp_') || item.includes('probe_') || item.includes('screenshot_') ||
                           item.includes('e2e_') || item.includes('provider_detection') ||
                           item.includes('prompt_cache') || item.includes('run_') || item.includes('report_') ||
                           item.includes('ui_events') || item.includes('supervisor_monitor') ||
                           item.includes('output_w0') || item.includes('mock_') || item.includes('smoke_');

        if (isClearALH) {
          candidates.push({
            path: fullPath,
            category,
            reason: 'AgentLoopHub 测试产物: ' + item,
            safetyClassification: 'agentloophub_test_artifact',
            allowed: true,
            action: 'delete'
          });
        } else {
          blocked.push({
            path: fullPath,
            category,
            reason: '不确定是否 AgentLoopHub 测试产物，保守跳过: ' + item,
            safetyClassification: 'unknown',
            allowed: false,
            action: 'skip'
          });
        }
      }
    } catch (_) {}
  }

  return { candidates, blocked, keepLatestRuns };
}

// ---- Generate manifest ----
function generateManifest(options = {}) {
  const targetDir = options.targetDir || '';
  const projectDir = options.projectDir || '';
  const keepLatestRuns = options.keepLatestRuns || 3;
  const archiveBeforeDelete = options.archiveBeforeDelete || false;
  const mode = options.mode || 'dry-run';

  const { candidates, blocked } = scanCandidates(targetDir, projectDir, keepLatestRuns);

  const allowedCount = candidates.filter(c => c.allowed).length;
  const blockedCount = blocked.length + candidates.filter(c => !c.allowed).length;
  let estimatedBytes = 0;
  for (const c of candidates) {
    if (c.allowed) {
      try { estimatedBytes += fs.statSync(c.path).size; } catch (_) {}
    }
  }

  const manifest = {
    type: 'agentloophub_cleanup_manifest',
    stage: 'W081',
    mode,
    createdAt: nowIso(),
    targetDir,
    projectDir,
    keepLatestRuns,
    archiveBeforeDelete,
    allowlistRoots: [
      path.join(targetDir, '.agentloophub'),
      path.join(targetDir, 'auto_adapter_test'),
      path.join(projectDir, 'reports'),
      path.join(projectDir, 'tmp'),
      path.join(projectDir, 'cache'),
      path.join(projectDir, 'logs')
    ],
    protectedPaths: getProtectedPaths(projectDir),
    candidates: [...candidates, ...blocked],
    summary: {
      candidateCount: candidates.length + blocked.length,
      allowedCount,
      blockedCount,
      estimatedBytes
    }
  };

  return manifest;
}

// ---- Execute cleanup ----
function executeCleanup(manifest, archiveBeforeDelete = false) {
  const result = {
    type: 'agentloophub_cleanup_result',
    stage: 'W081',
    mode: 'apply',
    createdAt: nowIso(),
    targetDir: manifest.targetDir,
    manifestPath: '',
    archivePath: '',
    deleted: [],
    archived: [],
    skipped: [],
    blocked: [],
    errors: [],
    summary: {
      deletedCount: 0,
      archivedCount: 0,
      skippedCount: 0,
      blockedCount: 0,
      errorCount: 0,
      bytesDeleted: 0
    },
    safety: {
      sourceFilesTouched: false,
      gitTouched: false,
      nodeModulesTouched: false,
      packageFilesTouched: false,
      credentialsTouched: false,
      globalCliConfigTouched: false,
      systemFilesTouched: false,
      registryTouched: false
    }
  };

  const protectedPaths = getProtectedPaths(manifest.projectDir);

  for (const candidate of manifest.candidates) {
    if (!candidate.allowed) {
      result.blocked.push(candidate);
      result.summary.blockedCount++;
      continue;
    }

    // Final safety check
    if (isProtected(candidate.path, protectedPaths)) {
      result.blocked.push(candidate);
      result.summary.blockedCount++;
      result.safety.sourceFilesTouched = true;
      continue;
    }
    if (isSystemPath(candidate.path)) {
      result.blocked.push(candidate);
      result.summary.blockedCount++;
      result.safety.systemFilesTouched = true;
      continue;
    }
    if (isCredentialPath(candidate.path)) {
      result.blocked.push(candidate);
      result.summary.blockedCount++;
      result.safety.credentialsTouched = true;
      continue;
    }

    try {
      if (!fs.existsSync(candidate.path)) {
        result.skipped.push(Object.assign({}, candidate, { reason: 'File no longer exists' }));
        result.summary.skippedCount++;
        continue;
      }

      const stat = fs.statSync(candidate.path);
      const bytes = stat.size;

      if (archiveBeforeDelete) {
        // Archive: copy to archive dir
        const archiveDir = path.join(manifest.projectDir || manifest.targetDir, '.agentloophub', 'cleanup_archive', nowIso().replace(/[:.]/g, '-'));
        if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir, { recursive: true });
        result.archivePath = archiveDir;
        const archiveName = path.basename(candidate.path);
        const archiveDest = path.join(archiveDir, archiveName);
        if (stat.isDirectory()) {
          copyDirRecursive(candidate.path, archiveDest);
        } else {
          const destDir = path.dirname(archiveDest);
          if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
          fs.copyFileSync(candidate.path, archiveDest);
        }
        result.archived.push(Object.assign({}, candidate, { archiveDest }));
        result.summary.archivedCount++;
        result.summary.bytesDeleted += bytes;
      }

      // Delete
      if (stat.isDirectory()) {
        fs.rmSync(candidate.path, { recursive: true, force: true });
      } else {
        fs.unlinkSync(candidate.path);
      }

      result.deleted.push(candidate);
      result.summary.deletedCount++;
      if (!archiveBeforeDelete) {
        result.summary.bytesDeleted += bytes;
      }
    } catch (e) {
      result.errors.push(Object.assign({}, candidate, { error: e.message }));
      result.summary.errorCount++;
    }
  }

  return result;
}

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

module.exports = {
  CATEGORIES,
  scanCandidates,
  generateManifest,
  executeCleanup,
  getProtectedPaths,
  isProtected,
  isSystemPath,
  isCredentialPath,
  nowIso
};
