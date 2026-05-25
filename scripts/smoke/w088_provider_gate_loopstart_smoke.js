const fs = require('fs');
const path = require('path');

const providerGate = require('../../src/loop/providerGate');

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + name + (detail ? ' - ' + detail : ''));
  } else {
    failed += 1;
    console.error('[FAIL] ' + name + (detail ? ' - ' + detail : ''));
  }
}

const root = path.join(__dirname, '..', '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');

const loopStart = main.indexOf('async function runOneShotFileMailboxLoop');
const loopEnd = main.indexOf('// ============================================================\r\n// LEGACY: Old loop functions preserved', loopStart);
const body = main.slice(loopStart, loopEnd > loopStart ? loopEnd : undefined);

function indexOfRequired(text, needle) {
  const idx = text.indexOf(needle);
  check('contains ' + needle, idx >= 0);
  return idx;
}

const gateIdx = indexOfRequired(body, 'providerGate.evaluateProviderGate');
const capIdx = indexOfRequired(body, 'providerDoctor.detectAllCapabilities');
const slotIdx = indexOfRequired(body, 'slotRegistry.setSlotCli');
const runDirIdx = indexOfRequired(body, 'fileMailboxLoop.createRunDir');
const ptyIdx = indexOfRequired(body, 'runPtyPromptResultFileStep');

check('default loopstart evaluates provider gate before capability detection', gateIdx >= 0 && capIdx >= 0 && gateIdx < capIdx);
check('default loopstart evaluates provider gate before slot registry writes', gateIdx >= 0 && slotIdx >= 0 && gateIdx < slotIdx);
check('default loopstart evaluates provider gate before runDir creation', gateIdx >= 0 && runDirIdx >= 0 && gateIdx < runDirIdx);
check('default loopstart evaluates provider gate before PTY execution', gateIdx >= 0 && ptyIdx >= 0 && gateIdx < ptyIdx);
check('blocked default loopstart returns provider gate error code', body.includes("errorCode: 'PROVIDER_GATE_BLOCKED'"));
check('blocked default loopstart records no real CLI and no node PTY', body.includes('REAL_CLI_STARTED=false') && body.includes('NODE_PTY_STARTED=false'));

const disabledConnected = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'claude',
  supervisorProvider: 'goose',
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: true,
  manualAssistApproved: true
});

check('real CLI disabled blocks even with connected/manual flags',
  disabledConnected.allowed === false &&
  disabledConnected.realCliStartupAllowed === false &&
  disabledConnected.reason === 'PARTIAL_PROVIDER_BLOCKED',
  JSON.stringify(disabledConnected));

const mockAllowed = providerGate.evaluateProviderGate({
  builderProvider: 'mock',
  auditorProvider: 'mock',
  supervisorProvider: 'mock',
  realCliIntegrationEnabled: false
});

check('mock-only run remains allowed when real CLI disabled',
  mockAllowed.allowed === true &&
  mockAllowed.realProviderSelected === false &&
  mockAllowed.providerGateAllowed === true,
  JSON.stringify(mockAllowed));

check('updateGateState preserves real CLI switch instead of selected provider',
  main.includes('real_cli_integration_enabled: realCliIntegrationEnabled') &&
  !main.includes('real_cli_integration_enabled: gateDecision.realProviderSelected'));

console.log('\nw088 provider gate loopstart smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
