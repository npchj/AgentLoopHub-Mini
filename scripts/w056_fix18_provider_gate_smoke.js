const fs = require('fs');
const providerGate = require('../src/loop/providerGate');

let passed = 0;
let failed = 0;

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

console.log('\n=== W056 FIX18 PROVIDER GATE SMOKE ===\n');

const mock = providerGate.evaluateProviderGate({
  builderProvider: 'mock',
  auditorProvider: 'mock',
  supervisorProvider: 'mock'
});
check('Mock providers remain allowed', mock.allowed && mock.reason === 'MOCK_ALLOWED');

const reviewBlocked = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: false,
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: false,
  manualAssistApproved: false
});
check('Unreviewed real provider is scheduler-allowed', reviewBlocked.allowed && reviewBlocked.reason === 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH');
check('Arm gate recovery path removed', !reviewBlocked.recoveryPath);

const connected = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: false,
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: true,
  manualAssistApproved: false
});
check('Connected prompt session is allowed without Real CLI arm', connected.allowed && connected.reason === 'REAL_PROVIDER_CONNECTED_SESSION_ALLOWED');

const manual = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: false,
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: false,
  manualAssistApproved: true
});
check('Manual assist remains allowed without Real CLI arm', manual.allowed && manual.reason === 'REAL_PROVIDER_MANUAL_ASSIST_ALLOWED');

const providerBlocked = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: true,
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: false,
  manualAssistApproved: false
});
check('Unarmed real provider is scheduler-allowed', providerBlocked.allowed && providerBlocked.reason === 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH');
check('Auto-launch maps to explicit status', providerGate.gateStatusFromReason(providerBlocked.reason) === 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH');

const armedProvider = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: true,
  realCliIntegrationEnabled: true,
  realCliArmState: 'ARMED',
  connectedRealProviderReady: false,
  manualAssistApproved: false
});
check('Armed real provider can auto-launch', armedProvider.allowed && armedProvider.reason === 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH');

const main = read('electron/main.js');
const renderer = read('src/renderer.js');
check('Main writes recovery path to state', main.includes('provider_gate_recovery_path'));
check('Main exposes manualTakeover recovery', main.includes('manualTakeoverLoop') && main.includes('manual_assist_approved'));
check('Renderer shows provider recovery path', renderer.includes('provider_gate_recovery_path'));
check('Run path marks unavailable provider honestly', main.includes('PROVIDER_UNAVAILABLE') && main.includes('provider_unavailable_loopstart_'));
check('Scheduler path can mark real_cli_integration automatically', /real_cli_integration_enabled\s*:\s*true/.test(main + renderer));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
