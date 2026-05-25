// W081: Slot Runtime - Unified PTY launcher for Supervisor/Worker/Reviewer
// Encapsulates node-pty spawn, transcript capture, result waiting, timeout/stop

const path = require('path');
const fs = require('fs');
const ptyManager = require('../../electron/ptyManager');
const mailboxStore = require('./mailboxStore');

let pty;
try {
  pty = require('node-pty');
} catch (_) {
  console.warn('[slotRuntime] node-pty unavailable');
}

function nowIso() { return new Date().toISOString(); }

function appRootDir() {
  try {
    const { app } = require('electron');
    return app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..', '..');
  } catch (_) {
    return process.cwd();
  }
}

// ---- Slot types ----
const SLOT_TYPES = {
  supervisor: { id: 'supervisor', label: 'Supervisor' },
  worker: { id: 'worker', label: 'Worker' },
  reviewer: { id: 'reviewer', label: 'Reviewer' }
};

// ---- Active sessions ----
const activeSessions = new Map();

function createSession(slotId, options = {}) {
  const session = {
    slotId,
    label: (SLOT_TYPES[slotId] || {}).label || slotId,
    process: null,
    pid: null,
    transcript: '',
    roundTranscript: '',
    status: 'IDLE',
    startedAt: null,
    provider: options.provider || 'mock',
    stepDir: options.stepDir || '',
    resultCheckTimer: null,
    maxWaitMs: options.maxWaitMs || 300000,
    pollIntervalMs: options.pollIntervalMs || 2000,
    onData: options.onData || null,
    onExit: options.onExit || null
  };
  activeSessions.set(slotId, session);
  return session;
}

function getSession(slotId) {
  return activeSessions.get(slotId);
}

function removeSession(slotId) {
  const session = activeSessions.get(slotId);
  if (session) {
    stopSession(session);
    activeSessions.delete(slotId);
  }
}

function stopSession(session) {
  if (session.resultCheckTimer) {
    clearInterval(session.resultCheckTimer);
    session.resultCheckTimer = null;
  }
  if (session.process) {
    try {
      session.process.kill();
    } catch (_) {}
    session.process = null;
    session.pid = null;
  }
  session.status = 'STOPPED';
}

// ---- Spawn PTY for a slot ----
function spawnSlotPty(slotId, options = {}) {
  const session = createSession(slotId, options);

  if (!pty) {
    session.status = 'ERROR';
    return { ok: false, error: 'node-pty unavailable', slotId };
  }

  const cwd = options.cwd || appRootDir();
  const providerId = options.provider || 'mock';
  const cols = options.cols || 90;
  const rows = options.rows || 28;

  try {
    let child;

    if (providerId === 'mock' || !ptyManager.detectCli) {
      // Shell mode
      const shell = process.platform === 'win32' ? 'powershell.exe' : 'bash';
      const shellArgs = process.platform === 'win32'
        ? ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', options.command || 'echo "mock slot ready"']
        : ['-lc', options.command || 'echo "mock slot ready"'];

      child = pty.spawn(shell, shellArgs, {
        name: 'xterm-color',
        cols,
        rows,
        cwd,
        env: process.env
      });
    } else {
      // Real provider mode via ptyManager
      const cliInfo = ptyManager.detectCli(providerId);
      if (cliInfo && cliInfo.available) {
        const resolved = ptyManager.resolveProviderExecutable(providerId, cliInfo.path);
        if (resolved && resolved.execPath) {
          child = pty.spawn(resolved.execPath, resolved.args || [], {
            name: 'xterm-color',
            cols,
            rows,
            cwd,
            env: process.env
          });
        } else {
          // Fallback to shell mode
          child = pty.spawn(process.platform === 'win32' ? 'powershell.exe' : 'bash',
            process.platform === 'win32'
              ? ['-NoLogo', '-NoProfile', '-Command', options.command || 'echo "fallback slot"']
              : ['-lc', options.command || 'echo "fallback slot"'],
            { name: 'xterm-color', cols, rows, cwd, env: process.env });
        }
      } else {
        child = pty.spawn(process.platform === 'win32' ? 'powershell.exe' : 'bash',
          process.platform === 'win32'
            ? ['-NoLogo', '-NoProfile', '-Command', options.command || 'echo "slot ready"']
            : ['-lc', options.command || 'echo "slot ready"'],
          { name: 'xterm-color', cols, rows, cwd, env: process.env });
      }
    }

    session.process = child;
    session.pid = child.pid;
    session.status = 'RUNNING';
    session.startedAt = nowIso();

    // Capture transcript
    child.onData((data) => {
      session.transcript += data;
      session.roundTranscript += data;
      if (options.onData) {
        try { options.onData(data, slotId); } catch (_) {}
      }
    });

    child.onExit(({ exitCode, signal }) => {
      session.status = exitCode === 0 ? 'COMPLETED' : 'EXITED_WITH_ERROR';
      session.exitCode = exitCode;
      session.transcript += `\r\n[${slotId} exited with code ${exitCode}]\r\n`;
      if (session.resultCheckTimer) {
        clearInterval(session.resultCheckTimer);
        session.resultCheckTimer = null;
      }
      if (options.onExit) {
        try { options.onExit({ exitCode, signal }, slotId); } catch (_) {}
      }
    });

    return { ok: true, pid: child.pid, slotId, session };
  } catch (e) {
    session.status = 'ERROR';
    return { ok: false, error: e.message, slotId };
  }
}

// ---- Send input to a slot PTY ----
function sendToSlot(slotId, text) {
  const session = activeSessions.get(slotId);
  if (!session || !session.process) return false;
  try {
    session.process.write(text);
    return true;
  } catch (_) {
    return false;
  }
}

// ---- Wait for result.json to appear in stepDir ----
function waitForResult(slotId, stepDir, timeoutMs = 300000, pollMs = 2000) {
  return new Promise((resolve) => {
    const session = activeSessions.get(slotId);
    if (!session) return resolve({ found: false, reason: 'No session', slotId });

    const startTime = Date.now();
    const resultPath = path.join(stepDir, 'result.json');

    function check() {
      const elapsed = Date.now() - startTime;
      if (elapsed > timeoutMs) {
        session.status = 'TIMEOUT';
        resolve({ found: false, reason: 'Timeout after ' + timeoutMs + 'ms', slotId, elapsed });
        return;
      }

      if (fs.existsSync(resultPath)) {
        try {
          const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
          session.status = 'RESULT_READY';
          resolve({ found: true, result, path: resultPath, slotId, elapsed });
        } catch (e) {
          session.status = 'RESULT_PARSE_ERROR';
          resolve({ found: true, parseError: e.message, path: resultPath, slotId, elapsed });
        }
        return;
      }

      session.resultCheckTimer = setTimeout(check, pollMs);
    }

    session.resultCheckTimer = setTimeout(check, pollMs);
  });
}

// ---- Write slot transcript to disk ----
function flushTranscript(slotId, stepDir) {
  const session = activeSessions.get(slotId);
  if (!session) return null;
  const transcriptPath = path.join(stepDir, 'transcript.txt');
  try {
    const dir = path.dirname(transcriptPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(transcriptPath, session.roundTranscript + '\n', 'utf8');
    return transcriptPath;
  } catch (e) {
    return null;
  }
}

// ---- Reset round transcript ----
function resetRoundTranscript(slotId) {
  const session = activeSessions.get(slotId);
  if (session) session.roundTranscript = '';
}

module.exports = {
  SLOT_TYPES,
  createSession,
  getSession,
  removeSession,
  stopSession,
  spawnSlotPty,
  sendToSlot,
  waitForResult,
  flushTranscript,
  resetRoundTranscript,
  appRootDir,
  nowIso
};
