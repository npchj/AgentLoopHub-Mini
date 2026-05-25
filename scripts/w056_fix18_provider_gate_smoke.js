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
check('Unreviewed real provider explains review gate', !reviewBlocked.allowed && reviewBlocked.reason === 'REAL_PROVIDER_REVIEW_REQUIRED');
check('Review gate has recovery path', Boolean(reviewBlocked.recoveryPath));

const connected = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: false,
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: true,
  manualAssistApproved: false
});
check('Connected prompt session bypasses permanent review block', connected.allowed && connected.reason === 'REAL_PROVIDER_CONNECTED_SESSION_ALLOWED');

const manual = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: false,
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: false,
  manualAssistApproved: true
});
check('Manual assist can recover from review gate', manual.allowed && manual.reason === 'REAL_PROVIDER_MANUAL_ASSIST_ALLOWED');

const providerBlocked = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  nextPromptReviewed: true,
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: false,
  manualAssistApproved: false
});
check('Unavailable real provider is partial blocked, not pass', !providerBlocked.allowed && providerBlocked.reason === 'PARTIAL_PROVIDER_BLOCKED');
check('PARTIAL_PROVIDER_BLOCKED maps to explicit status', providerGate.gateStatusFromReason(providerBlocked.reason) === 'PARTIAL_PROVIDER_BLOCKED');

const main = read('electron/main.js');
const renderer = read('src/renderer.js');
check('Main writes recovery path to state', main.includes('provider_gate_recovery_path'));
check('Main exposes manualTakeover recovery', main.includes('manualTakeoverLoop') && main.includes('manual_assist_approved'));
check('Renderer shows provider recovery path', renderer.includes('provider_gate_recovery_path'));
check('Run path marks unavailable provider honestly', main.includes('PARTIAL_PROVIDER_BLOCKED') && main.includes('partialProviderBlocked: true'));
check('No gate path enables real_cli_integration automatically', !/real_cli_integration_enabled\s*:\s*true/.test(main + renderer));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
