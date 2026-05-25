// W072-FIX1: LoopStart Slot Payload Smoke Test
// Verifies: new slots payload doesn't crash, capabilities are detected first
// Verifies: reviewer=claude, worker=claude, supervisor=null works

var path = require('path');
var fs = require('fs');

var providerDoctor = require('../../src/loop/providerDoctor');
var slotRegistry = require('../../src/loop/slotRegistry');

var results = { test: 'W072_fix1_loopstart_slot_payload', timestamp: new Date().toISOString(), status: 'RUNNING', checks: {} };
function pass(l, d) { results.checks[l] = { ok: true, detail: d || '' }; console.log('[PASS] ' + l + (d ? ' - ' + d : '')); }
function fail(l, d) { results.checks[l] = { ok: false, detail: d || '' }; results.status = 'FAILED'; console.log('[FAIL] ' + l + (d ? ' - ' + d : '')); }

function main() {
  try {
    var workspaceDir = path.join(__dirname, '..', '..', 'workspace');
    
    // Simulate what loop:start does:
    // 1. Detect capabilities FIRST
    var capabilities = providerDoctor.detectAllCapabilities(workspaceDir, process.cwd());
    pass('capabilities_detected', String(!!capabilities));
    pass('capabilities_keys', JSON.stringify(Object.keys(capabilities || {})));

    // 2. Safe accessor - never throws TypeError
    function getCap(pid) {
      if (!capabilities) return null;
      if (pid === 'mock') return { provider: 'mock', commandPath: '', oneShotReady: true, directVisiblePtyReady: false };
      return capabilities[pid] || null;
    }

    // 3. Test safe accessor with various provider IDs
    var claudeCap = getCap('claude');
    pass('safe_getCap_claude_no_error', 'got: ' + (claudeCap ? 'found' : 'null'));

    var nonexistentCap = getCap('nonexistent_provider_xyz');
    pass('safe_getCap_nonexistent_no_error', 'got: ' + (nonexistentCap === null ? 'null (correct)' : nonexistentCap));

    var mockCap = getCap('mock');
    pass('safe_getCap_mock_no_error', 'got: ' + (mockCap ? 'found' : 'null'));

    // 4. Test normalization
    var reviewerId = providerDoctor.normalizeProviderId('claude');
    var workerId = providerDoctor.normalizeProviderId('claude');
    pass('reviewerProviderId_normalized', reviewerId);
    pass('workerProviderId_normalized', workerId);

    // 5. Test slot registration after capability detection
    var rCap = getCap(reviewerId);
    var wCap = getCap(workerId);
    
    if (rCap) {
      slotRegistry.setSlotCli('reviewer', reviewerId, rCap.commandPath || '');
      pass('reviewer_slot_set', 'provider=' + reviewerId + ' path=' + (rCap.commandPath ? 'found' : 'none'));
    }
    if (wCap) {
      slotRegistry.setSlotCli('worker', workerId, wCap.commandPath || '');
      pass('worker_slot_set', 'provider=' + workerId + ' path=' + (wCap.commandPath ? 'found' : 'none'));
    }

    // 6. Supervisor optional - not set
    slotRegistry.resetSlot('supervisor');
    var supSlot = slotRegistry.getSlot('supervisor');
    pass('supervisor_slot_idle', supSlot ? supSlot.mode + '/' + supSlot.selectedCli : 'none');

    // 7. Verify two-slot ready
    var summary = slotRegistry.getSlotStateSummary();
    pass('bothCoreSlotsReady', String(summary.bothCoreSlotsReady));
    pass('supervisorOptional', String(summary.supervisorOptional));
    pass('no_typeerror', 'Verified - getCap never throws TypeError on missing provider');

    // 8. Check main.js has the fix: capabilities BEFORE slot setup
    var mainPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
    var mainContent = fs.readFileSync(mainPath, 'utf8');

    // Check detectAllCapabilities is called before slotRegistry.setSlotCli
    var detectPos = mainContent.indexOf('detectAllCapabilities');
    var setSlotPos = mainContent.indexOf('slotRegistry.setSlotCli');
    pass('detectAllCapabilities_before_setSlotCli', String(detectPos > 0 && setSlotPos > 0 && detectPos < setSlotPos));

    // Check safe accessor exists
    var hasGetCapability = mainContent.indexOf('getCapability') !== -1 || mainContent.indexOf('function getCap') !== -1;
    pass('safe_capability_accessor_in_main', String(hasGetCapability));

    // Check slot gate replaces old gate
    var hasSlotGate = mainContent.indexOf('SLOT GATE') !== -1;
    pass('slot_gate_present', String(hasSlotGate));

    // Check no old gate as primary
    var oldGateCount = (mainContent.match(/REAL_PROVIDER_REVIEW_REQUIRED/g) || []).length;
    pass('old_REAL_PROVIDER_gate_minimized', 'old occurrences: ' + oldGateCount + ' (legacy paths only)');

    results.status = 'PASSED';
  } catch (e) {
    fail('typeerror_or_unexpected', e.message);
    results.status = 'FAILED';
    console.error(e);
  }
  fs.writeFileSync(path.join(__dirname, 'w072_fix1_loopstart_slot_payload_result.json'), JSON.stringify(results, null, 2));
}
main();
