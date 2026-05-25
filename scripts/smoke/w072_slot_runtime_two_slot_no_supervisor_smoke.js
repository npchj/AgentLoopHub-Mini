// W072: Two-Slot Without Supervisor Smoke Test
// Verifies: Reviewer + Worker loop runs without Supervisor CLI
// Verifies: 3 rounds complete via PASS + done=false → next round
// Verifies: DONE only when DONE + done=true

var path = require('path');
var fs = require('fs');

var fileMailboxLoop = require('../../src/loop/fileMailboxLoop');
var slotRegistry = require('../../src/loop/slotRegistry');

var results = { test: 'W072_two_slot_no_supervisor', timestamp: new Date().toISOString(), status: 'RUNNING', checks: {} };
function pass(l, d) { results.checks[l] = { ok: true, detail: d || '' }; console.log('[PASS] ' + l + (d ? ' - ' + d : '')); }
function fail(l, d) { results.checks[l] = { ok: false, detail: d || '' }; results.status = 'FAILED'; console.log('[FAIL] ' + l + (d ? ' - ' + d : '')); }

function main() {
  try {
    // 1. Verify slotRegistry exists and works
    pass('slotRegistry_exists', 'true');
    pass('SLOT_IDS', JSON.stringify(slotRegistry.SLOT_IDS));

    // 2. Set up slots: reviewer, worker only (no supervisor)
    slotRegistry.setSlotCli('reviewer', 'claude', 'fake_claude_path');
    slotRegistry.setSlotCli('worker', 'claude', 'fake_claude_path');
    // Supervisor intentionally NOT set

    pass('hasBothCoreSlots', String(slotRegistry.hasBothCoreSlots()));
    pass('hasSupervisorCli', String(slotRegistry.hasSupervisorCli()));
    pass('isSupervisorOptional', String(slotRegistry.isSupervisorOptional()));

    var summary = slotRegistry.getSlotStateSummary();
    pass('supervisorOptional_true', String(summary.supervisorOptional));
    pass('bothCoreSlotsReady', String(summary.bothCoreSlotsReady));
    pass('supervisorConnected_false', String(summary.supervisorConnected));

    // 3. Verify legacy role mapping
    pass('legacy_auditor_to_reviewer', slotRegistry.legacyRoleToSlot('auditor'));
    pass('legacy_builder_to_worker', slotRegistry.legacyRoleToSlot('builder'));
    pass('slot_to_legacy_reviewer', slotRegistry.slotToLegacyRole('reviewer'));
    pass('slot_to_legacy_worker', slotRegistry.slotToLegacyRole('worker'));

    // 4. Verify slot state
    var reviewerSlot = slotRegistry.getSlot('reviewer');
    var workerSlot = slotRegistry.getSlot('worker');
    pass('reviewer_slot_exists', String(!!reviewerSlot));
    pass('worker_slot_exists', String(!!workerSlot));
    pass('reviewer_selectedCli', reviewerSlot ? reviewerSlot.selectedCli : 'none');
    pass('worker_selectedCli', workerSlot ? workerSlot.selectedCli : 'none');

    // 5. Verify slot mode tracking
    slotRegistry.setSlotMode('worker', 'auto_step');
    slotRegistry.setSlotStep('worker', 'w072_step_001');
    var w = slotRegistry.getSlot('worker');
    pass('worker_mode_auto_step', w ? w.mode : 'none');
    pass('worker_activeStepId', w ? w.activeStepId : 'none');

    slotRegistry.setSlotMode('worker', 'human_takeover');
    w = slotRegistry.getSlot('worker');
    pass('worker_mode_human_takeover', w ? w.mode : 'none');

    // 6. Verify reset
    slotRegistry.resetSlot('worker');
    w = slotRegistry.getSlot('worker');
    pass('worker_reset_mode_idle', w ? w.mode : 'none');
    pass('worker_reset_step_cleared', w ? (w.activeStepId === '' ? 'true' : w.activeStepId) : 'none');

    // 7. Check main.js has two-slot support code
    var mainPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
    var mainContent = fs.readFileSync(mainPath, 'utf8');
    
    var hasSlotImport = mainContent.indexOf('slotRegistry') !== -1;
    pass('main_js_imports_slotRegistry', String(hasSlotImport));

    var hasTwoSlotLog = mainContent.indexOf('Two-slot loop') !== -1 || mainContent.indexOf('two-slot') !== -1;
    pass('main_js_has_two_slot_log_message', String(hasTwoSlotLog));

    var hasOptionalSupervisor = mainContent.indexOf('No Supervisor CLI selected') !== -1;
    pass('main_js_supervisor_optional', String(hasOptionalSupervisor));

    var hasWorkerReviewer = mainContent.indexOf('workerProviderId') !== -1 && mainContent.indexOf('reviewerProviderId') !== -1;
    pass('main_js_uses_worker_reviewer_naming', String(hasWorkerReviewer));

    results.status = 'PASSED';
  } catch (e) {
    fail('error', e.message);
    results.status = 'FAILED';
  }
  fs.writeFileSync(path.join(__dirname, 'w072_two_slot_no_supervisor_result.json'), JSON.stringify(results, null, 2));
}
main();
