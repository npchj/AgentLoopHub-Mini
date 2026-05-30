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

const loopStart = main.indexOf('loopScheduler.run');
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
check('default loopstart keeps provider unavailable block', body.includes('PROVIDER_UNAVAILABLE') && body.includes('provider_unavailable_loopstart_'));
check('default loopstart does not special-case manual arm blocks', !body.includes('sameArmBlock'));

const disabledConnected = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'claude',
  supervisorProvider: 'goose',
  realCliIntegrationEnabled: false,
  connectedRealProviderReady: true,
  manualAssistApproved: true
});

check('real CLI selection is scheduler-allowed without arm',
  disabledConnected.allowed === true &&
  disabledConnected.realCliStartupAllowed === true &&
  disabledConnected.requiresRealCliArm === false,
  JSON.stringify(disabledConnected));

const armedAutoLaunch = providerGate.evaluateProviderGate({
  builderProvider: 'opencode',
  auditorProvider: 'claude',
  supervisorProvider: 'goose',
  realCliIntegrationEnabled: true,
  realCliArmState: 'ARMED',
  connectedRealProviderReady: false,
  manualAssistApproved: false
});

check('armed real providers are allowed to auto-launch',
  armedAutoLaunch.allowed === true &&
  armedAutoLaunch.realCliStartupAllowed === true &&
  armedAutoLaunch.reason === 'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH',
  JSON.stringify(armedAutoLaunch));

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

check('provider unavailable maps to explicit gate status',
  providerGate.gateStatusFromReason('PROVIDER_UNAVAILABLE') === 'PROVIDER_UNAVAILABLE');

check('state patch marks scheduler startup allowed independently of manual arm',
  main.includes('schedulerRealCliPatch') &&
  main.includes('real_cli_spawn_allowed: Boolean(gateDecision.realCliStartupAllowed)'));

console.log('\nw088 provider gate loopstart smoke: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
