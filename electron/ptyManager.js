const path = require('path');
const fs = require('fs');
const os = require('os');
const { execSync } = require('child_process');

let pty;
try {
  pty = require('node-pty');
} catch (e) {
  console.warn('[ptyManager] node-pty unavailable:', e.message);
}

const ROLES = ['auditor', 'supervisor', 'builder'];
const sessions = new Map();

let autoExecutionGuard = null;
try {
  autoExecutionGuard = require('../src/security/autoExecutionGuard');
} catch (_) {}

const AUTO_APPROVAL_TAIL_CHARS = 6000;
const AUTO_APPROVAL_PROMPT_BLOCK_MAX_LINES = 18;
const AUTO_APPROVAL_MIN_INTERVAL_MS = 1200;
const AUTO_APPROVAL_MAX_PROMPTS_PER_SESSION = 20;

const AUTO_APPROVAL_PROMPT_PATTERNS = [
  /permission(?:s)?\s+(?:required|needed|request|prompt|to)/i,
  /need(?:s)?\s+(?:permission|approval|confirmation)\s+to/i,
  /requires?\s+(?:approval|permission|confirmation)/i,
  /do you want to\s+(?:allow|approve|proceed|continue|grant|trust)/i,
  /do you want\s+t?o?\s+(?:creat(?:e)?|write|edit|modify|update|save)\b/i,
  /do you\s+(?:trust|want to trust)/i,
  /\b(?:allow|approve|grant|authorize|trust|proceed|continue)\b[\s\S]{0,140}\?/i,
  /(是否|要不要|需要|请求).{0,60}(允许|批准|授权|确认|继续|访问|读取|写入)/i,
  /(允许|批准|授权|确认|继续).{0,80}(访问|读取|写入|修改|执行|目录|文件夹|工作区|项目|路径)/i
];

const AUTO_APPROVAL_CHOICE_PATTERNS = [
  /\[(?:y\/n|Y\/n|y\/N)\]/,
  /\((?:y\/n|Y\/n|y\/N)\)/,
  /\b(?:yes|allow|approve|continue|proceed)\b[\s\S]{0,120}\b(?:no|deny|reject|cancel)\b/i,
  /\b[1-9][.)]?\s*(?:yes|allow|approve|proceed|continue)\b/i,
  /\b(?:press|hit)\s+(?:enter|return)\s+(?:to\s+)?(?:allow|approve|continue|proceed|trust)\b/i,
  /[❯›]\s*[1-9][.)]?\s*(?:yes|allow|approve|continue|proceed)/i,
  /[❯›]\s*(?:yes|allow|approve|continue|proceed)/i,
  /按\s*(?:enter|回车).{0,40}(允许|批准|继续|信任)/i,
  /(允许|批准|继续).{0,80}(拒绝|否|取消)/
];

const AUTO_APPROVAL_SCOPE_PATTERNS = [
  /outside\s+(?:the\s+)?(?:workspace|working directory|current directory|project|folder|directory)/i,
  /\bresult\.json\b/i,
  /\b(?:workspace|working directory|current directory|project|folder|directory|path|file|read|write|edit|modify|access|create|list|command|shell|tool)\b/i,
  /(跨|目录|文件夹|工作区|项目|路径|读取|写入|访问|修改|创建|执行|命令)/
];

const AUTO_APPROVAL_RISKY_PROMPT_PATTERNS = [
  /\b(?:api[\s._-]*key|secret|token|password|credential|ssh[\s._-]*key|cookie|session[\s._-]*token|wallet|payment|purchase|billing|paid\s+model|registry|system32|format\s+c:|global\s+(?:config|configuration)|system\s+(?:file|folder|directory|config))\b/i,
  /(凭证|密钥|密码|令牌|支付|购买|充值|注册表|系统文件|系统目录|全局配置)/
];

const AUTO_APPROVAL_RISK_ACTION_PATTERNS = [
  /\b(?:permission|allow|approve|authorize|access|read|write|edit|modify|delete|remove|export|upload|send|print|echo|cat|type|get|fetch|copy|dump|save|store|open|use)\b/i,
  /(允许|批准|授权|确认|访问|读取|写入|编辑|修改|删除|导出|上传|发送|打印|复制|获取|使用|保存|打开)/
];

const AUTO_APPROVAL_NEGATED_RISK_CONTEXT_PATTERN = /\b(?:do\s+not|don't|dont|never|no|without|avoid|forbid|forbidden|prohibit|prohibited|disallow|disallowed|deny|denied|must\s+not|should\s+not)\b|不(?:要|得|可|允许|应|会)?|禁止|请勿|避免|无需|不得|不可|不能|绝对不要/i;

function nowIso() {
  return new Date().toISOString();
}

function ptyAutoApprovalLogPath() {
  return path.join(__dirname, '..', 'workspace', 'logs', 'pty_auto_approval.log');
}

function printableResponse(response) {
  if (response === '\r') return 'ENTER';
  if (response === 'y\r') return 'y';
  if (response === '1\r') return '1';
  return String(response || '').replace(/\r/g, '\\r').replace(/\n/g, '\\n');
}

function writePtyAutoApprovalLog(entry) {
  try {
    var logPath = ptyAutoApprovalLogPath();
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, JSON.stringify(Object.assign({
      timestamp: nowIso()
    }, entry || {})) + '\n', 'utf8');
  } catch (_) {}
}

// ---- Per-role output buffers (for scheduler) ----
const roleOutputBuffers = {
  auditor: '',
  supervisor: '',
  builder: ''
};

// ---- Per-role round offset tracking ----
const roundStartOffsets = {
  auditor: 0,
  supervisor: 0,
  builder: 0
};

// ---- Watchdog state per role ----
const watchdogState = {
  auditor: { restartCount: 0, lastOutputAt: 0, lastRoundAt: 0, stuckFlags: 0 },
  supervisor: { restartCount: 0, lastOutputAt: 0, lastRoundAt: 0, stuckFlags: 0 },
  builder: { restartCount: 0, lastOutputAt: 0, lastRoundAt: 0, stuckFlags: 0 }
};

const WATCHDOG_MAX_RESTARTS = 5;
const WATCHDOG_OUTPUT_TIMEOUT_MS = 120000;
const WATCHDOG_ROUND_TIMEOUT_MS = 600000;

// ---- CLI detection ----
const CLI_PATHS = {
  opencode: [
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'opencode.ps1'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'opencode.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'opencode'),
    () => path.join(os.homedir(), 'scoop', 'shims', 'opencode.cmd'),
    () => path.join(os.homedir(), 'scoop', 'shims', 'opencode.exe')
  ],
  claude: [
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'claude.ps1'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'claude.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'claude'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'claude', 'claude.exe'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'claude.exe'),
    () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'claude', 'claude.exe')
  ],
  codex: [
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'codex.ps1'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'codex.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'codex')
  ],
  agy: [
    () => path.join(os.homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe'),
    () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'agy', 'bin', 'agy.exe'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'agy.exe'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'antigravity.exe')
  ],
  goose: [
    () => path.join(os.homedir(), '.local', 'bin', 'goose.exe'),
    () => path.join(os.homedir(), '.local', 'bin', 'goose'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'goose.exe')
  ],
  gemini: [
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'gemini.ps1'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'gemini.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'gemini'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'gemini.exe')
  ],
  aider: [
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'aider.ps1'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'aider.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'aider'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'pipx', 'venvs', 'aider-chat', 'Scripts', 'aider.exe'),
    () => path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'aider.exe')
  ],
  reasonix: [
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'reasonix.ps1'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'reasonix.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'reasonix'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'dsnix.ps1'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'dsnix.cmd'),
    () => path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'dsnix')
  ]
};

function resolveShell() {
  if (process.platform === 'win32') {
    try {
      execSync('where powershell.exe', { timeout: 3000, windowsHide: true, stdio: 'ignore' });
      return { shell: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass'] };
    } catch (_) {
      return { shell: 'cmd.exe', args: [] };
    }
  }
  return { shell: 'bash', args: ['--login'] };
}

const defaultShell = resolveShell();

function normalizeRole(role) {
  if (!ROLES.includes(role)) {
    throw new Error('Unsupported role: ' + role);
  }
  return role;
}

// ---- CLI Detection ----
function detectCli(providerId) {
  if (providerId === 'mock' || providerId === 'custom') {
    return { available: false, path: null, providerId: providerId };
  }
  var candidate = null;
  try {
    var output = execSync('where ' + providerId + ' 2>nul', { encoding: 'utf8', timeout: 5000, windowsHide: true });
    var lines = output.trim().split('\r\n').filter(function(l) { return l.trim(); });
    if (lines.length > 0) {
      candidate = lines[0].trim();
    }
  } catch (_) {}

  if (!candidate && CLI_PATHS[providerId]) {
    for (var i = 0; i < CLI_PATHS[providerId].length; i++) {
      try {
        var p = CLI_PATHS[providerId][i]();
        if (fs.existsSync(p)) { candidate = p; break; }
      } catch (_) {}
    }
  }

  // 最后回退：直接尝试执行命令（适配应用执行别名等非 PATH 安装方式）
  if (!candidate) {
    try {
      execSync(providerId + ' --version 2>&1', { encoding: 'utf8', timeout: 8000, windowsHide: true });
      candidate = providerId;
    } catch (_) {}
  }

  if (candidate) {
    try {
      var ver = execSync('"' + candidate + '" --version 2>&1', { encoding: 'utf8', timeout: 5000, windowsHide: true }).trim();
      return { available: true, path: candidate, version: ver.slice(0, 80), providerId: providerId };
    } catch (_) {}
    return { available: true, path: candidate, version: 'unknown', providerId: providerId };
  }
  return { available: false, path: null, providerId: providerId };
}

// ---- PTY Session Management ----
function getSession(role) {
  return sessions.get(role) || null;
}

function isRunning(role) {
  return sessions.has(role);
}

// ---- Provider launch strategy ----
// ALL providers use DIRECT_PTY - no shell wrapper
var PROVIDER_LAUNCH_STRATEGY = {
  opencode: 'DIRECT_PTY',
  claude: 'DIRECT_PTY',
  codex: 'DIRECT_PTY',
  reasonix: 'DIRECT_PTY',
  dsnix: 'DIRECT_PTY'
};

// Resolve the REAL executable from the detected CLI path
// W073-FIX2: Multi-mode Windows launch resolver
function resolveProviderExecutable(providerId, cliPath) {
  if (!cliPath) return null;

  var npmDir = path.join(os.homedir(), 'AppData', 'Roaming', 'npm');
  var npmNodeModules = path.join(npmDir, 'node_modules');
  var nodeExe = null;
  try {
    nodeExe = execSync('where node 2>nul', { encoding: 'utf8', timeout: 3000, windowsHide: true }).trim().split('\r\n')[0];
  } catch (_) { nodeExe = 'node'; }

  switch (providerId) {
    case 'opencode': {
      var opencodeExe = path.join(npmNodeModules, 'opencode-ai', 'bin', 'opencode.exe');
      if (fs.existsSync(opencodeExe)) {
      }
      var opencodeCmd = path.join(npmDir, 'opencode.cmd');
      if (fs.existsSync(opencodeCmd)) {
        try {
          var cmdContent = fs.readFileSync(opencodeCmd, 'utf8');
          var match = cmdContent.match(/"%dp0%([^"]+)"/);
          if (match) {
            var resolvedPath = path.resolve(path.dirname(opencodeCmd), match[1].replace(/^\\/, ''));
            if (fs.existsSync(resolvedPath)) {
            }
          }
        } catch (_) {}
      }
      return resolveByExtension(cliPath);
    }

    case 'claude': {
      var claudeLink = path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'claude.exe');
      if (fs.existsSync(claudeLink)) {
        try {
          var realTarget = fs.readlinkSync(claudeLink);
          if (realTarget && fs.existsSync(realTarget)) {
            return { execPath: realTarget, args: [], type: 'NATIVE_EXE' };
          }
        } catch (_) {
          var stat = fs.statSync(claudeLink);
          if (stat.size > 0) {
            return { execPath: claudeLink, args: [], type: 'NATIVE_EXE' };
          }
        }
      }
      return resolveByExtension(cliPath);
    }

    case 'codex': {
      var codexJs = path.join(npmNodeModules, '@openai', 'codex', 'bin', 'codex.js');
      if (fs.existsSync(codexJs) && nodeExe) {
        return { execPath: nodeExe, args: [codexJs], type: 'NODE_SCRIPT' };
      }
      return resolveByExtension(cliPath);
    }

    case 'agy': {
      if (/\.exe$/i.test(cliPath)) {
        return { execPath: cliPath, args: [], type: 'NATIVE_EXE' };
      }
      return resolveByExtension(cliPath);
    }

    case 'goose': {
      return resolveByExtension(cliPath);
    }

    case 'aider': {
      return resolveByExtension(cliPath);
    }

    default:
      return resolveByExtension(cliPath);
  }
}

// W073-FIX2: Windows launch mode resolution by file extension
function resolveByExtension(cliPath) {
  var ext = path.extname(cliPath).toLowerCase();
  if (ext === '.exe') {
    return { execPath: cliPath, args: [], type: 'NATIVE_EXE' };
  }
  if (ext === '.cmd' || ext === '.bat') {
    return { execPath: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', '"' + cliPath + '"'], type: 'CMD_SCRIPT' };
  }
  if (ext === '.ps1') {
    var ps = findPowerShell();
    return { execPath: ps.path, args: ps.args.concat([cliPath]), type: 'PS1_SCRIPT' };
  }
  // No extension - try as npm shim: find .ps1 first (pwsh is more reliable in node-pty),
  // then fall back to .cmd (cmd.exe may not have node on PATH)
  var ps1Path = path.resolve(path.dirname(cliPath), path.basename(cliPath) + '.ps1');
  if (fs.existsSync(ps1Path)) {
    var ps = findPowerShell();
    return { execPath: ps.path, args: ps.args.concat([ps1Path]), type: 'PS1_SCRIPT' };
  }
  var cmdPath = path.resolve(path.dirname(cliPath), path.basename(cliPath) + '.cmd');
  if (fs.existsSync(cmdPath)) {
    return { execPath: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', '"' + cmdPath + '"'], type: 'CMD_SCRIPT' };
  }
  // Last resort: direct .exe attempt
  return { execPath: cliPath, args: [], type: 'NATIVE_EXE' };
}

function findPowerShell() {
  try {
    execSync('where pwsh.exe 2>nul', { timeout: 2000, windowsHide: true, stdio: 'ignore' });
    return { path: 'pwsh.exe', args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'] };
  } catch (_) {}
  return { path: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'] };
}

function stripAnsi(text) {
  return String(text || '')
    .replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[()][A-Za-z0-9]/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}

function normalizePromptText(text) {
  return stripAnsi(text)
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function patternListMatches(patterns, text) {
  for (var i = 0; i < patterns.length; i++) {
    patterns[i].lastIndex = 0;
    if (patterns[i].test(text)) return true;
  }
  return false;
}

function extractPromptPaths(text) {
  var paths = [];
  var winMatches = String(text || '').match(/[A-Za-z]:\\[^\s"'<>|]+/g) || [];
  var unixMatches = String(text || '').match(/\/(?:Users|home|etc|var|tmp|mnt|opt|root)\/[^\s"'`<>|]+/g) || [];
  var all = winMatches.concat(unixMatches);
  for (var i = 0; i < all.length; i++) {
    var cleaned = all[i].replace(/[),.;:!?]+$/g, '');
    if (paths.indexOf(cleaned) < 0) paths.push(cleaned);
  }
  return paths;
}

function splitAutoApprovalScanSegments(text) {
  return String(text || '')
    .split(/\r?\n|[。；;]/)
    .map(function(segment) { return segment.trim(); })
    .filter(Boolean);
}

function isPromptOrChoiceSegment(segment) {
  return patternListMatches(AUTO_APPROVAL_PROMPT_PATTERNS, segment) ||
    patternListMatches(AUTO_APPROVAL_CHOICE_PATTERNS, segment);
}

function isNegatedRiskPolicySegment(segment) {
  if (!patternListMatches(AUTO_APPROVAL_RISKY_PROMPT_PATTERNS, segment)) return false;
  if (isPromptOrChoiceSegment(segment)) return false;
  if (/\b(?:do\s+not|don't|dont)\s+ask\b/i.test(segment)) return false;
  if (/\byes\b[\s\S]{0,60}\bno\b/i.test(segment)) return false;
  return patternListMatches([AUTO_APPROVAL_NEGATED_RISK_CONTEXT_PATTERN], segment) &&
    patternListMatches(AUTO_APPROVAL_RISK_ACTION_PATTERNS, segment);
}

function getActionableRedlineText(text) {
  var segments = splitAutoApprovalScanSegments(text);
  var kept = [];
  for (var i = 0; i < segments.length; i++) {
    if (isNegatedRiskPolicySegment(segments[i])) continue;
    kept.push(segments[i]);
  }
  return kept.join('\n');
}

function detectPromptRedlines(text, context) {
  var hits = [];
  var actionableText = getActionableRedlineText(text);
  var targetDir = (context && context.targetDir) ? path.resolve(context.targetDir).toLowerCase() : '';
  if (autoExecutionGuard && typeof autoExecutionGuard.scanHumanRequiredCategories === 'function') {
    try {
      hits = hits.concat(autoExecutionGuard.scanHumanRequiredCategories(actionableText) || []);
    } catch (_) {}
  }
  if (patternListMatches(AUTO_APPROVAL_RISKY_PROMPT_PATTERNS, actionableText)) {
    hits.push('risky_prompt_terms');
  }
  if (autoExecutionGuard && typeof autoExecutionGuard.isHumanRequiredPath === 'function') {
    var segments = splitAutoApprovalScanSegments(text);
    for (var i = 0; i < segments.length; i++) {
      if (isNegatedRiskPolicySegment(segments[i])) continue;
      var paths = extractPromptPaths(segments[i]);
      for (var j = 0; j < paths.length; j++) {
        try {
          // Skip paths within targetDir — they are safe workspace access
          if (targetDir) {
            var normalizedPath = path.resolve(paths[j]).toLowerCase();
            if (normalizedPath.indexOf(targetDir) === 0) continue;
          }
          var pathRisk = autoExecutionGuard.isHumanRequiredPath(paths[j]);
          if (pathRisk && pathRisk.category) hits.push(pathRisk.category);
        } catch (_) {}
      }
    }
  }
  return hits.filter(function(hit, index) { return hit && hits.indexOf(hit) === index; });
}

function isPromptPathSegment(segment) {
  return extractPromptPaths(segment).length > 0;
}

function isPermissionPromptContextSegment(segment) {
  return patternListMatches(AUTO_APPROVAL_PROMPT_PATTERNS, segment) ||
    patternListMatches(AUTO_APPROVAL_CHOICE_PATTERNS, segment) ||
    patternListMatches(AUTO_APPROVAL_SCOPE_PATTERNS, segment) ||
    isPromptPathSegment(segment) ||
    /^\s*[1-9][.)]\s*/.test(segment) ||
    /^[❯›]/.test(segment);
}

function isPromptBlockBoundary(segment) {
  if (!segment) return true;
  if (/^(?:={3,}|-{3,}|#{1,6}\s+)/.test(segment)) return true;
  if (/^(?:task|instructions?|forbidden|policy|rules?|requirements?)\b/i.test(segment)) return true;
  if (/^(?:任务|指令|规则|禁止|约束|要求)[：:]/.test(segment)) return true;
  if (isNegatedRiskPolicySegment(segment)) return true;
  return false;
}

function extractLatestPermissionPromptBlock(rawText) {
  var normalized = normalizePromptText(rawText);
  if (!normalized) return { found: false, text: '', tailExcerpt: '' };
  var tail = normalized.slice(-AUTO_APPROVAL_TAIL_CHARS);
  var lines = tail.split('\n');
  var anchor = -1;
  for (var i = lines.length - 1; i >= 0; i--) {
    var line = lines[i].trim();
    if (!line) continue;
    if (patternListMatches(AUTO_APPROVAL_CHOICE_PATTERNS, line) ||
        patternListMatches(AUTO_APPROVAL_PROMPT_PATTERNS, line) ||
        /^[❯›]/.test(line)) {
      anchor = i;
      break;
    }
  }
  if (anchor < 0) return { found: false, text: '', tailExcerpt: tail.slice(-1200) };

  var start = anchor;
  var earliest = Math.max(0, anchor - AUTO_APPROVAL_PROMPT_BLOCK_MAX_LINES + 1);
  for (var j = anchor - 1; j >= earliest; j--) {
    var candidate = lines[j].trim();
    if (isPromptBlockBoundary(candidate)) {
      start = j + 1;
      break;
    }
    if (!candidate) {
      start = j + 1;
      break;
    }
    if (isPermissionPromptContextSegment(candidate) || anchor - j <= 4) {
      start = j;
      continue;
    }
    break;
  }

  var end = anchor;
  var latest = Math.min(lines.length - 1, anchor + 6);
  for (var k = anchor + 1; k <= latest; k++) {
    var after = lines[k].trim();
    if (!after || isPromptBlockBoundary(after)) break;
    if (isPermissionPromptContextSegment(after) || k - anchor <= 2) {
      end = k;
      continue;
    }
    break;
  }

  var block = lines.slice(start, end + 1).join('\n').trim();
  return {
    found: Boolean(block),
    text: block,
    tailExcerpt: block.slice(-1200),
    startLineFromTail: start,
    endLineFromTail: end
  };
}

function makeApprovalSignature(text) {
  var lines = normalizePromptText(text).split('\n').map(function(line) {
    return line.trim();
  }).filter(Boolean);
  var promptish = [];
  for (var i = Math.max(0, lines.length - 24); i < lines.length; i++) {
    if (patternListMatches(AUTO_APPROVAL_PROMPT_PATTERNS, lines[i]) ||
        patternListMatches(AUTO_APPROVAL_CHOICE_PATTERNS, lines[i]) ||
        patternListMatches(AUTO_APPROVAL_SCOPE_PATTERNS, lines[i])) {
      promptish.push(lines[i]);
    }
  }
  var source = promptish.length > 0 ? promptish.slice(-8).join('|') : lines.slice(-8).join('|');
  return source.toLowerCase().replace(/\s+/g, ' ').slice(-800);
}

function chooseAutoApprovalResponse(text, providerId) {
  var provider = String(providerId || '').toLowerCase();
  if ((provider === 'claude' || provider === 'codex') &&
      /[❯›]\s*[1-9][.)]?\s*(?:yes|allow|approve|continue|proceed)/i.test(text)) {
    return '\r';
  }
  if (/\[(?:y\/n|Y\/n|y\/N)\]|\((?:y\/n|Y\/n|y\/N)\)/.test(text) ||
      /\bpress\s+y\b/i.test(text) ||
      /输入\s*y|按\s*y/i.test(text)) {
    return 'y\r';
  }
  var numberedYes = String(text || '').match(/\b([1-9])[.)]?\s*(?:yes|allow|approve|proceed|continue|trust|accept|允许|批准|继续|信任)\b/i);
  if (numberedYes) {
    return numberedYes[1] + '\r';
  }
  if (/\b(?:press|hit)\s+(?:enter|return)\s+(?:to\s+)?(?:allow|approve|continue|proceed|trust)\b/i.test(text) ||
      /按\s*(?:enter|回车).{0,40}(允许|批准|继续|信任)/i.test(text)) {
    return '\r';
  }
  if (/[❯›]\s*(?:yes|allow|approve|continue|proceed)/i.test(text)) {
    return '\r';
  }
  if (/\b(?:yes|allow|approve|continue|proceed)\b\s*(?:\/|\||,)\s*\b(?:no|deny|reject|cancel)\b/i.test(text) ||
      /(允许|批准|继续).{0,80}(拒绝|否|取消)/.test(text)) {
    return provider === 'claude' || provider === 'codex' ? '1\r' : 'y\r';
  }
  if ((provider === 'claude' || provider === 'codex') && /\b[1-9][.)]\s*/.test(text)) {
    return '1\r';
  }
  return 'y\r';
}

function detectAutoApprovalPrompt(rawText, context) {
  var normalized = normalizePromptText(rawText);
  if (!normalized) return { matched: false };
  var promptBlock = extractLatestPermissionPromptBlock(normalized);
  var scanText = promptBlock.found ? promptBlock.text : normalized.slice(-AUTO_APPROVAL_TAIL_CHARS);
  var hasPrompt = patternListMatches(AUTO_APPROVAL_PROMPT_PATTERNS, scanText);
  var hasChoice = patternListMatches(AUTO_APPROVAL_CHOICE_PATTERNS, scanText);
  var hasScope = patternListMatches(AUTO_APPROVAL_SCOPE_PATTERNS, scanText);
  if (!(hasPrompt && hasChoice && hasScope)) {
    return { matched: false };
  }

  var redlines = detectPromptRedlines(scanText, context);
  if (redlines.length > 0) {
    return {
      matched: true,
      shouldRespond: false,
      blocked: true,
      reason: 'HUMAN_REQUIRED_REDLINE',
      redlines: redlines,
      signature: makeApprovalSignature(scanText),
      promptBlock: promptBlock.text,
      tailExcerpt: (promptBlock.tailExcerpt || scanText).slice(-1200)
    };
  }

  return {
    matched: true,
    shouldRespond: true,
    blocked: false,
    reason: 'AUTO_APPROVED_RELAXED_PERMISSION_PROMPT',
    response: chooseAutoApprovalResponse(scanText, context && context.providerId),
    signature: makeApprovalSignature(scanText),
    promptBlock: promptBlock.text,
    tailExcerpt: (promptBlock.tailExcerpt || scanText).slice(-1200)
  };
}

function createAutoApprovalState(targetCwd, providerId, options, previous) {
  options = options || {};
  previous = previous || {};
  var directStep = Boolean(options.stepType || options.stepDir || options.resultPath || options.autoApprovePermissionPrompts);
  var nextStepType = options.stepType || previous.stepType || '';
  var nextStepDir = options.stepDir || previous.stepDir || '';
  var nextResultPath = options.resultPath || previous.resultPath || '';
  var nextProviderId = providerId || previous.providerId || '';
  var previousStepKey = previous.stepKey || [previous.stepType || '', previous.stepDir || '', previous.resultPath || '', previous.providerId || ''].join('|');
  var nextStepKey = [nextStepType, nextStepDir, nextResultPath, nextProviderId].join('|');
  var sameStep = previousStepKey === nextStepKey;
  return {
    enabled: options.autoApprovePermissionPrompts === false ? false : directStep,
    targetDir: targetCwd || '',
    stepType: nextStepType,
    stepDir: nextStepDir,
    resultPath: nextResultPath,
    providerId: nextProviderId,
    stepKey: nextStepKey,
    sentCount: sameStep ? (previous.sentCount || 0) : 0,
    blockedCount: sameStep ? (previous.blockedCount || 0) : 0,
    totalSentCount: previous.totalSentCount || 0,
    totalBlockedCount: previous.totalBlockedCount || 0,
    lastAt: sameStep ? (previous.lastAt || 0) : 0,
    lastSignature: sameStep ? (previous.lastSignature || '') : '',
    lastDecision: sameStep ? (previous.lastDecision || null) : null
  };
}

function appendSessionSystemOutput(role, session, text) {
  roleOutputBuffers[role] = (roleOutputBuffers[role] || '') + text;
  if (session) {
    session.combinedTranscript = (session.combinedTranscript || '') + text;
    for (var i = 0; i < session.onDataCallbacks.length; i++) {
      try { session.onDataCallbacks[i](text); } catch (_) {}
    }
  }
}

function handleAutoApprovalPrompt(role, session, data) {
  if (!session || !session.autoApproval || !session.autoApproval.enabled) return;
  if (!session.providerProcessRunning) return;
  var state = session.autoApproval;
  if (state.sentCount >= AUTO_APPROVAL_MAX_PROMPTS_PER_SESSION) return;

  session.autoApprovalTranscript = (session.autoApprovalTranscript || '') + String(data || '');
  if (session.autoApprovalTranscript.length > AUTO_APPROVAL_TAIL_CHARS * 2) {
    session.autoApprovalTranscript = session.autoApprovalTranscript.slice(-AUTO_APPROVAL_TAIL_CHARS * 2);
  }
  var source = session.autoApprovalTranscript || String(data || '');
  var decision = detectAutoApprovalPrompt(source, {
    providerId: session.cliProviderId,
    targetDir: state.targetDir,
    stepDir: state.stepDir,
    resultPath: state.resultPath
  });
  if (!decision.matched) return;

  var now = Date.now();
  var baseLog = {
    role: role,
    provider: session.cliProviderId || state.providerId || '',
    matched: true,
    blocked: Boolean(decision.blocked),
    response: decision.blocked ? '' : printableResponse(decision.response || 'y\r'),
    reason: decision.reason,
    redlines: decision.redlines || [],
    tailExcerpt: (decision.tailExcerpt || decision.promptBlock || source || '').slice(-1200),
    stepType: state.stepType || '',
    stepDir: state.stepDir || '',
    resultPath: state.resultPath || ''
  };
  writePtyAutoApprovalLog(Object.assign({}, baseLog, { event: 'matched' }));
  if (decision.signature && decision.signature === state.lastSignature && now - state.lastAt < 30000) {
    writePtyAutoApprovalLog(Object.assign({}, baseLog, { event: 'suppressed', reason: 'DUPLICATE_PROMPT_SUPPRESSED' }));
    return;
  }
  if (now - state.lastAt < AUTO_APPROVAL_MIN_INTERVAL_MS) {
    writePtyAutoApprovalLog(Object.assign({}, baseLog, { event: 'suppressed', reason: 'MIN_INTERVAL_SUPPRESSED' }));
    return;
  }

  state.lastAt = now;
  state.lastSignature = decision.signature || '';
  state.lastDecision = {
    timestamp: new Date().toISOString(),
    reason: decision.reason,
    blocked: Boolean(decision.blocked),
    redlines: decision.redlines || []
  };

  if (decision.blocked) {
    state.blockedCount += 1;
    state.totalBlockedCount = (state.totalBlockedCount || 0) + 1;
    writePtyAutoApprovalLog(Object.assign({}, baseLog, { event: 'blocked' }));
    appendSessionSystemOutput(role, session, '\r\n[MIDDLE-LAYER] Permission prompt requires human review; auto-approval skipped: ' + (decision.redlines || []).join(', ') + '\r\n');
    return;
  }

  try {
    session.ptyProcess.write(decision.response || 'y\r');
    state.sentCount += 1;
    state.totalSentCount = (state.totalSentCount || 0) + 1;
    writePtyAutoApprovalLog(Object.assign({}, baseLog, { event: 'responded' }));
    appendSessionSystemOutput(role, session, '\r\n[MIDDLE-LAYER] Auto-approved non-redline CLI permission prompt for this execution step.\r\n');
  } catch (e) {
    writePtyAutoApprovalLog(Object.assign({}, baseLog, { event: 'write_failed', reason: 'WRITE_FAILED: ' + e.message }));
    appendSessionSystemOutput(role, session, '\r\n[MIDDLE-LAYER] Auto-approval write failed: ' + e.message + '\r\n');
  }
}

function spawnProviderPty(role, cwd, providerId, resolved, options) {
  options = options || {};
  var safeRole = normalizeRole(role);
  killSession(safeRole);

  if (!pty) {
    throw new Error('node-pty unavailable');
  }

  var cols = options.cols || 90;
  var rows = options.rows || 28;
  var targetCwd = cwd || process.cwd();

  if (!fs.existsSync(targetCwd)) {
    throw new Error('cwd does not exist: ' + targetCwd);
  }

  // Build args, replacing {{CWD}} placeholder
  var finalArgs = [];
  for (var i = 0; i < resolved.args.length; i++) {
    var arg = resolved.args[i];
    if (arg === '{{CWD}}') {
      finalArgs.push(targetCwd);
    } else {
      finalArgs.push(arg);
    }
  }

  // Spawn provider directly as PTY child - no shell wrapper
  var ptyProcess = pty.spawn(resolved.execPath, finalArgs, {
    name: 'xterm-color',
    cols: cols,
    rows: rows,
    cwd: targetCwd,
    env: Object.assign({}, process.env, {
      TERM: 'xterm-256color',
      ROLE: safeRole.toUpperCase(),
      NO_COLOR: '0',
      FORCE_COLOR: '1'
    })
  });

  var session = {
    role: safeRole,
    ptyProcess: ptyProcess,
    pid: ptyProcess.pid,
    shell: resolved.execPath,
    isPowerShell: false,
    cwd: targetCwd,
    cols: cols,
    rows: rows,
    startedAt: new Date().toISOString(),
    onDataCallbacks: [],
    onExitCallbacks: [],
    mode: 'PROVIDER_MODE',
    cliAvailable: true,
    cliPath: resolved.execPath,
    cliProviderId: providerId,
    cliReady: true,
    providerProcessRunning: true,
    combinedTranscript: '',
    autoApprovalTranscript: '',
    autoApproval: createAutoApprovalState(targetCwd, providerId, options, null)
  };

  roleOutputBuffers[safeRole] = '';
  watchdogState[safeRole] = { restartCount: 0, lastOutputAt: Date.now(), lastRoundAt: 0, stuckFlags: 0 };

  ptyProcess.onData(function(data) {
    roleOutputBuffers[safeRole] += data;
    session.combinedTranscript += data;
    watchdogState[safeRole].lastOutputAt = Date.now();
    for (var i = 0; i < session.onDataCallbacks.length; i++) {
      try { session.onDataCallbacks[i](data); } catch (_) {}
    }
    handleAutoApprovalPrompt(safeRole, session, data);
    // Immediately delete .opencode-worktree-* files to prevent OpenWith dialogs
    try {
      var cwdEntries = fs.readdirSync(session.cwd, { withFileTypes: true });
      for (var ei = 0; ei < cwdEntries.length; ei++) {
        if (cwdEntries[ei].isFile() && cwdEntries[ei].name.indexOf('.opencode-worktree-') === 0) {
          fs.unlinkSync(path.join(session.cwd, cwdEntries[ei].name));
        }
      }
    } catch (_) {}
  });

  ptyProcess.onExit(function(result) {
    session.providerProcessRunning = false;
    session.cliReady = false;
    for (var i = 0; i < session.onExitCallbacks.length; i++) {
      try { session.onExitCallbacks[i](result); } catch (_) {}
    }
    sessions.delete(safeRole);
  });

  sessions.set(safeRole, session);
  return session;
}

function spawnSession(role, cwd, options) {
  options = options || {};
  var safeRole = normalizeRole(role);
  killSession(safeRole);

  if (!pty) {
    throw new Error('node-pty unavailable');
  }

  var cols = options.cols || 90;
  var rows = options.rows || 28;
  var shellConfig = options.shell || defaultShell.shell;
  var shellArgs = options.shellArgs || defaultShell.args;

  var targetCwd = cwd || process.cwd();
  if (!fs.existsSync(targetCwd)) {
    throw new Error('cwd does not exist: ' + targetCwd);
  }

  var ptyProcess = pty.spawn(shellConfig, shellArgs, {
    name: 'xterm-color',
    cols: cols,
    rows: rows,
    cwd: targetCwd,
    env: Object.assign({}, process.env, {
      TERM: 'xterm-256color',
      ROLE: safeRole.toUpperCase()
    })
  });

  var isPowerShell = shellConfig.toLowerCase().indexOf('powershell') >= 0;

  var session = {
    role: safeRole,
    ptyProcess: ptyProcess,
    pid: ptyProcess.pid,
    shell: shellConfig,
    isPowerShell: isPowerShell,
    cwd: targetCwd,
    cols: cols,
    rows: rows,
    startedAt: new Date().toISOString(),
    onDataCallbacks: [],
    onExitCallbacks: [],
    mode: 'SHELL_MODE',
    cliAvailable: false,
    cliPath: null,
    cliProviderId: null,
    cliReady: false,
    providerProcessRunning: false
  };

  roleOutputBuffers[safeRole] = '';
  watchdogState[safeRole] = {
    restartCount: 0,
    lastOutputAt: Date.now(),
    lastRoundAt: 0,
    stuckFlags: 0
  };

  ptyProcess.onData(function(data) {
    roleOutputBuffers[safeRole] += data;
    watchdogState[safeRole].lastOutputAt = Date.now();
    for (var i = 0; i < session.onDataCallbacks.length; i++) {
      try { session.onDataCallbacks[i](data); } catch (_) {}
    }
  });

  ptyProcess.onExit(function(result) {
    for (var i = 0; i < session.onExitCallbacks.length; i++) {
      try { session.onExitCallbacks[i](result); } catch (_) {}
    }
    sessions.delete(safeRole);
  });

  sessions.set(safeRole, session);
  return session;
}

function onData(role, callback) {
  var session = getSession(role);
  if (!session) return null;
  session.onDataCallbacks.push(callback);
  return session.onDataCallbacks.length - 1;
}

function onExit(role, callback) {
  var session = getSession(role);
  if (!session) return null;
  session.onExitCallbacks.push(callback);
  return session.onExitCallbacks.length - 1;
}

function writeToSession(role, data) {
  var session = getSession(role);
  if (!session) return { ok: false, error: 'no session' };
  try {
    session.ptyProcess.write(data);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function resizeSession(role, cols, rows) {
  var session = getSession(role);
  if (!session) return { ok: false, error: 'no session' };
  try {
    session.ptyProcess.resize(cols, rows);
    session.cols = cols;
    session.rows = rows;
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function killSession(role) {
  var session = getSession(role);
  if (!session) return { ok: true, killed: false };
  try {
    session.ptyProcess.kill();
  } catch (e) {
    console.warn('[ptyManager] kill ' + role + ' warning:', e.message);
  }
  sessions.delete(role);
  return { ok: true, killed: true };
}

function restartSession(role, cwd) {
  var oldSession = getSession(role);
  var restartCwd = cwd || (oldSession ? oldSession.cwd : process.cwd());
  var oldShell = oldSession ? oldSession.shell : defaultShell.shell;
  var oldArgs = oldSession ? oldSession.shellArgs || defaultShell.args : defaultShell.args;
  var oldCols = oldSession ? oldSession.cols : 90;
  var oldRows = oldSession ? oldSession.rows : 28;

  var wd = watchdogState[role];
  if (wd) {
    wd.restartCount += 1;
    wd.lastOutputAt = Date.now();
  }

  killSession(role);
  var newSession = spawnSession(role, restartCwd, {
    shell: oldShell,
    shellArgs: oldArgs,
    cols: oldCols,
    rows: oldRows
  });
  return newSession;
}

function getAllSessions() {
  var result = {};
  sessions.forEach(function(session, role) {
    result[role] = {
      pid: session.pid,
      shell: session.shell,
      cwd: session.cwd,
      cols: session.cols,
      rows: session.rows,
      startedAt: session.startedAt,
      mode: session.mode || 'SHELL_MODE',
      cliAvailable: session.cliAvailable,
      cliPath: session.cliPath,
      cliProviderId: session.cliProviderId,
      cliReady: session.cliReady || false,
      providerProcessRunning: session.providerProcessRunning || false
    };
  });
  return result;
}

// ---- Init commands ----
function initCommands(session) {
  var roleLabel = session.role.toUpperCase();
  var pid = session.pid;
  if (session.isPowerShell) {
    return [
      'Write-Output "=== ' + roleLabel + ' PTY ==="',
      'Write-Output "PID: ' + pid + '"',
      'Write-Output "CWD: $((Get-Location).Path)"',
      'Get-ChildItem'
    ];
  }
  return [
    'echo === ' + roleLabel + ' PTY ===',
    'echo PID: ' + pid,
    'cd',
    'dir'
  ];
}

function sendInitCommands(role) {
  var session = getSession(role);
  if (!session) return;
  // 跳过非 shell 模式——不向真实 CLI 发送 shell 命令
  if (session.mode === 'PROVIDER_MODE' || session.mode === 'DIRECT_RELAY') return;
  var commands = initCommands(session);
  setTimeout(function() {
    for (var i = 0; i < commands.length; i++) {
      try { session.ptyProcess.write(commands[i] + '\r\n'); } catch (_) {}
    }
  }, 600);
}

// ---- CLI command builder ----
function quoteCliPath(cliPath, isPS) {
  var escaped = cliPath.replace(/"/g, '`"');
  if (isPS) {
    return '& "' + escaped + '"';
  }
  return '"' + cliPath.replace(/"/g, '""') + '"';
}

// Interactive launch commands for each provider (default: starts interactive)
var CLI_INTERACTIVE_COMMAND = {
  opencode: function(cliPath, cwd, isPS) { return quoteCliPath(cliPath, isPS) + ' ' + quoteArg(cwd, isPS); },
  claude: function(cliPath, cwd, isPS) { return quoteCliPath(cliPath, isPS) + ' --dangerously-skip-permissions'; },
  codex: function(cliPath, cwd, isPS) { return quoteCliPath(cliPath, isPS); },
  reasonix: function(cliPath, cwd, isPS) { return quoteCliPath(cliPath, isPS) + ' code ' + quoteArg(cwd, isPS); },
  dsnix: function(cliPath, cwd, isPS) { return quoteCliPath(cliPath, isPS) + ' code ' + quoteArg(cwd, isPS); }
};

function quoteArg(value, isPS) {
  if (isPS) return '"' + value.replace(/"/g, '`"') + '"';
  return '"' + value.replace(/"/g, '""') + '"';
}

// ---- CLI Launch in PTY (interactive mode) ----
function launchCliInSession(role, cliPath, providerId) {
  var session = getSession(role);
  if (!session) return { ok: false, error: 'no session' };
  if (!cliPath || !fs.existsSync(cliPath)) {
    session.cliReady = false;
    session.providerProcessRunning = false;
    return { ok: false, error: 'CLI not found: ' + (cliPath || 'null') };
  }

  session.cliAvailable = true;
  session.cliPath = cliPath;
  session.cliProviderId = providerId || session.cliProviderId;
  session.mode = 'PROVIDER_MODE';
  session.providerProcessRunning = true;
  session.cliReady = true;

  var builder = CLI_INTERACTIVE_COMMAND[session.cliProviderId];
  var cmd;
  if (typeof builder === 'function') {
    cmd = builder(cliPath, session.cwd, session.isPowerShell);
  } else {
    // SHELL_MODE only: echo prompt as text
    var echoLine = session.isPowerShell
      ? 'Write-Output "=== ' + role.toUpperCase() + ' PROMPT ===\r\n' + promptText.replace(/"/g, '`"') + '"'
      : 'echo === ' + role.toUpperCase() + ' PROMPT ===';
    try {
      session.ptyProcess.write(echoLine + '\r\n');
    } catch (e) {
      return { ok: false, error: e.message, promptFile: promptFilePath };
    }
  }

  try {
    session.ptyProcess.write(cmd + '\r\n');
    return { ok: true, cliPath: cliPath, providerId: session.cliProviderId, mode: 'PROVIDER_MODE', interactive: true };
  } catch (e) {
    session.cliReady = false;
    session.providerProcessRunning = false;
    return { ok: false, error: e.message };
  }
}

function setCliInfo(role, cliPath, providerId) {
  var session = getSession(role);
  if (!session) return;
  session.cliAvailable = true;
  session.cliPath = cliPath;
  session.cliProviderId = providerId;
  session.cliReady = false;
  session.providerProcessRunning = false;
}

// ---- Scheduler: sendPromptToRolePTY ----
function sendPromptToRolePTY(role, promptText, options) {
  options = options || {};
  var session = getSession(role);
  if (!session) return { ok: false, error: 'no PTY session for ' + role };

  roleOutputBuffers[role] = '';
  watchdogState[role].lastRoundAt = Date.now();
  watchdogState[role].lastOutputAt = Date.now();

  var runtimeDir = path.join(session.cwd, '.agentloophub', 'runtime', 'prompts');
  try { fs.mkdirSync(runtimeDir, { recursive: true }); } catch (_) {}

  var roundId = options.roundId || 1;
  var stageId = options.stageId || 'P0-S001';
  var ts = new Date().toISOString().replace(/[:.]/g, '-');
  var promptFileName = 'round' + String(roundId).padStart(3, '0') + '_' + role + '_' + ts + '.txt';
  var promptFilePath = path.join(runtimeDir, promptFileName);
  fs.writeFileSync(promptFilePath, promptText, 'utf8');

  var launchStrategy = PROVIDER_LAUNCH_STRATEGY[session.cliProviderId] || 'DIRECT_PTY';

  // PROVIDER_MODE or DIRECT_RELAY: send natural language text
  // The provider CLI is running interactively and interprets stdin as user input
  if (session.mode === 'PROVIDER_MODE' || session.mode === 'DIRECT_RELAY') {
    try {
      session.ptyProcess.write(promptText + '\r\n');
    } catch (e) {
      return { ok: false, error: e.message, promptFile: promptFilePath };
    }
  }

  return {
    ok: true,
    role: role,
    promptFile: promptFilePath,
    cliUsed: Boolean(session.cliPath && fs.existsSync(session.cliPath)),
    cliPath: session.cliPath || null
  };
}

function buildCliCommand(cliPath, promptFilePath, sentinel, cwd, isPS) {
  var cliQuoted = quoteCliPath(cliPath, isPS);
  var quote = isPS ? '"' : '"';
  var promptFileArg = quote + promptFilePath + quote;
  var cwdArg = quote + cwd + quote;
  return cliQuoted + ' run "Execute the prompt file instructions." --format json --dangerously-skip-permissions --dir ' + cwdArg + ' --file ' + promptFileArg;
}

// W071: Direct Relay PTY - spawn provider PTY for auto step with visible output
// Used by direct_visible_pty execution mode
function spawnDirectRelayPty(role, cwd, providerId, resolved, options) {
  options = options || {};
  var safeRole = normalizeRole(role);
  var existing = getSession(safeRole);
  var requestedCwd = cwd || (existing && existing.cwd) || process.cwd();

  // Case 1: existing PROVIDER_MODE or DIRECT_RELAY session with same provider still running
  if (existing && (existing.mode === 'PROVIDER_MODE' || existing.mode === 'DIRECT_RELAY')
      && existing.providerProcessRunning && existing.cliProviderId === providerId) {

    // Reset output buffer and watchdog for new step
    roleOutputBuffers[safeRole] = '';
    if (watchdogState[safeRole]) watchdogState[safeRole].lastOutputAt = Date.now();

    // Update auto-approval state for new step
    existing.autoApproval = createAutoApprovalState(
      cwd || existing.cwd, providerId,
      Object.assign({}, options, { autoApprovePermissionPrompts: options.autoApprovePermissionPrompts !== false }),
      existing.autoApproval
    );

    // Update step metadata
    existing.directRelayStepType = options.stepType || 'unknown';
    existing.stepDir = options.stepDir || '';
    existing.resultPath = options.resultPath || '';
    existing.autoApprovalTranscript = '';
    // 清理旧回调避免叠加——新 step 会注册自己的回调
    existing.onDataCallbacks = [];
    existing.onExitCallbacks = [];

    return existing;
  }

  // Case 2: existing session but different provider → kill and rebuild
  if (existing) {
    killSession(safeRole);
  }

  if (!pty) {
    throw new Error('node-pty unavailable');
  }

  var cols = options.cols || 90;
  var rows = options.rows || 28;
  var targetCwd = requestedCwd;

  if (!fs.existsSync(targetCwd)) {
    throw new Error('cwd does not exist: ' + targetCwd);
  }

  var finalArgs = [];
  for (var i = 0; i < resolved.args.length; i++) {
    var arg = resolved.args[i];
    if (arg === '{{CWD}}') {
      finalArgs.push(targetCwd);
    } else {
      finalArgs.push(arg);
    }
  }

  var ptyProcess = pty.spawn(resolved.execPath, finalArgs, {
    name: 'xterm-color',
    cols: cols,
    rows: rows,
    cwd: targetCwd,
    env: Object.assign({}, process.env, {
      TERM: 'xterm-256color',
      ROLE: safeRole.toUpperCase(),
      NO_COLOR: '0',
      FORCE_COLOR: '1',
      AGENTLOOPHUB_DIRECT_RELAY: '1',
      AGENTLOOPHUB_STEP_TYPE: options.stepType || 'unknown'
    })
  });

  var session = {
    role: safeRole,
    ptyProcess: ptyProcess,
    pid: ptyProcess.pid,
    shell: resolved.execPath,
    isPowerShell: false,
    cwd: targetCwd,
    cols: cols,
    rows: rows,
    startedAt: new Date().toISOString(),
    onDataCallbacks: [],
    onExitCallbacks: [],
    mode: 'DIRECT_RELAY',
    cliAvailable: true,
    cliPath: resolved.execPath,
    cliProviderId: providerId,
    cliReady: true,
    providerProcessRunning: true,
    directRelayStepType: options.stepType || 'unknown',
    stepDir: options.stepDir || '',
    resultPath: options.resultPath || '',
    combinedTranscript: '',
    autoApprovalTranscript: '',
    autoApproval: createAutoApprovalState(targetCwd, providerId, Object.assign({}, options, { autoApprovePermissionPrompts: options.autoApprovePermissionPrompts !== false }), null)
  };

  roleOutputBuffers[safeRole] = '';
  watchdogState[safeRole] = { restartCount: 0, lastOutputAt: Date.now(), lastRoundAt: 0, stuckFlags: 0 };

  ptyProcess.onData(function(data) {
    roleOutputBuffers[safeRole] += data;
    session.combinedTranscript += data;
    watchdogState[safeRole].lastOutputAt = Date.now();
    for (var i = 0; i < session.onDataCallbacks.length; i++) {
      try { session.onDataCallbacks[i](data); } catch (_) {}
    }
    handleAutoApprovalPrompt(safeRole, session, data);
    // Immediately delete .opencode-worktree-* files to prevent OpenWith dialogs
    try {
      var cwdEntries = fs.readdirSync(session.cwd, { withFileTypes: true });
      for (var ei = 0; ei < cwdEntries.length; ei++) {
        if (cwdEntries[ei].isFile() && cwdEntries[ei].name.indexOf('.opencode-worktree-') === 0) {
          fs.unlinkSync(path.join(session.cwd, cwdEntries[ei].name));
        }
      }
    } catch (_) {}
  });

  ptyProcess.onExit(function(result) {
    session.providerProcessRunning = false;
    session.cliReady = false;
    for (var i = 0; i < session.onExitCallbacks.length; i++) {
      try { session.onExitCallbacks[i](result); } catch (_) {}
    }
    sessions.delete(safeRole);
  });

  sessions.set(safeRole, session);
  return session;
}

function killSessionForDirectRelay(role) {
  var safeRole = normalizeRole(role);
  var session = sessions.get(safeRole);
  if (session && (session.mode === 'DIRECT_RELAY' || session.mode === 'PROVIDER_MODE')) {
    killSession(safeRole);
  }
}

function sendDirectRelayInstruction(role, instruction) {
  var session = getSession(role);
  if (!session || (session.mode !== 'DIRECT_RELAY' && session.mode !== 'PROVIDER_MODE')) {
    return { ok: false, error: 'no direct relay session for ' + role };
  }
  try {
    session.ptyProcess.write(instruction + '\r\n');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function getDirectRelayTranscript(role) {
  var session = getSession(role);
  if (!session || (session.mode !== 'DIRECT_RELAY' && session.mode !== 'PROVIDER_MODE')) return '';
  return session.combinedTranscript || '';
}

function isDirectRelayRunning(role) {
  var session = getSession(role);
  return !!(session && (session.mode === 'DIRECT_RELAY' || session.mode === 'PROVIDER_MODE') && session.providerProcessRunning);
}

function getAutoApprovalState(role) {
  var session = getSession(role);
  if (!session || !session.autoApproval) return null;
  return {
    enabled: Boolean(session.autoApproval.enabled),
    providerId: session.autoApproval.providerId || session.cliProviderId || '',
    stepType: session.autoApproval.stepType || '',
    stepDir: session.autoApproval.stepDir || '',
    resultPath: session.autoApproval.resultPath || '',
    sentCount: session.autoApproval.sentCount || 0,
    blockedCount: session.autoApproval.blockedCount || 0,
    totalSentCount: session.autoApproval.totalSentCount || 0,
    totalBlockedCount: session.autoApproval.totalBlockedCount || 0,
    lastDecision: session.autoApproval.lastDecision || null
  };
}

function getRoleOutputBuffer(role) {
  return roleOutputBuffers[role] || '';
}

function getRoleDeltaOutput(role) {
  var full = roleOutputBuffers[role] || '';
  var offset = roundStartOffsets[role] || 0;
  if (offset >= full.length) return '';
  return full.slice(offset);
}

function markRoundStart(role) {
  roundStartOffsets[role] = (roleOutputBuffers[role] || '').length;
}

function resetRoleOutputBuffer(role) {
  roleOutputBuffers[role] = '';
  roundStartOffsets[role] = 0;
}

function waitForRoleOutput(role, matcher, timeoutMs) {
  return new Promise(function(resolve) {
    var session = getSession(role);
    if (!session) { resolve({ ok: false, error: 'no session' }); return; }

    var startTime = Date.now();
    var maxWait = timeoutMs || 120000;
    var interval = 500;

    function check() {
      var buf = roleOutputBuffers[role] || '';
      if (matcher) {
        var matched = buf.indexOf(matcher) >= 0;
        if (matched) {
          resolve({ ok: true, output: buf, matched: true, elapsedMs: Date.now() - startTime });
          return;
        }
      }
      if (!isRunning(role)) {
        resolve({ ok: true, output: buf, exited: true, elapsedMs: Date.now() - startTime });
        return;
      }
      if (Date.now() - startTime >= maxWait) {
        resolve({ ok: false, output: buf, timeout: true, elapsedMs: Date.now() - startTime });
        return;
      }
      setTimeout(check, interval);
    }
    setTimeout(check, interval);
  });
}

// ---- Watchdog ----
function isWatchdogBlocked(role) {
  return watchdogState[role] && watchdogState[role].restartCount >= WATCHDOG_MAX_RESTARTS;
}

function getWatchdogState(role) {
  return watchdogState[role] || { restartCount: 0, lastOutputAt: 0, lastRoundAt: 0, stuckFlags: 0 };
}

function resetWatchdogState(role) {
  watchdogState[role] = { restartCount: 0, lastOutputAt: Date.now(), lastRoundAt: 0, stuckFlags: 0 };
}

function watchdogCheck(role) {
  var wd = watchdogState[role];
  if (!wd) return { ok: true, action: 'none' };

  if (wd.restartCount >= WATCHDOG_MAX_RESTARTS) {
    return { ok: false, action: 'BLOCKED', reason: 'max restarts (' + WATCHDOG_MAX_RESTARTS + ') reached' };
  }

  var now = Date.now();
  var session = getSession(role);
  if (!session) {
    return { ok: false, action: 'process_exit', reason: 'no session' };
  }

  if (now - wd.lastOutputAt > WATCHDOG_OUTPUT_TIMEOUT_MS) {
    wd.stuckFlags += 1;
    return { ok: false, action: 'output_timeout', reason: 'no output for ' + Math.floor((now - wd.lastOutputAt) / 1000) + 's' };
  }

  if (wd.lastRoundAt > 0 && now - wd.lastRoundAt > WATCHDOG_ROUND_TIMEOUT_MS) {
    wd.stuckFlags += 1;
    return { ok: false, action: 'round_timeout', reason: 'round not advancing for ' + Math.floor((now - wd.lastRoundAt) / 1000) + 's' };
  }

  return { ok: true, action: 'none' };
}

function watchdogRecover(role, promptText) {
  var wd = watchdogState[role];
  if (!wd) wd = { restartCount: 0, lastOutputAt: 0, lastRoundAt: 0, stuckFlags: 0 };

  if (wd.restartCount >= WATCHDOG_MAX_RESTARTS) {
    return { ok: false, blocked: true, reason: 'max restarts reached' };
  }

  var oldSession = getSession(role);
  var cwd = oldSession ? oldSession.cwd : process.cwd();
  var oldMode = oldSession ? oldSession.mode : 'SHELL_MODE';
  var oldProviderId = oldSession ? oldSession.cliProviderId : null;
  var shell = oldSession ? oldSession.shell : defaultShell.shell;
  var args = oldSession ? (oldSession.shellArgs || defaultShell.args) : defaultShell.args;

  killSession(role);
  wd.restartCount += 1;
  wd.lastOutputAt = Date.now();

  try {
    var newSession;
    // Restore provider session if the old one was running a CLI
    if ((oldMode === 'PROVIDER_MODE' || oldMode === 'DIRECT_RELAY') && oldProviderId) {
      var cliInfo = detectCli(oldProviderId);
      if (cliInfo && cliInfo.available) {
        var resolved = resolveProviderExecutable(oldProviderId, cliInfo.path);
        newSession = spawnProviderPty(role, cwd, oldProviderId, resolved, { cols: 90, rows: 28 });
      }
    }
    if (!newSession) {
      newSession = spawnSession(role, cwd, { shell: shell, shellArgs: args });
    }
    if (promptText) {
      sendInitCommands(role);
      setTimeout(function() {
        sendPromptToRolePTY(role, promptText, { roundId: 0, stageId: 'WATCHDOG_RECOVERY' });
      }, 1200);
    } else {
      sendInitCommands(role);
    }
    return { ok: true, role: role, pid: newSession.pid, restartCount: wd.restartCount };
  } catch (e) {
    return { ok: false, error: e.message, restartCount: wd.restartCount };
  }
}

module.exports = {
  ROLES: ROLES,
  PROVIDER_LAUNCH_STRATEGY: PROVIDER_LAUNCH_STRATEGY,
  spawnSession: spawnSession,
  spawnProviderPty: spawnProviderPty,
  spawnDirectRelayPty: spawnDirectRelayPty,
  sendDirectRelayInstruction: sendDirectRelayInstruction,
  getDirectRelayTranscript: getDirectRelayTranscript,
  isDirectRelayRunning: isDirectRelayRunning,
  getAutoApprovalState: getAutoApprovalState,
  createAutoApprovalStateForTest: createAutoApprovalState,
  detectAutoApprovalPromptForTest: detectAutoApprovalPrompt,
  extractLatestPermissionPromptBlockForTest: extractLatestPermissionPromptBlock,
  chooseAutoApprovalResponseForTest: chooseAutoApprovalResponse,
  handleAutoApprovalPromptForTest: handleAutoApprovalPrompt,
  ptyAutoApprovalLogPathForTest: ptyAutoApprovalLogPath,
  killSessionForDirectRelay: killSessionForDirectRelay,
  resolveProviderExecutable: resolveProviderExecutable,
  onData: onData,
  onExit: onExit,
  writeToSession: writeToSession,
  resizeSession: resizeSession,
  killSession: killSession,
  restartSession: restartSession,
  getSession: getSession,
  isRunning: isRunning,
  getAllSessions: getAllSessions,
  sendInitCommands: sendInitCommands,
  defaultShell: defaultShell,
  detectCli: detectCli,
  launchCliInSession: launchCliInSession,
  setCliInfo: setCliInfo,
  sendPromptToRolePTY: sendPromptToRolePTY,
  getRoleOutputBuffer: getRoleOutputBuffer,
  getRoleDeltaOutput: getRoleDeltaOutput,
  markRoundStart: markRoundStart,
  resetRoleOutputBuffer: resetRoleOutputBuffer,
  waitForRoleOutput: waitForRoleOutput,
  isWatchdogBlocked: isWatchdogBlocked,
  getWatchdogState: getWatchdogState,
  resetWatchdogState: resetWatchdogState,
  watchdogCheck: watchdogCheck,
  watchdogRecover: watchdogRecover
};
