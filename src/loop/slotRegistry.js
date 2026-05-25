// W072: Slot Registry - manages reviewer/worker/supervisor slots
// Each slot is a role container that can host any detected local CLI

var path = require('path');
var fs = require('fs');

var SLOT_IDS = ['reviewer', 'worker', 'supervisor'];

var defaultSlots = {
  reviewer: { slotId: 'reviewer', label: 'Reviewer', selectedCli: '', providerId: '', commandPath: '', mode: 'idle', activeStepId: '', canRunAutoStep: false, manualReady: false, lastError: '' },
  worker:   { slotId: 'worker',   label: 'Worker',   selectedCli: '', providerId: '', commandPath: '', mode: 'idle', activeStepId: '', canRunAutoStep: false, manualReady: false, lastError: '' },
  supervisor: { slotId: 'supervisor', label: 'Supervisor', selectedCli: '', providerId: '', commandPath: '', mode: 'idle', activeStepId: '', canRunAutoStep: false, manualReady: false, lastError: '' }
};

var slotState = JSON.parse(JSON.stringify(defaultSlots));

function getSlot(slotId) {
  return slotState[slotId] || null;
}

function getAllSlots() {
  return JSON.parse(JSON.stringify(slotState));
}

function setSlotCli(slotId, providerId, commandPath) {
  if (!SLOT_IDS.includes(slotId)) return { ok: false, error: 'invalid slotId: ' + slotId };
  slotState[slotId] = slotState[slotId] || JSON.parse(JSON.stringify(defaultSlots[slotId]));
  slotState[slotId].selectedCli = providerId || '';
  slotState[slotId].providerId = providerId || '';
  slotState[slotId].commandPath = commandPath || '';
  if (providerId) {
    slotState[slotId].manualReady = true;
    slotState[slotId].mode = 'idle';
  } else {
    slotState[slotId].manualReady = false;
    slotState[slotId].mode = 'idle';
  }
  return { ok: true, slot: slotState[slotId] };
}

function setSlotMode(slotId, mode) {
  if (!SLOT_IDS.includes(slotId)) return { ok: false };
  var validModes = ['idle', 'manual', 'auto_step', 'human_takeover'];
  if (!validModes.includes(mode)) return { ok: false, error: 'invalid mode' };
  if (slotState[slotId]) slotState[slotId].mode = mode;
  return { ok: true };
}

function setSlotStep(slotId, stepId) {
  if (!SLOT_IDS.includes(slotId)) return { ok: false };
  if (slotState[slotId]) slotState[slotId].activeStepId = stepId || '';
  return { ok: true };
}

function setSlotError(slotId, error) {
  if (!SLOT_IDS.includes(slotId)) return { ok: false };
  if (slotState[slotId]) slotState[slotId].lastError = error || '';
  return { ok: true };
}

function resetSlot(slotId) {
  if (!SLOT_IDS.includes(slotId)) return { ok: false };
  slotState[slotId] = JSON.parse(JSON.stringify(defaultSlots[slotId]));
  return { ok: true };
}

function resetAllSlots() {
  slotState = JSON.parse(JSON.stringify(defaultSlots));
  return { ok: true };
}

function isSupervisorOptional() {
  // W072: Supervisor is always optional. Loop runs with just reviewer + worker.
  return true;
}

function hasBothCoreSlots() {
  return !!(slotState.reviewer && slotState.reviewer.selectedCli && slotState.worker && slotState.worker.selectedCli);
}

function hasSupervisorCli() {
  return !!(slotState.supervisor && slotState.supervisor.selectedCli);
}

function getSlotStateSummary() {
  return {
    reviewer: slotState.reviewer,
    worker: slotState.worker,
    supervisor: slotState.supervisor,
    supervisorOptional: true,
    bothCoreSlotsReady: hasBothCoreSlots(),
    supervisorConnected: hasSupervisorCli()
  };
}

// W072: Legacy compatibility - map old role names to slot IDs
function legacyRoleToSlot(role) {
  switch (role) {
    case 'auditor': return 'reviewer';
    case 'builder': return 'worker';
    case 'supervisor': return 'supervisor';
    default: return role;
  }
}

function slotToLegacyRole(slotId) {
  switch (slotId) {
    case 'reviewer': return 'auditor';
    case 'worker': return 'builder';
    case 'supervisor': return 'supervisor';
    default: return slotId;
  }
}

module.exports = {
  SLOT_IDS,
  getSlot,
  getAllSlots,
  setSlotCli,
  setSlotMode,
  setSlotStep,
  setSlotError,
  resetSlot,
  resetAllSlots,
  isSupervisorOptional,
  hasBothCoreSlots,
  hasSupervisorCli,
  getSlotStateSummary,
  legacyRoleToSlot,
  slotToLegacyRole
};
