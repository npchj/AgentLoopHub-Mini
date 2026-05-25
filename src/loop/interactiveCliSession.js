const crypto = require('crypto');
const { exec, spawn } = require('child_process');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text||'')).digest('hex').slice(0,16); }

const sessions = new Map();

const SENSITIVE_PATTERNS = [
  /api[_\s-]?key\s*[=:]\s*\S+/gi,
  /token\s*[=:]\s*\S+/gi,
  /secret\s*[=:]\s*\S+/gi,
  /password\s*[=:]\s*\S+/gi,
  /credential\s*[=:]\s*\S+/gi,
  /[A-Za-z0-9+/]{40,}={0,2}/g,
  /sk-[A-Za-z0-9]{20,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
];

const PATH_PATTERN = /[A-Z]:\\[^\s"',;]+/gi;

function redactOutput(text) {
  let s = String(text || '');
  for (const p of SENSITIVE_PATTERNS) {
    s = s.replace(p, '[REDACTED]');
  }
  s = s.replace(PATH_PATTERN, (m) => {
    const lower = m.toLowerCase();
    if (lower.includes('appdata') || lower.includes('npm') || lower.includes('users')) return '[REDACTED_PATH]';
    return m;
  });
  return s;
}

function truncateOutput(text, maxLen) {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen).trimEnd() + '\n[truncated at ' + maxLen + ' bytes]';
}

function createSession(options = {}) {
  const id = 'ics-' + nowIso().replace(/[:.]/g, '-') + '-' + Math.random().toString(36).slice(2,8);
  const session = {
    sessionId: id,
    provider: options.provider || 'mock',
    role: options.role || 'builder',
    scope: options.scope || 'one-round',
    launchStrategy: options.launchStrategy || 'mock',
    launchAdapter: options.launchAdapter || 'none',
    resolvedProvider: options.resolvedProvider || null,
    ttlMs: options.ttlMs || 90000,
    outputLimitBytes: options.outputLimitBytes || 2000,
    redactionEnabled: options.redactionEnabled !== false,
    transcriptPersistence: false,
    status: 'created',
    pid: null,
    exitCode: null,
    stdoutSnippets: [],
    stderrSnippets: [],
    maxSnippets: options.maxSnippets || 20,
    createdAt: nowIso(),
    startedAt: '',
    stoppedAt: '',
    stopReason: '',
    inputSent: false,
    inputRejectedAfterClose: false,
    timeoutTriggered: false,
    killed: false,
    gracefulStopAttempted: false,
    forceKillUsed: false,
    activeProcessRemaining: false,
    childProcess: null,
    timeoutHandle: null
  };
  sessions.set(id, session);
  return session;
}

function getSession(sessionId) {
  return sessions.get(sessionId) || null;
}

function getStatus(sessionId) {
  const s = sessions.get(sessionId);
  if (!s) return { found: false, status: 'not_found' };
  return {
    found: true,
    sessionId: s.sessionId,
    status: s.status,
    pid: s.pid,
    exitCode: s.exitCode,
    timeoutTriggered: s.timeoutTriggered,
    killed: s.killed,
    activeProcessRemaining: s.activeProcessRemaining,
    inputSent: s.inputSent,
    inputRejectedAfterClose: s.inputRejectedAfterClose,
    snippetsCount: (s.stdoutSnippets||[]).length + (s.stderrSnippets||[]).length,
    createdAt: s.createdAt,
    startedAt: s.startedAt,
    stoppedAt: s.stoppedAt
  };
}

function startSession(sessionId, spawnOptions) {
  const s = sessions.get(sessionId);
  if (!s) return { ok: false, reason: 'SESSION_NOT_FOUND' };
  if (s.status !== 'created') return { ok: false, reason: 'ALREADY_STARTED_OR_CLOSED' };

  return new Promise(resolve => {
    try {
      const child = spawn(spawnOptions.executable, spawnOptions.args || [], {
        ...spawnOptions.options,
        stdio: ['pipe', 'pipe', 'pipe']
      });

      s.childProcess = child;
      s.pid = child.pid;
      s.status = 'running';
      s.startedAt = nowIso();
      s.activeProcessRemaining = true;

      child.stdout.on('data', data => {
        const raw = data.toString();
        const text = s.redactionEnabled ? redactOutput(raw) : raw;
        const snippet = truncateOutput(text, s.outputLimitBytes);
        if (s.stdoutSnippets.length < s.maxSnippets) {
          s.stdoutSnippets.push({ time: nowIso(), text: snippet });
        }
      });

      child.stderr.on('data', data => {
        const raw = data.toString();
        const text = s.redactionEnabled ? redactOutput(raw) : raw;
        const snippet = truncateOutput(text, s.outputLimitBytes);
        if (s.stderrSnippets.length < s.maxSnippets) {
          s.stderrSnippets.push({ time: nowIso(), text: snippet });
        }
      });

      child.on('error', err => {
        s.status = 'error';
        s.exitCode = -1;
        s.stoppedAt = nowIso();
        s.stopReason = 'PROCESS_ERROR: ' + (err.message || '').slice(0, 200);
        s.activeProcessRemaining = false;
        clearTimeout(s.timeoutHandle);
      });

      child.on('close', (code, signal) => {
        s.status = code === 0 ? 'exited' : 'exited_nonzero';
        s.exitCode = code;
        s.stoppedAt = nowIso();
        s.stopReason = signal ? 'SIGNAL: ' + signal : 'EXIT_CODE: ' + code;
        s.activeProcessRemaining = false;
        clearTimeout(s.timeoutHandle);
        s.childProcess = null;
      });

      if (s.ttlMs > 0) {
        s.timeoutHandle = setTimeout(() => {
          if (s.childProcess && s.status === 'running') {
            s.timeoutTriggered = true;
            s.status = 'timed_out';
            s.stopReason = 'TIMEOUT_' + s.ttlMs + 'ms';
            stopSession(sessionId, 'timeout');
          }
        }, s.ttlMs);
      }

      resolve({ ok: true, pid: child.pid });
    } catch (err) {
      s.status = 'error';
      s.exitCode = -1;
      s.stoppedAt = nowIso();
      s.stopReason = 'SPAWN_ERROR: ' + (err.message || '').slice(0, 200);
      s.activeProcessRemaining = false;
      resolve({ ok: false, reason: s.stopReason });
    }
  });
}

function sendInput(sessionId, text) {
  const s = sessions.get(sessionId);
  if (!s) return { ok: false, reason: 'SESSION_NOT_FOUND' };
  if (s.status === 'timed_out' || s.status === 'exited' || s.status === 'exited_nonzero' || s.status === 'killed' || s.status === 'error' || s.status === 'closed') {
    s.inputRejectedAfterClose = true;
    return { ok: false, reason: 'SESSION_CLOSED_OR_STOPPED' };
  }
  if (s.status !== 'running' && s.status !== 'created') {
    return { ok: false, reason: 'SESSION_NOT_ACTIVE' };
  }
  if (!s.childProcess || !s.childProcess.stdin) {
    return { ok: false, reason: 'NO_STDIN' };
  }

  try {
    s.childProcess.stdin.write(String(text));
    s.inputSent = true;
    return { ok: true, bytesWritten: String(text).length };
  } catch (err) {
    return { ok: false, reason: 'STDIN_WRITE_ERROR: ' + (err.message || '').slice(0, 100) };
  }
}

function stopSession(sessionId, reason) {
  const s = sessions.get(sessionId);
  if (!s) return { ok: false, reason: 'SESSION_NOT_FOUND' };

  if (s.childProcess) {
    // Graceful stop: close stdin, then try SIGTERM
    try {
      if (s.childProcess.stdin && !s.childProcess.stdin.destroyed) {
        s.childProcess.stdin.end();
      }
    } catch (e) {}

    s.gracefulStopAttempted = true;

    // Force kill after short grace period
    const forceKillTimer = setTimeout(() => {
      if (s.childProcess && s.activeProcessRemaining) {
        try {
          s.childProcess.kill('SIGTERM');
          s.forceKillUsed = true;
        } catch (e) {}
      }
    }, 2000);

    // Also check if process exits on its own
    if (s.childProcess.exitCode === null) {
      try {
        s.childProcess.kill('SIGKILL');
        s.forceKillUsed = true;
      } catch (e) {}
    }

    clearTimeout(forceKillTimer);
    s.childProcess = null;
  }

  if (s.timeoutHandle) {
    clearTimeout(s.timeoutHandle);
    s.timeoutHandle = null;
  }

  s.status = s.timeoutTriggered ? 'timed_out' : (s.killed ? 'killed' : 'closed');
  s.stoppedAt = nowIso();
  s.stopReason = reason || s.stopReason || 'STOPPED';
  s.activeProcessRemaining = false;

  return { ok: true, status: s.status };
}

function buildSafeLedgerEntry(session) {
  if (!session) return null;
  return {
    sessionId: session.sessionId.slice(0, 16),
    provider: session.provider,
    role: session.role,
    scope: session.scope,
    status: session.status,
    pid: session.pid,
    exitCode: session.exitCode,
    timeoutTriggered: session.timeoutTriggered,
    killed: session.killed,
    activeProcessRemaining: session.activeProcessRemaining,
    inputSent: session.inputSent,
    inputRejectedAfterClose: session.inputRejectedAfterClose,
    stdoutSnippetsCount: (session.stdoutSnippets||[]).length,
    stderrSnippetsCount: (session.stderrSnippets||[]).length,
    fullTranscriptStored: session.transcriptPersistence,
    createdAt: session.createdAt,
    startedAt: session.startedAt,
    stoppedAt: session.stoppedAt,
    stopReason: (session.stopReason || '').slice(0, 200)
  };
}

function assertNoFullTranscript(sessionId) {
  const s = sessions.get(sessionId);
  if (!s) return { transcriptStored: false, reason: 'NO_SESSION' };
  return {
    transcriptStored: s.transcriptPersistence,
    snippetsCount: (s.stdoutSnippets||[]).length + (s.stderrSnippets||[]).length,
    snippetMaxLen: s.outputLimitBytes,
    fullTranscriptNeverStored: !s.transcriptPersistence
  };
}

module.exports = {
  createSession, getSession, getStatus,
  startSession, sendInput, stopSession,
  redactOutput, truncateOutput,
  buildSafeLedgerEntry, assertNoFullTranscript
};
