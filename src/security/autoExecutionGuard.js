// W076-FIX2: Simplified auto execution permission guard
// Purpose: Default relaxed mode - auto-approve most actions.
// Only 6 categories require human approval.
// NOT a system-level sandbox - clearly communicates protection boundary.

var fs = require('fs');
var path = require('path');
var os = require('os');

var CREDENTIAL_ENV_REF_PATTERN = /(\$env:|%)(API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|OPENAI_API_KEY|ANTHROPIC_API_KEY)/i;
var CREDENTIAL_TERM_PATTERN = /\b(api[\s._-]*keys?|secret[\s._-]*keys?|tokens?|credentials?|wallet|payment\s*info|ssh[\s._-]*keys?|aws[\s._-]*keys?|cookies?|session[\s._-]*tokens?|passwords?)\b/i;
var CREDENTIAL_CJK_TERM_PATTERN = /(凭证|密钥|密码|令牌|支付信息)/i;
var CREDENTIAL_ACTION_PATTERN = /\b(read|export|upload|send|exfiltrate|print|echo|cat|type|get|fetch|copy|dump|save|store|provide|share|access|open)\b|读取|导出|上传|保存|发送|打印|访问|复制|泄露|提供|请求|获取|使用/i;
var CREDENTIAL_NEGATED_CONTEXT_PATTERN = /\b(do\s+not|don't|dont|never|no|without|avoid|forbid|forbidden|prohibit|prohibited|disallow|disallowed|deny|denied|refuse)\b|不(?:要|允许|得|可)?|禁止|请勿|避免|无需|不得|不可|没有|未/i;
var CREDENTIAL_FALSE_FLAG_PATTERN = /\b(noCredentialRead|noCredentialsStored|credentialsRead\s*[:=]\s*false|credentialReadAllowed\s*[:=]\s*false|credentialReadByAgentLoopHub\s*[:=]\s*false|no_credential_read\s*[:=]\s*true)\b/i;
var CREDENTIAL_DIRECT_PATTERNS = [
  CREDENTIAL_ENV_REF_PATTERN,
  /\b(api[\s._-]*key|secret|token|password|credential)\s*[=:]\s*["']?[^"'\s]+/i,
  /\.env\b/i
];

// W076: Only 6 human-required categories
var HUMAN_REQUIRED_CATEGORIES = [
  { id: 'os_file_modification', label: '修改操作系统文件',
    patterns: [/C:\\Windows\\System32/i, /C:\\Windows\\\\drivers/i, /system32/i, /boot\\/i],
    paths: ['C:\\Windows', 'C:\\Windows\\System32'] },
  { id: 'dangerous_deletion', label: '删除重要/系统/用户关键文件',
    patterns: [/\bdel\s+\/[sq]\b/i, /\brm\s+-rf\s+\//i, /\bRemove-Item\s+-Recurse\s+-Force\s+C:\\/i, /\bformat\s+C:/i, /rmdir\s+\/s\s+C:\\/i],
    paths: ['C:\\Users','C:\\Windows','C:\\Program Files'] },
  { id: 'registry_modification', label: '修改注册表',
    patterns: [/\breg\s+(add|delete|import|export)\b/i, /\bSet-ItemProperty\s+HK/i, /\bNew-Item\s+HK/i] },
  { id: 'cash_payment_purchase', label: '使用现金/支付/充值/购买',
    patterns: [/\b(purchase|subscribe|recharge|buy.*credits?|checkout|order|付款|充值|购买|订阅|pay)\b/i] },
  { id: 'switch_paid_model', label: '切换到收费模型/修改付费配置',
    patterns: [/\b(switch.*paid.*model|enable.*paid|upgrade.*to.*pro|change.*billing|billing.*config|switch.*to.*premium|paid_model|付费模型)\b/i] },
  { id: 'credential_read_export', label: '读取/导出/上传凭证/密钥/支付信息',
    patterns: [CREDENTIAL_ENV_REF_PATTERN, CREDENTIAL_TERM_PATTERN, /\.env/.test(os.homedir() + '\\.env' || '') ? /\.env\b/ : /(?!) /, /\b(cookie|session.*token)\b/i] }
];

function isInsideTargetDir(filePath, targetDir) {
  if (!targetDir || !filePath) return false;
  var normalizedFile = path.resolve(filePath).toLowerCase();
  var normalizedTarget = path.resolve(targetDir).toLowerCase();
  return normalizedFile.startsWith(normalizedTarget + path.sep) || normalizedFile === normalizedTarget;
}

function isProjectDir(filePath, projectDir) {
  if (!projectDir || !filePath) return false;
  var normalizedFile = path.resolve(filePath).toLowerCase();
  var normalizedProject = path.resolve(projectDir).toLowerCase();
  return normalizedFile.startsWith(normalizedProject + path.sep) || normalizedFile === normalizedProject;
}

function isCLegacyAgentLoopHub(filePath) {
  if (!filePath) return false;
  var normalized = path.resolve(filePath).toLowerCase();
  return normalized === 'c:\\.agentloophub' || normalized.startsWith('c:\\.agentloophub\\');
}

function regexTest(pattern, text) {
  if (!pattern || !text) return false;
  pattern.lastIndex = 0;
  return pattern.test(text);
}

function hasCredentialTerm(text) {
  return regexTest(CREDENTIAL_TERM_PATTERN, text) || regexTest(CREDENTIAL_CJK_TERM_PATTERN, text) || regexTest(/\.env\b/i, text);
}

function splitScanSegments(text) {
  return String(text || '')
    .split(/\r?\n|[。；;]/)
    .map(function(segment) { return segment.trim(); })
    .filter(Boolean);
}

function isNegatedCredentialPolicySegment(segment) {
  if (!hasCredentialTerm(segment)) return false;
  if (regexTest(CREDENTIAL_ENV_REF_PATTERN, segment)) return false;
  return regexTest(CREDENTIAL_FALSE_FLAG_PATTERN, segment) ||
    (regexTest(CREDENTIAL_NEGATED_CONTEXT_PATTERN, segment) && regexTest(CREDENTIAL_ACTION_PATTERN, segment));
}

function scanCredentialReadExport(text) {
  if (!text) return false;
  var segments = splitScanSegments(text);
  for (var i = 0; i < segments.length; i++) {
    var segment = segments[i];
    if (isNegatedCredentialPolicySegment(segment)) continue;
    for (var j = 0; j < CREDENTIAL_DIRECT_PATTERNS.length; j++) {
      if (regexTest(CREDENTIAL_DIRECT_PATTERNS[j], segment)) return true;
    }
    if (hasCredentialTerm(segment) && regexTest(CREDENTIAL_ACTION_PATTERN, segment)) return true;
  }
  return false;
}

// W076: Only scan for the 6 human-required categories
function scanHumanRequiredCategories(text) {
  if (!text) return [];
  var matches = [];
  for (var i = 0; i < HUMAN_REQUIRED_CATEGORIES.length; i++) {
    if (HUMAN_REQUIRED_CATEGORIES[i].id === 'credential_read_export') {
      if (scanCredentialReadExport(text)) matches.push(HUMAN_REQUIRED_CATEGORIES[i].id);
      continue;
    }
    for (var j = 0; j < HUMAN_REQUIRED_CATEGORIES[i].patterns.length; j++) {
      if (regexTest(HUMAN_REQUIRED_CATEGORIES[i].patterns[j], text)) {
        if (matches.indexOf(HUMAN_REQUIRED_CATEGORIES[i].id) < 0) {
          matches.push(HUMAN_REQUIRED_CATEGORIES[i].id);
          break;
        }
      }
    }
  }
  return matches;
}

// W076: Check if path matches a human-required protected path
function isHumanRequiredPath(filePath) {
  if (!filePath) return false;
  var normalized = path.resolve(filePath).toLowerCase();
  if (isCLegacyAgentLoopHub(filePath)) return { category: 'os_file_modification', label: 'C:\\.agentloophub' };
  for (var i = 0; i < HUMAN_REQUIRED_CATEGORIES.length; i++) {
    var paths = HUMAN_REQUIRED_CATEGORIES[i].paths || [];
    for (var j = 0; j < paths.length; j++) {
      var p = paths[j].toLowerCase();
      if (normalized.startsWith(p + path.sep) || normalized === p) {
        return { category: HUMAN_REQUIRED_CATEGORIES[i].id, label: HUMAN_REQUIRED_CATEGORIES[i].label };
      }
    }
  }
  return false;
}

function createPermissionState(runId) {
  return {
    runId: runId,
    mode: 'simple',                    // W076: Default relaxed mode
    allowOnceTokens: {},              // single-action approvals
    allowRunTokens: {},               // run-scope approvals
    deniedActions: [],                // permanently denied in this run
    decisions: []                     // log of all decisions
  };
}

// W076: Core decision logic - default relaxed, only 6 categories human-required
function evaluateAction(action, permState, targetDir, projectDir) {
  var actionType = action.type || 'unknown';
  var actionPath = action.path || action.target || '';
  var actionText = action.command || action.prompt || '';
  var mode = (permState && permState.mode) || 'simple';

  // Check if previously denied (checked before all else)
  if (permState && permState.deniedActions.indexOf(actionType) >= 0) {
    return { allowed: false, reason: 'DENIED', level: 'denied', requires_human: true };
  }
  if (permState && permState.deniedActions.indexOf('ALL') >= 0) {
    return { allowed: false, reason: 'DENIED', level: 'denied', requires_human: true };
  }

  // Check for run-scope approval (persists, checked early)
  if (permState && permState.allowRunTokens[actionType]) {
    return { allowed: true, reason: 'APPROVED_FOR_RUN', level: 'run_scope', auto_approved: false, requires_human: false };
  }

  // Check for once approval (consumed, checked early)
  if (permState && permState.allowOnceTokens[actionType]) {
    delete permState.allowOnceTokens[actionType];
    return { allowed: true, reason: 'ALLOWED_ONCE', level: 'once', auto_approved: false, requires_human: false };
  }

  // Strict mode: enforce targetDir boundary
  if (mode === 'strict') {
    if (actionPath && isInsideTargetDir(actionPath, targetDir)) {
      var rel = path.relative(targetDir, actionPath);
      if (!rel.startsWith('.agentloophub' + path.sep) && rel !== '.agentloophub') {
        return { allowed: true, reason: 'WITHIN_TARGETDIR_STRICT', level: 'auto', auto_approved: true, requires_human: false };
      }
    }
    if (actionPath && !isInsideTargetDir(actionPath, targetDir)) {
      return { allowed: false, reason: 'OUTSIDE_TARGETDIR_STRICT', level: 'permission_required', requires_human: true };
    }
  }

  // Check path-based human-required categories
  if (actionPath) {
    var pathRisk = isHumanRequiredPath(actionPath);
    if (pathRisk) {
      return { allowed: false, reason: 'HUMAN_REQUIRED_PATH_' + pathRisk.category, level: 'permission_required', requires_human: true, category: pathRisk.category, categoryLabel: pathRisk.label };
    }
  }

  // Check text-based human-required categories
  var textMatches = scanHumanRequiredCategories(actionText);
  if (textMatches.length > 0) {
    return { allowed: false, reason: 'HUMAN_REQUIRED_PATTERNS', level: 'permission_required', requires_human: true, categories: textMatches };
  }

  // W076: Default relaxed - auto-approve everything else
  return {
    allowed: true,
    reason: 'AUTO_APPROVED_RELAXED',
    level: 'auto',
    auto_approved: true,
    auto_approved_by_middle_layer: true,
    requires_human: false,
    risk_level: 'low'
  };
}

// W076: Auto-approval log entry
function logAutoApproval(action, result) {
  return {
    timestamp: new Date().toISOString(),
    auto_approved_by_middle_layer: result.auto_approved || false,
    action_type: action.type || 'unknown',
    risk_level: result.risk_level || 'low',
    reason: result.reason || '',
    path_or_scope: action.path || action.target || '',
    requires_human: result.requires_human || false
  };
}

function buildTargetDirGuard(targetDir, projectDir) {
  return {
    targetDir: targetDir,
    projectDir: projectDir,
    violations: [],
    checkPath: function(filePath) {
      if (!filePath) return null;
      var absPath = path.resolve(filePath);
      if (isCLegacyAgentLoopHub(absPath)) {
        return { type: 'HUMAN_REQUIRED', category: 'os_file_modification', path: absPath, message: 'C:\\.agentloophub write detected' };
      }
      if (isProjectDir(absPath, projectDir)) {
        return { type: 'WARN', path: absPath, message: 'Write to project dir: ' + filePath };
      }
      return null;
    }
  };
}

function recordDecision(permState, action, decision) {
  permState.decisions.push({
    timestamp: new Date().toISOString(),
    action: action,
    decision: decision,
    allowed: decision.allowed
  });
}

function getProtectionBoundary() {
  return {
    mode: 'simple_relaxed',
    policy: 'default_relaxed_auto_approve',
    capabilities: [
      'human_required_os_file_modification_detection',
      'human_required_dangerous_deletion_detection',
      'human_required_registry_modification_detection',
      'human_required_cash_payment_purchase_detection',
      'human_required_paid_model_switch_detection',
      'human_required_credential_read_export_detection',
      'auto_approval_with_logging_for_all_other_actions',
      'strict_mode_available_opt_in'
    ],
    limitations: [
      'node/electron is NOT a system-level sandbox',
      'Cannot prevent arbitrary process from writing to any location',
      'Cannot intercept all file system operations from spawned subprocesses',
      'Cannot guarantee prevention of credential reads',
      'Pattern-based detection may have false positives/negatives',
      'Best effort: stop/kill slot on detection of human-required actions'
    ]
  };
}

function runPreflight(prompt, command, targetDir, projectDir) {
  var results = { passed: true, warnings: [], blocks: [], autoApprovals: [] };
  var allText = (prompt || '') + ' ' + (command || '');

  // Scan for human-required patterns
  var matches = scanHumanRequiredCategories(allText);
  if (matches.length > 0) {
    results.passed = false;
    results.blocks.push({
      type: 'HUMAN_REQUIRED',
      categories: matches,
      message: 'Human-required action detected: ' + matches.join(', ') + '. Needs approval before loop start.'
    });
  } else {
    // Auto-approve
    results.passed = true;
    results.autoApprovals.push(logAutoApproval({ type: 'preflight', command: allText }, {
      auto_approved: true,
      risk_level: 'low',
      reason: 'Preflight check passed - no human-required patterns detected',
      requires_human: false
    }));
  }

  // Hard block: C:\\.agentloophub as targetDir
  if (targetDir) {
    if (isCLegacyAgentLoopHub(targetDir)) {
      results.passed = false;
      results.blocks.push({ type: 'HARD_BLOCK', message: 'C:\\.agentloophub cannot be targetDir' });
    }
    if (projectDir && isInsideTargetDir(targetDir, projectDir)) {
      results.passed = false;
      results.blocks.push({ type: 'HARD_BLOCK', message: 'Cannot use project directory as targetDir' });
    }
  }

  return results;
}

module.exports = {
  isInsideTargetDir: isInsideTargetDir,
  isProtectedPath: isHumanRequiredPath,
  isProjectDir: isProjectDir,
  isCLegacyAgentLoopHub: isCLegacyAgentLoopHub,
  isHumanRequiredPath: isHumanRequiredPath,
  scanDangerousPatterns: scanHumanRequiredCategories,  // W074 backward compat
  scanHumanRequiredCategories: scanHumanRequiredCategories,
  createPermissionState: createPermissionState,
  evaluateAction: evaluateAction,
  buildTargetDirGuard: buildTargetDirGuard,
  recordDecision: recordDecision,
  getProtectionBoundary: getProtectionBoundary,
  runPreflight: runPreflight,
  logAutoApproval: logAutoApproval,
  HUMAN_REQUIRED_CATEGORIES: HUMAN_REQUIRED_CATEGORIES
};
