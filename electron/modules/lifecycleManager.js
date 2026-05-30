var path = require('path');
var sessionLifecycle = require('../../src/loop/sessionLifecycle');

function createLifecycleManager(deps) {
  var ptyManager = deps.ptyManager;
  var stateManager = deps.stateManager;
  var fix19TargetEvidence = deps.fix19TargetEvidence;

  function resolveLoopTargetDir(options, state) {
    state = state || stateManager.readState();
    var candidate = (options && options.targetDir) || (options && options.projectDir) || state.project_directory || state.target_dir || (state.loopState && state.loopState.targetDir) || '';
    return fix19TargetEvidence.normalizeTargetDir(candidate) || deps.appRootDir();
  }

  function destroySessionsForRound(roundId) {
    var sessions = sessionLifecycle.getSessionsByRound(roundId);
    var destroyed = [];
    var killedRoles = {};
    for (var i = 0; i < sessions.length; i++) {
      var s = sessions[i];
      if (!s || !s.sessionId) continue;
      // Kill underlying PTY process if still running
      var role = s.role;
      if (role && !killedRoles[role] && ptyManager.isRunning(role)) {
        try { ptyManager.killSession(role); killedRoles[role] = true; } catch (_) {}
      }
      sessionLifecycle.updateSession(s.sessionId, { status: 'destroyed' });
      var d = sessionLifecycle.destroySession(s.sessionId);
      if (d) destroyed.push(d);
    }
    return destroyed;
  }

  function freshContextGuard(role, roundId, sessions) {
    return sessionLifecycle.freshContextGuard(role, roundId, sessions);
  }

  function validateInputContract(sessionId, inputFiles) {
    return sessionLifecycle.validateInputContract(sessionId, inputFiles);
  }

  function createRoleSession(role, roundId, options) {
    return sessionLifecycle.createSession({
      role: role,
      roundId: roundId,
      type: 'pty_round',
      status: 'active',
      allowedInputFiles: (options && options.allowedInputFiles) || [],
      forbiddenHistoricalContextInjected: (options && options.forbiddenHistoricalContextInjected) || false,
      projectDir: (options && options.projectDir) || ''
    });
  }

  function writeLifecycleAudit(destroyed, workspaceDir) {
    return sessionLifecycle.writeLifecycleAudit(destroyed, workspaceDir);
  }

  return {
    resolveLoopTargetDir: resolveLoopTargetDir,
    destroySessionsForRound: destroySessionsForRound,
    freshContextGuard: freshContextGuard,
    validateInputContract: validateInputContract,
    createRoleSession: createRoleSession,
    writeLifecycleAudit: writeLifecycleAudit
  };
}

module.exports = { createLifecycleManager };
