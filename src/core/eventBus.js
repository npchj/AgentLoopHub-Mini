// W081: Event Bus - Unified events and state synchronization
// Replaces scattered state management with centralized event dispatch

const stateManager = require('../state/stateManager');
const uiEventLog = require('../loop/uiEventLog');

const VALID_STATUSES = [
  'IDLE', 'RUNNING', 'WAITING_RESULT', 'REVIEWING',
  'SUPERVISOR_HANDOFF', 'FINISHED', 'BLOCKED',
  'HUMAN_REQUIRED', 'ERROR', 'CLEANUP_PREVIEW',
  'CLEANUP_APPLYING'
];

const ALLOWED_TRANSITIONS = {
  IDLE: ['RUNNING', 'CLEANUP_PREVIEW', 'ERROR'],
  RUNNING: ['WAITING_RESULT', 'BLOCKED', 'ERROR', 'PAUSED'],
  WAITING_RESULT: ['REVIEWING', 'RUNNING', 'BLOCKED', 'ERROR', 'FINISHED'],
  REVIEWING: ['RUNNING', 'WAITING_RESULT', 'FINISHED', 'BLOCKED', 'ERROR'],
  SUPERVISOR_HANDOFF: ['RUNNING', 'ERROR'],
  FINISHED: ['IDLE', 'CLEANUP_PREVIEW'],
  BLOCKED: ['RUNNING', 'IDLE', 'HUMAN_REQUIRED', 'ERROR'],
  HUMAN_REQUIRED: ['RUNNING', 'IDLE', 'BLOCKED'],
  ERROR: ['IDLE'],
  CLEANUP_PREVIEW: ['IDLE', 'CLEANUP_APPLYING'],
  CLEANUP_APPLYING: ['IDLE', 'ERROR'],
  PAUSED: ['RUNNING', 'IDLE', 'ERROR']
};

function nowIso() { return new Date().toISOString(); }

function createEventBus() {
  const listeners = {};
  let currentStatus = 'IDLE';
  let currentProgress = 0;
  let indeterminate = false;

  const bus = {
    on(event, fn) {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(fn);
    },

    emit(event, data = {}) {
      const payload = Object.assign({
        timestamp: nowIso(),
        event,
        status: currentStatus,
        progress: currentProgress,
        indeterminate
      }, data);

      // Update stateManager
      try {
        const state = stateManager.readState();
        if (payload.status) {
          state.status = payload.status;
          state.loopStatus = payload.status.toLowerCase();
          if (state.loopState) state.loopState.status = payload.status;
          if (state.displayedLoopState) state.displayedLoopState.status = payload.status;
        }
        if (payload.progress !== undefined) {
          state.progress_percent = payload.progress;
          if (state.loopState) state.loopState.progress = payload.progress;
          if (state.displayedLoopState) state.displayedLoopState.progress = payload.progress;
        }
        if (payload.round !== undefined) {
          state.round_id = payload.round;
          state.currentRound = payload.round;
          if (state.loopState) state.loopState.currentRound = payload.round;
          if (state.displayedLoopState) state.displayedLoopState.currentRound = payload.round;
        }
        if (payload.phase) {
          state.currentPhase = payload.phase;
          if (state.loopState) state.loopState.currentPhase = payload.phase;
          if (state.displayedLoopState) state.displayedLoopState.currentPhase = payload.phase;
        }
        stateManager.writeState(state);
      } catch (_) {}

      // Log to uiEventLog
      try {
        uiEventLog.log({
          level: payload.level || 'info',
          eventType: event,
          source: 'eventBus',
          message: payload.message || event,
          data: payload
        });
      } catch (_) {}

      // Notify listeners
      const fns = listeners[event] || [];
      fns.forEach(fn => { try { fn(payload); } catch (_) {} });

      return payload;
    },

    setStatus(newStatus, reason = '') {
      if (VALID_STATUSES.includes(newStatus)) {
        const prevStatus = currentStatus;
        const allowed = ALLOWED_TRANSITIONS[prevStatus] || [];
        if (allowed.includes(newStatus) || newStatus === prevStatus) {
          currentStatus = newStatus;
        } else {
          // Allow forced transitions for ERROR and IDLE
          if (newStatus === 'ERROR' || newStatus === 'IDLE') {
            currentStatus = newStatus;
          }
        }
      }

      // Update progress based on status
      switch (currentStatus) {
        case 'IDLE': currentProgress = 0; indeterminate = false; break;
        case 'FINISHED': currentProgress = 100; indeterminate = false; break;
        case 'BLOCKED': case 'HUMAN_REQUIRED': case 'ERROR':
          indeterminate = false; break;
        case 'CLEANUP_PREVIEW': case 'CLEANUP_APPLYING':
          indeterminate = true; currentProgress = 0; break;
        case 'RUNNING': case 'WAITING_RESULT': case 'REVIEWING':
        case 'SUPERVISOR_HANDOFF':
          indeterminate = true; break;
      }

      return bus.emit('status:changed', {
        prevStatus,
        status: currentStatus,
        progress: currentProgress,
        indeterminate,
        reason
      });
    },

    setProgress(pct, isIndeterminate = false) {
      if (typeof pct === 'number' && pct >= 0 && pct <= 100) {
        currentProgress = pct;
      }
      indeterminate = isIndeterminate;
      return bus.emit('progress:updated', {
        progress: currentProgress,
        indeterminate
      });
    },

    setRound(round, phase = '') {
      return bus.emit('round:updated', { round, phase });
    },

    setError(error) {
      bus.setStatus('ERROR', error.message || error);
      return bus.emit('error', { error: error.message || error });
    },

    getState() {
      return {
        status: currentStatus,
        progress: currentProgress,
        indeterminate
      };
    }
  };

  return bus;
}

// Singleton
let _instance = null;
function getEventBus() {
  if (!_instance) _instance = createEventBus();
  return _instance;
}

module.exports = {
  createEventBus,
  getEventBus,
  VALID_STATUSES,
  ALLOWED_TRANSITIONS
};
