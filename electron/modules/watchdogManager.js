var path = require('path');
var fs = require('fs');

function createWatchdogManager(deps) {
  var ptyManager = deps.ptyManager;
  var stateManager = deps.stateManager;

  var watchdogState = {
    enabled: true,
    lastCheck: null,
    stuckDetected: false,
    stuckSince: null,
    recoveryAttempted: false,
    recoveryCount: 0,
    maxRecoveries: 3
  };

  function check(role) {
    return ptyManager.watchdogCheck(role);
  }

  function recover(role, promptText) {
    return ptyManager.watchdogRecover(role, promptText);
  }

  function getState(role) {
    return ptyManager.getWatchdogState(role);
  }

  function reset(role) {
    ptyManager.resetWatchdogState(role);
    return { ok: true };
  }

  function isStuck(role) {
    if (!ptyManager.isRunning(role)) return false;
    return ptyManager.watchdogCheck(role);
  }

  return {
    check: check,
    recover: recover,
    getState: getState,
    reset: reset,
    isStuck: isStuck
  };
}

module.exports = { createWatchdogManager };
