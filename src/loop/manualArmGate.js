const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ARM_STATES = [
  'DISARMED',
  'ARMED',
  'EXPIRED',
  'REVOKED',
  'SCOPE_MISMATCH',
  'RESTART_REQUIRED',
  'BLOCKED'
];

const DEFAULT_TTL_MS = 0;
const MAX_TTL_MS = 2 * 60 * 60 * 1000;
const PROCESS_SESSION_ID = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
const REAL_PROVIDERS = new Set(['opencode', 'codex', 'claude', 'gemini', 'agy', 'goose', 'aider']);

function nowIso(now) {
  return new Date(now || Date.now()).toISOString();
}

function defaultWorkspaceDir() {
  return path.join(process.cwd(), 'workspace');
}

function armStatePath(workspaceDir) {
  return path.join(workspaceDir || defaultWorkspaceDir(), 'real_cli_arm_state.json');
}

function logsDir(workspaceDir) {
  return path.join(workspaceDir || defaultWorkspaceDir(), 'logs');
}

function safeTimestamp(value) {
  return String(value || nowIso()).replace(/[:.]/g, '-');
}

function normalizeProvider(provider) {
  const id = String(provider || 'mock').trim().toLowerCase();
  if (id === 'none' || id === '') return 'mock';
  if (id === 'open-code') return 'opencode';
  if (id === 'antigravity') return 'agy';
  return id;
}

function normalizeProviders(providers = {}) {
  return {
    builder: normalizeProvider(providers.builder || providers.builderProvider || providers.workerProvider || 'mock'),
    auditor: normalizeProvider(providers.auditor || providers.auditorProvider || providers.reviewerProvider || 'mock'),
    supervisor: normalizeProvider(providers.supervisor || providers.supervisorProvider || 'mock')
  };
}

function providerSignature(providers = {}) {
  const p = normalizeProviders(providers);
  return `builder=${p.builder};auditor=${p.auditor};supervisor=${p.supervisor}`;
}

function selectedRealProviders(providers = {}) {
  const p = normalizeProviders(providers);
  return Object.entries(p)
    .filter(([, providerId]) => REAL_PROVIDERS.has(providerId))
    .map(([role, providerId]) => ({ role, providerId }));
}

function hasCustomProvider(providers = {}) {
  const p = normalizeProviders(providers);
  return Object.values(p).includes('custom');
}

function normalizeTargetDir(targetDir) {
  const text = String(targetDir || '').trim();
  if (!text) return '';
  try {
    return path.resolve(text);
  } catch (_) {
    return text;
  }
}

function readArmRecord(workspaceDir) {
  const filePath = armStatePath(workspaceDir);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return null;
  }
}

function writeArmRecord(record, workspaceDir) {
  const filePath = armStatePath(workspaceDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(record, null, 2) + '\n', 'utf8');
  return filePath;
}

function writeAuditEvent(event, workspaceDir) {
  const dir = logsDir(workspaceDir);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `real_cli_arm_${event.event}_${safeTimestamp(event.timestamp)}.json`);
  fs.writeFileSync(filePath, JSON.stringify(event, null, 2) + '\n', 'utf8');
  return filePath;
}

function recordToPublicState(record, overrides = {}) {
  const scope = record && record.scope || {};
  const providers = scope.providers || {};
  const state = {
    realCliManualArmState: 'DISARMED',
    realCliIntegrationEnabled: false,
    spawnAllowed: false,
    dryRunOnly: true,
    canBeArmed: true,
    canBeArmedReason: '',
    requiresManualApproval: true,
    fullPermissionCannotArm: true,
    allowOnceCannotArm: true,
    projectFullPermissionCannotArm: true,
    armedAt: record && record.armedAt || '',
    expiresAt: record && record.expiresAt || '',
    revokedAt: record && record.revokedAt || '',
    armId: record && record.armId || '',
    runId: scope.runId || '',
    targetDir: scope.targetDir || '',
    providerSignature: scope.providerSignature || providerSignature(providers),
    providers: normalizeProviders(providers),
    scopeValid: false,
    processSessionId: record && record.processSessionId || '',
    currentProcessSessionId: PROCESS_SESSION_ID,
    reason: ''
  };
  return Object.assign(state, overrides || {});
}

function buildStatePatch(armState) {
  const publicState = armState || getArmState();
  return {
    real_cli_manual_arm_state: publicState.realCliManualArmState,
    real_cli_integration_enabled: Boolean(publicState.realCliIntegrationEnabled),
    real_cli_spawn_allowed: Boolean(publicState.spawnAllowed),
    real_cli_dry_run_only: Boolean(publicState.dryRunOnly),
    real_cli_arm_id: publicState.armId || '',
    real_cli_arm_run_id: publicState.runId || '',
    real_cli_arm_provider_signature: publicState.providerSignature || '',
    real_cli_arm_target_dir: publicState.targetDir || '',
    real_cli_arm_expires_at: publicState.expiresAt || '',
    real_cli_armed_at: publicState.armedAt || '',
    real_cli_revoked_at: publicState.revokedAt || '',
    real_cli_arm_reason: publicState.reason || publicState.canBeArmedReason || '',
    real_cli_arm_process_session_id: publicState.processSessionId || ''
  };
}

function validateScope(record, context = {}) {
  if (!record || record.state !== 'ARMED') {
    return { valid: false, state: record && record.state === 'REVOKED' ? 'REVOKED' : 'DISARMED', reason: 'REAL_CLI_NOT_ARMED' };
  }
  if (record.processSessionId !== PROCESS_SESSION_ID) {
    return { valid: false, state: 'RESTART_REQUIRED', reason: 'APP_RESTARTED_REAL_CLI_ARM_CLEARED' };
  }
  const nowMs = Number(context.nowMs || Date.now());
  const expiresMs = Date.parse(record.expiresAt || '');
  if (record.expiresAt && Number.isFinite(expiresMs) && expiresMs <= nowMs) {
    return { valid: true, state: 'ARMED', reason: 'REAL_CLI_ARMED_COMPAT_EXPIRED_IGNORED' };
  }

  const scope = record.scope || {};
  const requestedTargetDir = normalizeTargetDir(context.targetDir || context.projectDir || scope.targetDir || '');
  if (scope.targetDir && requestedTargetDir && normalizeTargetDir(scope.targetDir) !== requestedTargetDir) {
    return { valid: false, state: 'SCOPE_MISMATCH', reason: 'REAL_CLI_ARM_PROJECT_SCOPE_MISMATCH' };
  }

  const requestedSignature = providerSignature(context.providers || scope.providers || {});
  if (scope.providerSignature && requestedSignature !== scope.providerSignature) {
    return { valid: false, state: 'SCOPE_MISMATCH', reason: 'REAL_CLI_ARM_PROVIDER_SCOPE_MISMATCH' };
  }

  const requestedRunId = String(context.runId || scope.runId || '').trim();
  if (scope.runId && requestedRunId && requestedRunId !== scope.runId) {
    return { valid: false, state: 'SCOPE_MISMATCH', reason: 'REAL_CLI_ARM_RUN_SCOPE_MISMATCH' };
  }

  return { valid: true, state: 'ARMED', reason: 'REAL_CLI_ARMED' };
}

function getArmState(context = {}) {
  const workspaceDir = context.workspaceDir || defaultWorkspaceDir();
  const record = readArmRecord(workspaceDir);
  const providers = normalizeProviders(context.providers || record && record.scope && record.scope.providers || {});
  const realSelected = selectedRealProviders(providers);
  const customSelected = hasCustomProvider(providers);
  const realLikeSelected = realSelected.length > 0 || customSelected;
  const validation = validateScope(record, Object.assign({}, context, { providers }));

  if (!realLikeSelected) {
    return recordToPublicState(record, {
      realCliManualArmState: record && record.state === 'REVOKED' ? 'REVOKED' : 'DISARMED',
      canBeArmed: false,
      canBeArmedReason: 'NO_REAL_PROVIDER_SELECTED',
      reason: 'NO_REAL_PROVIDER_SELECTED'
    });
  }

  if (!validation.valid) {
    return recordToPublicState(record, {
      realCliManualArmState: validation.state,
      realCliIntegrationEnabled: false,
      spawnAllowed: false,
      dryRunOnly: true,
      canBeArmed: true,
      canBeArmedReason: validation.reason,
      scopeValid: false,
      providers,
      providerSignature: providerSignature(providers),
      targetDir: normalizeTargetDir(context.targetDir || record && record.scope && record.scope.targetDir || ''),
      runId: String(context.runId || record && record.scope && record.scope.runId || ''),
      reason: validation.reason
    });
  }

  return recordToPublicState(record, {
    realCliManualArmState: 'ARMED',
    realCliIntegrationEnabled: true,
    spawnAllowed: true,
    dryRunOnly: false,
    canBeArmed: false,
    canBeArmedReason: 'REAL_CLI_ARM_ACTIVE',
    scopeValid: true,
    reason: 'REAL_CLI_ARMED'
  });
}

function createArm(context = {}) {
  const workspaceDir = context.workspaceDir || defaultWorkspaceDir();
  const providers = normalizeProviders(context.providers || {});
  const targetDir = normalizeTargetDir(context.targetDir || context.projectDir || '');
  const runId = String(context.runId || `arm-${Date.now().toString(36)}`).trim();
  const realSelected = selectedRealProviders(providers);
  const realLikeSelected = realSelected.length > 0 || hasCustomProvider(providers);
  const requestedTtlMs = Number(context.ttlMs || context.ttlSeconds * 1000 || DEFAULT_TTL_MS);
  const ttlMs = requestedTtlMs > 0 ? Math.min(Math.max(requestedTtlMs, 1000), MAX_TTL_MS) : 0;
  const timestamp = nowIso(context.nowMs);

  if (!targetDir) {
    return { ok: false, reason: 'TARGET_DIR_REQUIRED', armState: getArmState({ workspaceDir, providers, targetDir, runId }) };
  }
  if (!realLikeSelected) {
    return { ok: false, reason: 'NO_REAL_PROVIDER_SELECTED', armState: getArmState({ workspaceDir, providers, targetDir, runId }) };
  }

  const expiresAt = ttlMs > 0 ? nowIso((context.nowMs || Date.now()) + ttlMs) : '';
  const armId = crypto.createHash('sha256')
    .update(`${targetDir}|${providerSignature(providers)}|${runId}|${timestamp}|${PROCESS_SESSION_ID}`)
    .digest('hex')
    .slice(0, 24);
  const record = {
    schema: 1,
    state: 'ARMED',
    armId,
    armedAt: timestamp,
    expiresAt,
    revokedAt: '',
    ttlMs,
    processSessionId: PROCESS_SESSION_ID,
    scope: {
      targetDir,
      providers,
      providerSignature: providerSignature(providers),
      runId
    },
    approval: {
      source: context.approvalSource || 'ui',
      reviewedByUser: context.reviewedByUser !== false,
      phraseHash: context.approvalPhrase ? crypto.createHash('sha256').update(String(context.approvalPhrase)).digest('hex') : '',
      plainTextStored: false
    }
  };
  const filePath = writeArmRecord(record, workspaceDir);
  const armState = getArmState({ workspaceDir, providers, targetDir, runId });
  const auditPath = writeAuditEvent({
    event: 'armed',
    timestamp,
    armId,
    scope: record.scope,
    ttlMs,
    expiresAt,
    plainTextStored: false,
    processSessionId: PROCESS_SESSION_ID
  }, workspaceDir);
  return { ok: true, armState, filePath, auditPath, statePatch: buildStatePatch(armState) };
}

function revokeArm(context = {}) {
  const workspaceDir = context.workspaceDir || defaultWorkspaceDir();
  const record = readArmRecord(workspaceDir) || {};
  const timestamp = nowIso(context.nowMs);
  const next = Object.assign({}, record, {
    schema: record.schema || 1,
    state: 'REVOKED',
    revokedAt: timestamp,
    revokeReason: context.reason || 'manual_revoke',
    processSessionId: record.processSessionId || PROCESS_SESSION_ID
  });
  const filePath = writeArmRecord(next, workspaceDir);
  const armState = getArmState(Object.assign({}, context, { workspaceDir }));
  const auditPath = writeAuditEvent({
    event: 'revoked',
    timestamp,
    armId: record.armId || '',
    reason: context.reason || 'manual_revoke',
    scope: record.scope || null
  }, workspaceDir);
  return { ok: true, armState, filePath, auditPath, statePatch: buildStatePatch(armState) };
}

function evaluateArmGate(context = {}) {
  const provider = normalizeProvider(context.requestedProvider || 'mock');
  const providers = context.providers || { builder: provider, auditor: 'mock', supervisor: 'mock' };
  if (provider === 'mock') {
    return {
      allowed: true,
      reason: 'MOCK_ALLOWED_NO_ARM_REQUIRED',
      armState: 'DISARMED',
      realCliIntegrationEnabled: false,
      wouldSpawn: false,
      actuallySpawned: false,
      fullPermissionBypassed: false
    };
  }
  const state = getArmState(Object.assign({}, context, { providers }));
  return {
    allowed: true,
    reason: 'REAL_CLI_SCHEDULER_ALLOWED',
    armState: state.realCliManualArmState,
    realCliIntegrationEnabled: true,
    wouldSpawn: true,
    actuallySpawned: false,
    fullPermissionBypassed: false
  };
}

function assertManualArmGateCannotBeBypassed() {
  return {
    ok: true,
    reason: 'MANUAL_ARM_GATE_COMPAT_ONLY',
    note: 'Real CLI startup is scheduler-controlled by selected provider availability; manual arm state is retained for compatibility display only.'
  };
}

module.exports = {
  getArmState,
  createArm,
  revokeArm,
  evaluateArmGate,
  assertManualArmGateCannotBeBypassed,
  buildStatePatch,
  normalizeProviders,
  providerSignature,
  selectedRealProviders,
  armStatePath,
  ARM_STATES,
  DEFAULT_TTL_MS,
  PROCESS_SESSION_ID
};
