const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  getArmState,
  createArm,
  revokeArm,
  evaluateArmGate,
  assertManualArmGateCannotBeBypassed,
  ARM_STATES,
  armStatePath,
  providerSignature
} = require('../src/loop/manualArmGate');
const providerGate = require('../src/loop/providerGate');

let p = 0;
let f = 0;
function check(label, condition, detail) {
  if (condition) {
    console.log(`[PASS] ${label}`);
    p += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ' - ' + detail : ''}`);
    f += 1;
  }
}

function tmpWorkspace(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `aglh-${name}-`));
  fs.mkdirSync(path.join(dir, 'target'), { recursive: true });
  return { workspaceDir: dir, targetDir: path.join(dir, 'target') };
}

const providers = { builder: 'opencode', auditor: 'claude', supervisor: 'goose' };

try {
  const base = tmpWorkspace('arm-default');
  const defaultState = getArmState({
    workspaceDir: base.workspaceDir,
    providers,
    targetDir: base.targetDir,
    runId: 'run-001'
  });
  check('Default DISARMED', defaultState.realCliManualArmState === 'DISARMED');
  check('realCliIntegrationEnabled=false', defaultState.realCliIntegrationEnabled === false);
  check('spawnAllowed=false', defaultState.spawnAllowed === false);
  check('dryRunOnly=true', defaultState.dryRunOnly === true);
  check('canBeArmed=true for real provider scope', defaultState.canBeArmed === true);
  check('fullPermissionCannotArm=true', defaultState.fullPermissionCannotArm === true);

  const mockResult = evaluateArmGate({ requestedProvider: 'mock' });
  check('Mock allowed without arm', mockResult.allowed);
  check('Mock actuallySpawned=false', mockResult.actuallySpawned === false);

  for (const id of ['opencode', 'codex', 'claude', 'gemini', 'goose']) {
    const r = evaluateArmGate({
      workspaceDir: base.workspaceDir,
      requestedProvider: id,
      providers,
      targetDir: base.targetDir,
      runId: 'run-001'
    });
    check(`${id} allowed when DISARMED because arm is compat-only`, r.allowed);
    check(`${id} wouldSpawn=true`, r.wouldSpawn === true);
    check(`${id} actuallySpawned=false`, r.actuallySpawned === false);
  }

  const customResult = evaluateArmGate({ requestedProvider: 'custom' });
  check('Custom allowed by scheduler gate compatibility', customResult.allowed);

  const fpCreate = createArm({
    workspaceDir: base.workspaceDir,
    providers,
    targetDir: base.targetDir,
    runId: 'run-fp',
    fullPermissionEnabled: true,
    permissionMode: 'PROJECT_FULL_PERMISSION'
  });
  check('PROJECT_FULL_PERMISSION no longer blocks compat arm create', fpCreate.ok === true);

  const allowOnceCreate = createArm({
    workspaceDir: base.workspaceDir,
    providers,
    targetDir: base.targetDir,
    runId: 'run-allow-once',
    permissionMode: 'ALLOW_ONCE'
  });
  check('ALLOW_ONCE no longer blocks compat arm create', allowOnceCreate.ok === true);

  const fpResult = evaluateArmGate({ requestedProvider: 'opencode', fullPermissionEnabled: true, permissionMode: 'PROJECT_FULL_PERMISSION' });
  check('PROJECT_FULL_PERMISSION is not a separate arm gate', fpResult.allowed);
  check('Full permission bypassed=false', !fpResult.fullPermissionBypassed);

  const armed = createArm({
    workspaceDir: base.workspaceDir,
    providers,
    targetDir: base.targetDir,
    runId: 'run-armed',
    ttlSeconds: 60,
    approvalSource: 'smoke',
    approvalPhrase: 'enable scoped real cli',
    explicitRealCliApproval: true
  });
  check('Explicit scoped approval creates arm', armed.ok === true, armed.reason || '');
  check('Arm record written', fs.existsSync(armStatePath(base.workspaceDir)));
  check('Arm provider signature scoped', armed.armState.providerSignature === providerSignature(providers));
  check('ARMED enables integration', armed.armState.realCliManualArmState === 'ARMED' && armed.armState.realCliIntegrationEnabled === true);
  check('ARMED allows spawn', armed.armState.spawnAllowed === true && armed.armState.dryRunOnly === false);

  const armedGate = evaluateArmGate({
    workspaceDir: base.workspaceDir,
    requestedProvider: 'opencode',
    providers,
    targetDir: base.targetDir,
    runId: 'run-armed'
  });
  check('evaluateArmGate allows armed provider', armedGate.allowed && armedGate.wouldSpawn === true);

  const providerGateResult = providerGate.evaluateProviderGate({
    builderProvider: 'opencode',
    auditorProvider: 'claude',
    supervisorProvider: 'goose',
    realCliIntegrationEnabled: armedGate.realCliIntegrationEnabled,
    realCliArmState: armedGate.armState
  });
  check('providerGate allows armed auto-launch', providerGateResult.allowed && providerGateResult.reason === 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH');

  const revoked = revokeArm({
    workspaceDir: base.workspaceDir,
    providers,
    targetDir: base.targetDir,
    runId: 'run-armed',
    reason: 'smoke_revoke'
  });
  check('Revoke moves to REVOKED', revoked.armState.realCliManualArmState === 'REVOKED');
  check('Revoke disables spawn', revoked.armState.spawnAllowed === false && revoked.armState.realCliIntegrationEnabled === false);

  const expired = tmpWorkspace('arm-expired');
  createArm({
    workspaceDir: expired.workspaceDir,
    providers,
    targetDir: expired.targetDir,
    runId: 'run-expired',
    ttlSeconds: 1,
    nowMs: 100000
  });
  const expiredState = getArmState({
    workspaceDir: expired.workspaceDir,
    providers,
    targetDir: expired.targetDir,
    runId: 'run-expired',
    nowMs: 102000
  });
  check('Expired arm timestamp is ignored for compatibility', expiredState.realCliManualArmState === 'ARMED' && expiredState.spawnAllowed === true);

  const scoped = tmpWorkspace('arm-scope');
  createArm({
    workspaceDir: scoped.workspaceDir,
    providers,
    targetDir: scoped.targetDir,
    runId: 'run-scope',
    ttlSeconds: 60,
    nowMs: 200000
  });
  const targetMismatch = getArmState({
    workspaceDir: scoped.workspaceDir,
    providers,
    targetDir: path.join(scoped.workspaceDir, 'other-target'),
    runId: 'run-scope',
    nowMs: 201000
  });
  check('Target scope mismatch blocks spawn', targetMismatch.realCliManualArmState === 'SCOPE_MISMATCH' && targetMismatch.spawnAllowed === false);

  const providerMismatch = getArmState({
    workspaceDir: scoped.workspaceDir,
    providers: { builder: 'opencode', auditor: 'mock', supervisor: 'goose' },
    targetDir: scoped.targetDir,
    runId: 'run-scope',
    nowMs: 201000
  });
  check('Provider scope mismatch blocks spawn', providerMismatch.realCliManualArmState === 'SCOPE_MISMATCH' && providerMismatch.spawnAllowed === false);

  const restart = tmpWorkspace('arm-restart');
  createArm({
    workspaceDir: restart.workspaceDir,
    providers,
    targetDir: restart.targetDir,
    runId: 'run-restart',
    ttlSeconds: 60
  });
  const restartRecordPath = armStatePath(restart.workspaceDir);
  const restartRecord = JSON.parse(fs.readFileSync(restartRecordPath, 'utf8'));
  restartRecord.processSessionId = 'previous-process-session';
  fs.writeFileSync(restartRecordPath, JSON.stringify(restartRecord, null, 2) + '\n', 'utf8');
  const restartState = getArmState({
    workspaceDir: restart.workspaceDir,
    providers,
    targetDir: restart.targetDir,
    runId: 'run-restart'
  });
  check('Restart/session mismatch requires re-arm', restartState.realCliManualArmState === 'RESTART_REQUIRED' && restartState.spawnAllowed === false);

  const customCreate = createArm({
    workspaceDir: base.workspaceDir,
    providers: { builder: 'custom', auditor: 'mock', supervisor: 'mock' },
    targetDir: base.targetDir,
    runId: 'run-custom',
    explicitRealCliApproval: true
  });
  check('Custom provider compat arm can be recorded', customCreate.ok === true);

  const assertion = assertManualArmGateCannotBeBypassed();
  check('Assertion ok', assertion.ok);
  check('ARM_STATES has 7 states', ARM_STATES.length === 7);
} catch (error) {
  console.error('[FAIL] smoke threw: ' + error.stack);
  f += 1;
}

console.log(`\nmanual arm smoke: ${p} passed, ${f} failed`);
if (f > 0) process.exitCode = 1;
else console.log('real CLI manual arm smoke PASS');
