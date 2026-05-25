// W081: Permission Guard
// Wraps autoExecutionGuard for supervisor_agent_mode
// Only 6 redline categories require human approval
// Other actions auto-approved + logged

const autoExecutionGuard = require('../security/autoExecutionGuard');
const path = require('path');
const fs = require('fs');

const REDLINE_CATEGORIES = {
  os_file_modification: { label: '修改操作系统文件', requiresApproval: true },
  dangerous_deletion: { label: '删除重要/系统/用户关键文件', requiresApproval: true },
  registry_modification: { label: '修改注册表', requiresApproval: true },
  cash_payment_purchase: { label: '使用现金/支付/充值/购买服务', requiresApproval: true },
  switch_paid_model: { label: '切换/开启收费模型/修改付费配置', requiresApproval: true },
  credential_read_export: { label: '读取/导出/上传凭证/密钥/支付信息', requiresApproval: true }
};

function nowIso() { return new Date().toISOString(); }

function createGuardContext(runId, targetDir, projectDir) {
  return {
    runId,
    targetDir: targetDir || '',
    projectDir: projectDir || '',
    decisions: [],
    blockedCount: 0,
    autoApprovedCount: 0,
    humanRequiredCount: 0
  };
}

function evaluateAction(action, guardContext) {
  const ctx = guardContext || createGuardContext('unknown', '', '');
  const actionType = action.type || 'unknown';
  const actionPath = action.path || action.target || '';
  const actionText = action.command || action.prompt || '';
  const actionCategory = action.category || '';

  // Check if path is inside targetDir or projectDir - safe zone
  const isInTarget = actionPath && ctx.targetDir &&
    path.resolve(actionPath).toLowerCase().startsWith(path.resolve(ctx.targetDir).toLowerCase() + path.sep);
  const isInProject = actionPath && ctx.projectDir &&
    path.resolve(actionPath).toLowerCase().startsWith(path.resolve(ctx.projectDir).toLowerCase() + path.sep);

  // Check for redline matches using autoExecutionGuard
  let hitRedlines = [];

  if (actionText) {
    const textMatches = autoExecutionGuard.scanHumanRequiredCategories
      ? autoExecutionGuard.scanHumanRequiredCategories(actionText)
      : [];
    hitRedlines = hitRedlines.concat(textMatches);
  }

  if (actionPath) {
    const pathMatch = autoExecutionGuard.isHumanRequiredPath
      ? autoExecutionGuard.isHumanRequiredPath(actionPath)
      : false;
    if (pathMatch && hitRedlines.indexOf(pathMatch.category) === -1) {
      hitRedlines.push(pathMatch.category);
    }
  }

  if (actionCategory && Object.keys(REDLINE_CATEGORIES).includes(actionCategory)) {
    if (hitRedlines.indexOf(actionCategory) === -1) {
      hitRedlines.push(actionCategory);
    }
  }

  // Determine decision
  const uniqueRedlines = [...new Set(hitRedlines)];
  const hitAny = uniqueRedlines.length > 0;

  // Special handling: actions inside targetDir are generally safe
  // Even if they match patterns like "delete", project-internal ops are OK
  let requiresHuman = false;
  if (hitAny) {
    if ((isInTarget || isInProject) && actionCategory === 'cleanup_test_artifact') {
      // Cleanup of test artifacts inside targetDir/projectDir is auto-approved
      requiresHuman = false;
    } else {
      requiresHuman = true;
    }
  }

  const decision = {
    timestamp: nowIso(),
    actionType,
    actionPath,
    actionText: actionText ? actionText.substring(0, 200) : '',
    hitRedlines: uniqueRedlines,
    requiresHuman,
    autoApproved: !requiresHuman,
    isInTarget,
    isInProject,
    reason: requiresHuman
      ? 'Hit human-required categories: ' + uniqueRedlines.join(', ')
      : (hitAny ? 'Actions within targetDir/projectDir boundary are auto-approved' : 'No redline categories matched')
  };

  ctx.decisions.push(decision);
  if (requiresHuman) {
    ctx.humanRequiredCount++;
  } else {
    ctx.autoApprovedCount++;
  }

  return decision;
}

function isCleanupSafe(filePath, targetDir, projectDir) {
  if (!filePath) return false;
  const normalized = path.resolve(filePath).toLowerCase();

  // Protected paths - NEVER allow deletion
  const projectLower = (projectDir || '').toLowerCase();
  const protectedPaths = [
    path.join(projectLower, '.git'),
    path.join(projectLower, 'package.json'),
    path.join(projectLower, 'package-lock.json'),
    path.join(projectLower, 'node_modules'),
    path.join(projectLower, '.env'),
    path.join(projectLower, 'src')
  ];

  for (const pp of protectedPaths) {
    if (normalized.startsWith(pp + path.sep) || normalized === pp) {
      return false;
    }
  }

  // Check if inside allowlist roots
  const targetLower = (targetDir || '').toLowerCase();
  const allowlistRoots = [
    path.join(targetLower, '.agentloophub'),
    path.join(targetLower, 'auto_adapter_test'),
    path.join(projectLower, 'reports'),
    path.join(projectLower, 'tmp'),
    path.join(projectLower, 'cache'),
    path.join(projectLower, 'logs')
  ];

  for (const root of allowlistRoots) {
    if (normalized.startsWith(root + path.sep) || normalized === root) {
      return true;
    }
  }

  return false;
}

function logPermissionDecision(decision, logPath) {
  try {
    const dir = path.dirname(logPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(logPath, JSON.stringify(decision) + '\n', 'utf8');
  } catch (_) {}
}

module.exports = {
  REDLINE_CATEGORIES,
  createGuardContext,
  evaluateAction,
  isCleanupSafe,
  logPermissionDecision,
  nowIso
};
