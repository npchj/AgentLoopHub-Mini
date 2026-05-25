const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }
function getStatePath(ws) { return path.join(ws || path.join(process.cwd(), 'workspace'), 'w052_autoloop_state.json'); }

var defaultState = {
  stage: 'W052', maxRounds: 3, currentRound: 0, currentRole: 'builder',
  loopStatus: 'idle', consecutiveFailures: 0, maxConsecutiveFailures: 3,
  retryLimit: 2, pauseRequested: false, stopRequested: false,
  rounds: {}, updatedAt: ''
};

function getDefaultState() { return JSON.parse(JSON.stringify(defaultState)); }

function readState(ws) {
  var p = getStatePath(ws);
  try {
    var raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    var def = getDefaultState();
    for (var k in def) {
      if (k === 'rounds') {
        if (raw.rounds && typeof raw.rounds === 'object') def.rounds = raw.rounds;
      } else if (raw[k] !== undefined) {
        def[k] = raw[k];
      }
    }
    return def;
  }
  catch (_) { return getDefaultState(); }
}

function writeState(state, ws) {
  var p = getStatePath(ws);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  state.updatedAt = nowIso();
  fs.writeFileSync(p, JSON.stringify(state, null, 2), 'utf8');
}

function startLoop(ws) {
  var s = readState(ws);
  if (s.loopStatus === 'running') return s;
  s.loopStatus = 'running';
  s.currentRound = s.currentRound || 1;
  s.currentRole = s.currentRole || 'builder';
  s.pauseRequested = false;
  s.stopRequested = false;
  writeState(s, ws);
  return s;
}

function pauseLoop(ws) {
  var s = readState(ws);
  s.pauseRequested = true;
  s.loopStatus = 'paused';
  writeState(s, ws);
  return s;
}

function resumeLoop(ws) {
  var s = readState(ws);
  s.loopStatus = 'running';
  s.pauseRequested = false;
  writeState(s, ws);
  return s;
}

function stopLoop(ws) {
  var s = readState(ws);
  s.stopRequested = true;
  s.loopStatus = 'stopped';
  writeState(s, ws);
  return s;
}

function ensureRound(state, roundId) {
  if (!state.rounds) state.rounds = {};
  if (!state.rounds[roundId]) {
    state.rounds[roundId] = { roundId: roundId, builder: { status: 'pending', sentinelFound: false }, auditor: { status: 'pending', sentinelFound: false }, supervisor: { status: 'pending', decision: '' }, attempts: 0, startedAt: nowIso() };
  }
  return state;
}

function markRoleCompleted(state, roundId, role, sentinel) {
  if (!state.rounds || !state.rounds[roundId]) ensureRound(state, roundId);
  state.rounds[roundId][role].status = 'completed';
  state.rounds[roundId][role].sentinelFound = true;
  state.rounds[roundId][role].sentinel = sentinel;
  state.rounds[roundId][role].completedAt = nowIso();
  state.consecutiveFailures = 0;
  return state;
}

function markRoleFailed(state, roundId, role, reason) {
  if (!state.rounds || !state.rounds[roundId]) ensureRound(state, roundId);
  state.rounds[roundId][role].status = 'failed';
  state.rounds[roundId][role].reason = reason;
  state.rounds[roundId][role].failedAt = nowIso();
  state.rounds[roundId][role].retries = (state.rounds[roundId][role].retries || 0) + 1;
  state.consecutiveFailures++;
  return state;
}

function canRetry(state, roundId, role) {
  var round = state.rounds && state.rounds[roundId];
  if (!round) return state.consecutiveFailures < state.maxConsecutiveFailures;
  var r = round[role];
  if (!r) return true;
  var retries = r.retries || 0;
  return retries < state.retryLimit && state.consecutiveFailures < state.maxConsecutiveFailures;
}

function getNextRole(state) {
  if (!state.rounds) state.rounds = {};
  var rid = state.currentRound || 1;
  var round = state.rounds[rid];
  if (!round || !round.builder) return 'builder';
  if (round.builder.status !== 'completed') return 'builder';
  if (!round.auditor || round.auditor.status !== 'completed') return 'auditor';
  if (!round.supervisor || round.supervisor.status !== 'completed') return 'supervisor';
  return null;
}

function advanceRound(state) {
  var round = state.rounds && state.rounds[state.currentRound];
  if (round && round.builder.status === 'completed' && round.auditor.status === 'completed' && round.supervisor.status === 'completed') {
    if (state.currentRound >= state.maxRounds) {
      state.loopStatus = 'completed';
      state.currentRole = 'done';
      return state;
    }
    state.currentRound++;
    state.currentRole = 'builder';
    return state;
  }
  state.currentRole = getNextRole(state) || state.currentRole;
  return state;
}

function isRoundComplete(state, roundId) {
  var r = state.rounds[roundId];
  return r && r.builder.status === 'completed' && r.auditor.status === 'completed' && r.supervisor.status === 'completed';
}

function isBlockedRedline(actionId) {
  var redlines = ['modify_global_config', 'paid_action', 'delete_important_external_file'];
  return redlines.indexOf(actionId) !== -1;
}

function evaluateAutoRecovery(state, roundId, role, errorCode) {
  var recoveryActions = {
    'SESSION_NOT_FOUND': { action: 'reinit_session', auto: true },
    'CWD_MISMATCH': { action: 'fix_cwd', auto: true },
    'PROVIDER_STALE': { action: 'refresh_registry', auto: true },
    'TRANSIENT_LAUNCH_ERROR': { action: 'retry_launch', auto: true },
    'ANSI_SPLIT_DETECTED': { action: 'normalize_and_retry', auto: true },
    'TIMEOUT_NO_SENTINEL': { action: 'retry_with_extended_timeout', auto: true }
  };
  var recovery = recoveryActions[errorCode];
  if (recovery && recovery.auto && canRetry(state, roundId, role)) {
    return { autoRecovered: true, action: recovery.action, retryAllowed: true };
  }
  return { autoRecovered: false, action: 'none', retryAllowed: false, requireHuman: isBlockedRedline(errorCode) };
}

module.exports = {
  getDefaultState, readState, writeState, getStatePath,
  startLoop, pauseLoop, resumeLoop, stopLoop,
  ensureRound, markRoleCompleted, markRoleFailed,
  canRetry, getNextRole, advanceRound, isRoundComplete,
  isBlockedRedline, evaluateAutoRecovery, nowIso
};
