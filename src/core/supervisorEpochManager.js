// W081: Supervisor Epoch Manager
// Manages Supervisor periodic generation handoff
// Supervisor appears persistent but periodically cycles to a new CLI process

const fs = require('fs');
const path = require('path');
const mailboxStore = require('./mailboxStore');

function nowIso() { return new Date().toISOString(); }

// Default triggers
const DEFAULT_TRIGGERS = {
  maxRounds: 5,           // Handoff after every N rounds
  maxMinutes: 30,         // Handoff after N minutes
  maxTranscriptBytes: 500000, // Handoff when transcript exceeds this
  maxTokensEstimate: 50000    // Handoff when token estimate exceeds this
};

function createEpochManager(runDir, options = {}) {
  const triggers = Object.assign({}, DEFAULT_TRIGGERS, options.triggers || {});
  let currentEpoch = options.startEpoch || 1;
  let epochStartTime = nowIso();
  let roundsInEpoch = 0;
  let transcriptBytesInEpoch = 0;

  return {
    getCurrentEpoch() { return currentEpoch; },
    getRoundsInEpoch() { return roundsInEpoch; },
    getEpochStartTime() { return epochStartTime; },

    incrementRound() {
      roundsInEpoch++;
    },

    addTranscriptBytes(bytes) {
      transcriptBytesInEpoch += bytes;
    },

    shouldHandoff() {
      const elapsedMinutes = (Date.now() - new Date(epochStartTime).getTime()) / 60000;
      return roundsInEpoch >= triggers.maxRounds ||
             elapsedMinutes >= triggers.maxMinutes ||
             transcriptBytesInEpoch >= triggers.maxTranscriptBytes;
    },

    // ---- Epoch creation ----
    createEpoch(epochNum) {
      const { epochDir, epochName } = mailboxStore.ensureEpochDir(runDir, epochNum);
      return { epochDir, epochName, epochNum };
    },

    // ---- Handoff ----
    performHandoff(reason = 'scheduled_cycle') {
      const handoff = {
        type: 'supervisor_handoff',
        fromEpoch: currentEpoch,
        toEpoch: currentEpoch + 1,
        reason,
        roundsCompleted: roundsInEpoch,
        epochStartedAt: epochStartTime,
        epochEndedAt: nowIso(),
        finalDecision: '',
        summary: 'Supervisor epoch ' + currentEpoch + ' handoff to epoch ' + (currentEpoch + 1),
        markdown: '# Supervisor Epoch Handoff\n\n' +
          '- From Epoch: ' + currentEpoch + '\n' +
          '- To Epoch: ' + (currentEpoch + 1) + '\n' +
          '- Rounds Completed: ' + roundsInEpoch + '\n' +
          '- Reason: ' + reason + '\n' +
          '- Epoch Started: ' + epochStartTime + '\n' +
          '- Epoch Ended: ' + (new Date().toISOString()) + '\n',
        runDir,
        currentRound: roundsInEpoch,
        handoffReason: reason
      };

      const epochDir = mailboxStore.writeHandoff(runDir, currentEpoch, handoff);

      // Advance to next epoch
      currentEpoch++;
      roundsInEpoch = 0;
      epochStartTime = nowIso();
      transcriptBytesInEpoch = 0;

      return { handoff, epochDir, newEpoch: currentEpoch };
    },

    // ---- Takeover acknowledgment ----
    validateTakeoverAck(ack) {
      if (!ack || ack.type !== 'supervisor_takeover_ack') {
        return { valid: false, reason: 'Invalid takeover acknowledgment type' };
      }
      if (!ack.ready) {
        return { valid: false, reason: 'New supervisor not ready' };
      }
      if (ack.understoodGoal !== true) {
        return { valid: false, reason: 'Goal not understood by new supervisor' };
      }
      if (ack.willNotRepeatCompletedRounds !== true) {
        return { valid: false, reason: 'New supervisor may repeat completed rounds' };
      }
      if (!ack.runDir) {
        return { valid: false, reason: 'Missing runDir in takeover ack' };
      }
      return { valid: true };
    },

    writeTakeoverAck(ack) {
      return mailboxStore.writeTakeoverAck(runDir, currentEpoch, ack);
    },

    readCurrentHandoff() {
      return mailboxStore.readHandoff(runDir, currentEpoch - 1);
    },

    readCurrentTakeoverAck() {
      return mailboxStore.readTakeoverAck(runDir, currentEpoch);
    }
  };
}

// ---- Epoch state tracking (persisted) ----
function writeEpochState(runDir, state) {
  const p = path.join(runDir, 'supervisor_epochs', 'epoch_state.json');
  try {
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(p, JSON.stringify(state, null, 2) + '\n', 'utf8');
  } catch (_) {}
}

function readEpochState(runDir) {
  const p = path.join(runDir, 'supervisor_epochs', 'epoch_state.json');
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return { currentEpoch: 1, roundsInEpoch: 0 };
  }
}

module.exports = {
  createEpochManager,
  writeEpochState,
  readEpochState,
  DEFAULT_TRIGGERS,
  nowIso
};
