var path = require('path');

function createCheckpointManager(deps) {
  var stateManager = deps.stateManager;
  var fix19TargetEvidence = deps.fix19TargetEvidence;
  var loopRuntimeControl = deps.loopRuntimeControl;
  var writeTextFile = deps.writeTextFile;
  var nowIso = deps.nowIso;

  function loopCheckpointPath(reason) {
    var fileName = 'w056_fix18_loop_checkpoint_' + String(reason || 'state').replace(/[^a-z0-9_-]/gi, '_').toLowerCase() + '.json';
    return path.join(stateManager.workspaceDir, 'checkpoints', fileName);
  }

  function writeLoopCheckpoint(reason, extra) {
    extra = extra || {};
    var current = stateManager.readState();
    var checkpointPath = loopCheckpointPath(reason);
    var targetDir = fix19TargetEvidence.normalizeTargetDir(extra.targetDir || current.target_dir || current.project_directory || (current.loopState && current.loopState.targetDir) || '');
    var obj = {
      checkpoint_reason: reason,
      checkpoint_at: nowIso(),
      targetDir: targetDir,
      activeRunId: current.activeRunId || loopRuntimeControl.activeRunId || '',
      projectDir: targetDir,
      loopState: current.loopState || {},
      round_id: current.round_id,
      status: current.status,
      recentAudit: current.recentAudit || current.last_audit_result,
      supervisorDecision: current.supervisorDecision || '-'
    };
    Object.keys(extra).forEach(function(k) { obj[k] = extra[k]; });
    writeTextFile(checkpointPath, JSON.stringify(obj, null, 2));
    loopRuntimeControl.lastCheckpointPath = checkpointPath;
    return checkpointPath;
  }

  return {
    loopCheckpointPath: loopCheckpointPath,
    writeLoopCheckpoint: writeLoopCheckpoint
  };
}

module.exports = { createCheckpointManager };
