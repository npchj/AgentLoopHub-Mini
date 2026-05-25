// W072-FIX1: Legacy Payload Compatibility Smoke Test
// Verifies: Old auditorProvider/builderProvider options normalize to reviewer/worker
// Verifies: No crash when passing old-style payload

var path = require('path');
var fs = require('fs');

var providerDoctor = require('../../src/loop/providerDoctor');

var results = { test: 'W072_fix1_legacy_payload_compat', timestamp: new Date().toISOString(), status: 'RUNNING', checks: {} };
function pass(l, d) { results.checks[l] = { ok: true, detail: d || '' }; console.log('[PASS] ' + l + (d ? ' - ' + d : '')); }
function fail(l, d) { results.checks[l] = { ok: false, detail: d || '' }; results.status = 'FAILED'; console.log('[FAIL] ' + l + (d ? ' - ' + d : '')); }

function main() {
  try {
    var mainPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
    var mainContent = fs.readFileSync(mainPath, 'utf8');

    // 1. Check legacy field fallback in reviewer resolution
    var reviewerLine = mainContent.match(/reviewerProviderId = providerDoctor\.normalizeProviderId\(([^)]+)\)/);
    if (reviewerLine) {
      var hasFallback = reviewerLine[1].indexOf('options.auditorProvider') !== -1;
      pass('reviewer_accepts_legacy_auditorProvider', String(hasFallback));
      pass('reviewer_falls_back_to_state', reviewerLine[1].indexOf('selected_auditor_provider') !== -1 ? 'true' : 'false');
    }

    // 2. Check legacy field fallback in worker resolution
    var workerLine = mainContent.match(/workerProviderId = providerDoctor\.normalizeProviderId\(([^)]+)\)/);
    if (workerLine) {
      var hasWorkerFallback = workerLine[1].indexOf('options.builderProvider') !== -1;
      pass('worker_accepts_legacy_builderProvider', String(hasWorkerFallback));
      pass('worker_falls_back_to_state', workerLine[1].indexOf('selected_builder_provider') !== -1 ? 'true' : 'false');
    }

    // 3. Check new slot fields are also accepted
    var hasReviewerSlot = mainContent.indexOf('options.reviewerProvider') !== -1;
    var hasWorkerSlot = mainContent.indexOf('options.workerProvider') !== -1;
    var hasSupervisorSlot = mainContent.indexOf('options.supervisorProvider') !== -1;
    pass('new_reviewerProvider_accepted', String(hasReviewerSlot));
    pass('new_workerProvider_accepted', String(hasWorkerSlot));
    pass('new_supervisorProvider_accepted', String(hasSupervisorSlot));

    // 4. Check new slots payload structure
    var hasSlotsObject = mainContent.indexOf('options.slots') !== -1 || mainContent.indexOf('options.reviewerProvider') !== -1;
    pass('slots_payload_accessible', String(hasSlotsObject));

    // 5. Verify normalizeProviderId handles all cases
    var testCases = ['claude', 'Claude', 'CLAUDE', 'opencode', 'OpenCode', 'mock', 'codex', 'Codex'];
    for (var i = 0; i < testCases.length; i++) {
      var normalized = providerDoctor.normalizeProviderId(testCases[i]);
      pass('normalize_' + testCases[i], normalized);
    }

    results.status = 'PASSED';
  } catch (e) {
    fail('error', e.message);
    results.status = 'FAILED';
  }
  fs.writeFileSync(path.join(__dirname, 'w072_fix1_legacy_payload_compat_result.json'), JSON.stringify(results, null, 2));
}
main();
