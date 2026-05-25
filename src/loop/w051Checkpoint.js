const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

function getCheckpointPath(workspaceDir) {
  return path.join(workspaceDir || path.join(process.cwd(), 'workspace'), 'w051_runtime_state.json');
}

function readCheckpoint(workspaceDir) {
  const p = getCheckpointPath(workspaceDir);
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return {
      stage: 'W051',
      builder: { status: 'pending', sentinelFound: false, sentinel: 'ALH_W051_BUILDER_OK', completedAt: '', evidenceSource: '', attempts: 0 },
      auditor: { status: 'pending', sentinelFound: false, sentinel: 'ALH_W051_AUDITOR_OK', completedAt: '', evidenceSource: '', attempts: 0 },
      supervisor: { status: 'pending', sentinelFound: false, sentinel: 'ALH_W051_SUPERVISOR_LOOP_OK', completedAt: '', builderResultSeen: false, auditorResultSeen: false, decision: '' },
      updatedAt: nowIso()
    };
  }
}

function writeCheckpoint(checkpoint, workspaceDir) {
  const p = getCheckpointPath(workspaceDir);
  const dir = path.dirname(p);
  fs.mkdirSync(dir, { recursive: true });
  checkpoint.updatedAt = nowIso();
  fs.writeFileSync(p, JSON.stringify(checkpoint, null, 2), 'utf8');
}

function markRoleCompleted(checkpoint, role, sentinel, evidenceSource) {
  const entry = checkpoint[role];
  if (!entry) return checkpoint;
  entry.status = 'completed';
  entry.sentinelFound = true;
  entry.sentinel = sentinel;
  entry.completedAt = nowIso();
  entry.evidenceSource = evidenceSource || 'runtime_ansi';
  entry.attempts = (entry.attempts || 0) + 1;
  return checkpoint;
}

function hasRoleCompleted(checkpoint, role) {
  const entry = checkpoint[role];
  return entry && entry.status === 'completed' && entry.sentinelFound === true;
}

function isStageComplete(checkpoint) {
  return hasRoleCompleted(checkpoint, 'builder') && hasRoleCompleted(checkpoint, 'auditor') && hasRoleCompleted(checkpoint, 'supervisor');
}

function markSupervisorComplete(checkpoint) {
  if (!hasRoleCompleted(checkpoint, 'builder') || !hasRoleCompleted(checkpoint, 'auditor')) {
    return checkpoint;
  }
  checkpoint.supervisor.status = 'completed';
  checkpoint.supervisor.sentinelFound = true;
  checkpoint.supervisor.sentinel = 'ALH_W051_SUPERVISOR_LOOP_OK';
  checkpoint.supervisor.completedAt = nowIso();
  checkpoint.supervisor.builderResultSeen = true;
  checkpoint.supervisor.auditorResultSeen = true;
  checkpoint.supervisor.decision = 'PASS_W051_SINGLE_ROUND_COMPLETE';
  return checkpoint;
}

function getNextPendingRole(checkpoint) {
  if (!hasRoleCompleted(checkpoint, 'builder')) return 'builder';
  if (!hasRoleCompleted(checkpoint, 'auditor')) return 'auditor';
  if (!hasRoleCompleted(checkpoint, 'supervisor')) return 'supervisor';
  return null;
}

function shouldRerunRole(checkpoint, role) {
  return !hasRoleCompleted(checkpoint, role);
}

function normalizeAnsiSentinel(rawAnsiOutput, sentinel) {
  var clean = rawAnsiOutput
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
    .replace(/\x1b\][0-9;]*[a-zA-Z]/g, '')
    .replace(/\x1b[^a-zA-Z]*[a-zA-Z]/g, '')
    .replace(/[\u2580-\u259F\u25A0-\u25FF\u2500-\u257F\u2800-\u28FF]/g, '')
    .replace(/\d+\.?\d*K\s*\(\d+%\)/g, '')
    .replace(/\$\d+\.\d+/g, '')
    .replace(/[^a-zA-Z0-9_]/g, '');
  var sentinelClean = sentinel.replace(/[^a-zA-Z0-9_]/g, '');
  return clean.indexOf(sentinelClean) !== -1;
}

module.exports = {
  getCheckpointPath,
  readCheckpoint,
  writeCheckpoint,
  markRoleCompleted,
  hasRoleCompleted,
  isStageComplete,
  markSupervisorComplete,
  getNextPendingRole,
  shouldRerunRole,
  normalizeAnsiSentinel,
  nowIso
};
