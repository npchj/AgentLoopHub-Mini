const VALID_ROLES = ['auditor', 'builder', 'supervisor'];

function assertRole(role) {
  if (!VALID_ROLES.includes(role)) {
    throw new Error('Unsupported role session: ' + role);
  }
  return role;
}

function createRoleSessionManager() {
  const roleSessions = {
    auditor: null,
    builder: null,
    supervisor: null
  };

  return {
    roleSessions,
    lifecycle: {
      connect: 'DISCONNECTED -> CONNECTING -> READY',
      input: 'READY -> RUNNING -> READY',
      disconnect: 'READY/RUNNING -> STOPPING -> DISCONNECTED'
    },
    roles() {
      return VALID_ROLES.slice();
    },
    get(role) {
      return roleSessions[assertRole(role)];
    },
    set(role, session) {
      roleSessions[assertRole(role)] = session || null;
      return roleSessions[role];
    },
    clear(role) {
      roleSessions[assertRole(role)] = null;
    },
    markRunning(role, details) {
      const session = roleSessions[assertRole(role)];
      if (!session) return null;
      session.status = 'running';
      session.connected = true;
      session.invocationChild = Object.assign({
        active: true,
        startedAt: new Date().toISOString()
      }, details || {});
      return session;
    },
    markReady(role, patch) {
      const session = roleSessions[assertRole(role)];
      if (!session) return null;
      Object.assign(session, patch || {});
      session.status = 'ready';
      session.connected = true;
      session.invocationChild = null;
      return session;
    },
    markPromptFailure(role, errorMessage) {
      const session = roleSessions[assertRole(role)];
      if (!session) return null;
      session.consecutivePromptFailures = Number(session.consecutivePromptFailures || 0) + 1;
      session.lastError = errorMessage || 'real prompt invocation failed';
      session.status = 'ready';
      session.connected = true;
      session.invocationChild = null;
      return session;
    }
  };
}

module.exports = {
  createRoleSessionManager,
  VALID_ROLES
};
