// W081: Mailbox Store - Enhanced file evidence layer
// Replaces legacy fileMailboxLoop as primary evidence/protocol/recovery layer
// Supervisor does NOT use this as main brain - it's the evidence archive

const fs = require('fs');
const path = require('path');
const fileMailboxLoop = require('../loop/fileMailboxLoop');

function nowIso() { return new Date().toISOString(); }

function shortId() {
  return Math.random().toString(36).slice(2, 8);
}

// ---- Run Directory Management ----

function createRunDir(targetDir) {
  return fileMailboxLoop.createRunDir(targetDir);
}

function getRunRoot(targetDir) {
  return path.join(targetDir, '.agentloophub', 'runs');
}

function getLatestRunDir(targetDir) {
  const root = getRunRoot(targetDir);
  if (!fs.existsSync(root)) return null;
  const dirs = fs.readdirSync(root).filter(d => {
    const full = path.join(root, d);
    return fs.statSync(full).isDirectory();
  }).sort().reverse();
  return dirs.length > 0 ? path.join(root, dirs[0]) : null;
}

function listRunDirs(targetDir) {
  const root = getRunRoot(targetDir);
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root)
    .filter(d => fs.statSync(path.join(root, d)).isDirectory())
    .sort()
    .map(d => ({ name: d, path: path.join(root, d) }));
}

// ---- File I/O helpers ----

function ensureDirFor(filePath) {
  return fileMailboxLoop.ensureDirFor
    ? fileMailboxLoop.ensureDirFor(filePath)
    : (() => {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      })();
}

function writeTextFile(filePath, text) {
  return fileMailboxLoop.writeTextFile(filePath, text);
}

function readTextFile(filePath) {
  return fileMailboxLoop.readTextFile(filePath);
}

function readJsonFile(filePath) {
  return fileMailboxLoop.readJsonFile(filePath);
}

function writeJsonFile(filePath, obj) {
  ensureDirFor(filePath);
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

// ---- Run-specific artifacts ----

function writeUserGoal(runDir, goal) {
  writeTextFile(path.join(runDir, 'user_goal.md'), goal);
}

function writeStateJson(runDir, state) {
  writeJsonFile(path.join(runDir, 'state.json'), Object.assign({}, state, {
    type: 'agentloophub_run_state',
    writtenAt: nowIso()
  }));
}

function writeUiEventsJsonl(runDir, event) {
  const p = path.join(runDir, 'ui_events.jsonl');
  ensureDirFor(p);
  fs.appendFileSync(p, JSON.stringify(event) + '\n', 'utf8');
}

function writeRunDiagnostics(runDir, diagnostics) {
  writeJsonFile(path.join(runDir, 'run_diagnostics.json'), diagnostics);
}

// ---- Slot step directories ----

function ensureStepDir(runDir, stepName) {
  const stepDir = path.join(runDir, stepName);
  if (!fs.existsSync(stepDir)) fs.mkdirSync(stepDir, { recursive: true });
  return stepDir;
}

function writeSlotInput(stepDir, input) {
  writeTextFile(path.join(stepDir, 'input.md'), input);
}

function writeSlotResult(stepDir, result) {
  writeJsonFile(path.join(stepDir, 'result.json'), result);
}

function writeSlotDiagnostics(stepDir, diagnostics) {
  writeJsonFile(path.join(stepDir, 'diagnostics.json'), diagnostics);
}

function writeSlotTranscript(stepDir, transcript) {
  writeTextFile(path.join(stepDir, 'transcript.txt'), transcript);
}

function readSlotResult(stepDir) {
  return readJsonFile(path.join(stepDir, 'result.json'));
}

function readSlotDiagnostics(stepDir) {
  return readJsonFile(path.join(stepDir, 'diagnostics.json'));
}

function readSlotInput(stepDir) {
  return readTextFile(path.join(stepDir, 'input.md'));
}

// ---- Worker round helper ----

function writeWorkerRound(runDir, round, input, result, diagnostics, transcript) {
  const stepName = `01_builder_round_${String(round).padStart(3, '0')}`;
  const stepDir = ensureStepDir(runDir, stepName);
  if (input !== undefined) writeSlotInput(stepDir, input);
  if (result !== undefined) writeSlotResult(stepDir, result);
  if (diagnostics !== undefined) writeSlotDiagnostics(stepDir, diagnostics);
  if (transcript !== undefined) writeSlotTranscript(stepDir, transcript);
  return { stepDir, stepName };
}

function writeReviewerRound(runDir, round, input, result, diagnostics, transcript) {
  const stepName = `02_auditor_review_${String(round).padStart(3, '0')}`;
  const stepDir = ensureStepDir(runDir, stepName);
  if (input !== undefined) writeSlotInput(stepDir, input);
  if (result !== undefined) writeSlotResult(stepDir, result);
  if (diagnostics !== undefined) writeSlotDiagnostics(stepDir, diagnostics);
  if (transcript !== undefined) writeSlotTranscript(stepDir, transcript);
  return { stepDir, stepName };
}

// ---- Supervisor Epoch ----

function ensureEpochDir(runDir, epochNum) {
  const epochName = `epoch_${String(epochNum).padStart(3, '0')}`;
  const epochDir = path.join(runDir, 'supervisor_epochs', epochName);
  if (!fs.existsSync(epochDir)) fs.mkdirSync(epochDir, { recursive: true });
  return { epochDir, epochName };
}

function writeHandoff(runDir, epochNum, handoff) {
  const { epochDir } = ensureEpochDir(runDir, epochNum);
  const handoffJson = Object.assign({}, handoff, {
    type: 'supervisor_handoff',
    epoch: epochNum,
    writtenAt: nowIso()
  });
  writeJsonFile(path.join(epochDir, 'handoff.json'), handoffJson);
  writeTextFile(path.join(epochDir, 'handoff.md'), handoff.markdown || JSON.stringify(handoffJson, null, 2));
  writeSlotInput(epochDir, handoff.summary || 'Supervisor epoch handoff');
  writeSlotDiagnostics(epochDir, {
    type: 'handoff_diagnostics',
    epoch: epochNum,
    roundsCompleted: handoff.roundsCompleted || 0,
    finalDecision: handoff.finalDecision || '',
    handoffReason: handoff.handoffReason || 'epoch_cycle'
  });
  return epochDir;
}

function writeTakeoverAck(runDir, epochNum, ack) {
  const { epochDir } = ensureEpochDir(runDir, epochNum);
  const ackJson = Object.assign({}, ack, {
    type: 'supervisor_takeover_ack',
    epoch: epochNum,
    writtenAt: nowIso()
  });
  writeJsonFile(path.join(epochDir, 'takeover_ack.json'), ackJson);
  return epochDir;
}

function readHandoff(runDir, epochNum) {
  const epochName = `epoch_${String(epochNum).padStart(3, '0')}`;
  const epochDir = path.join(runDir, 'supervisor_epochs', epochName);
  return readJsonFile(path.join(epochDir, 'handoff.json'));
}

function readTakeoverAck(runDir, epochNum) {
  const epochName = `epoch_${String(epochNum).padStart(3, '0')}`;
  const epochDir = path.join(runDir, 'supervisor_epochs', epochName);
  return readJsonFile(path.join(epochDir, 'takeover_ack.json'));
}

// ---- Cleanup artifacts ----

function writeCleanupManifest(runDir, manifest) {
  const p = path.join(runDir, 'cleanup', 'cleanup_manifest.json');
  writeJsonFile(p, manifest);
  return p;
}

function writeCleanupResult(runDir, result) {
  const p = path.join(runDir, 'cleanup', 'cleanup_result.json');
  writeJsonFile(p, result);
  return p;
}

function writeCleanupDiagnostics(runDir, diagnostics) {
  const p = path.join(runDir, 'cleanup', 'cleanup_diagnostics.json');
  writeJsonFile(p, diagnostics);
  return p;
}

module.exports = {
  // Run management
  createRunDir,
  getRunRoot,
  getLatestRunDir,
  listRunDirs,
  // File I/O
  ensureDirFor,
  writeTextFile,
  readTextFile,
  readJsonFile,
  writeJsonFile,
  // Run artifacts
  writeUserGoal,
  writeStateJson,
  writeUiEventsJsonl,
  writeRunDiagnostics,
  // Slot steps
  ensureStepDir,
  writeSlotInput,
  writeSlotResult,
  writeSlotDiagnostics,
  writeSlotTranscript,
  readSlotResult,
  readSlotDiagnostics,
  readSlotInput,
  // Worker/Reviewer rounds
  writeWorkerRound,
  writeReviewerRound,
  // Supervisor epochs
  ensureEpochDir,
  writeHandoff,
  writeTakeoverAck,
  readHandoff,
  readTakeoverAck,
  // Cleanup
  writeCleanupManifest,
  writeCleanupResult,
  writeCleanupDiagnostics,
  // Utility
  nowIso,
  shortId
};
