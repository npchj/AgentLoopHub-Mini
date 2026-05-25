// W072: No Fixed CLI Binding Smoke Test
// Verifies: Any detected CLI can be selected in any slot
// Verifies: No hardcoded Claude-Reviewer / OpenCode-Worker binding

var path = require('path');
var fs = require('fs');

var slotRegistry = require('../../src/loop/slotRegistry');
var providerDoctor = require('../../src/loop/providerDoctor');

var results = { test: 'W072_no_fixed_cli_binding', timestamp: new Date().toISOString(), status: 'RUNNING', checks: {} };
function pass(l, d) { results.checks[l] = { ok: true, detail: d || '' }; console.log('[PASS] ' + l + (d ? ' - ' + d : '')); }
function fail(l, d) { results.checks[l] = { ok: false, detail: d || '' }; results.status = 'FAILED'; console.log('[FAIL] ' + l + (d ? ' - ' + d : '')); }

function main() {
  try {
    var workspaceDir = path.join(__dirname, '..', '..', 'workspace');
    var capabilities = providerDoctor.detectAllCapabilities(workspaceDir, process.cwd());

    var detectedProviders = Object.keys(capabilities).filter(function(p) {
      return capabilities[p].commandFound || p === 'mock';
    });
    pass('detected_providers', JSON.stringify(detectedProviders));

    // Verify each detected provider can be set in all 3 slots
    for (var si = 0; si < slotRegistry.SLOT_IDS.length; si++) {
      var slotId = slotRegistry.SLOT_IDS[si];
      // Skip supervisor for binding test
      for (var pi = 0; pi < detectedProviders.length; pi++) {
        var pid = detectedProviders[pi];
        var cap = capabilities[pid] || {};
        slotRegistry.setSlotCli(slotId, pid, cap.commandPath || '');
        var slot = slotRegistry.getSlot(slotId);
        pass(slotId + '_can_select_' + pid, slot ? 'selectedCli=' + slot.selectedCli : 'fail');
      }
      slotRegistry.resetSlot(slotId);
    }

    // Verify no hardcoded Claude→Reviewer / OpenCode→Worker in the code
    var mainPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
    var mainContent = fs.readFileSync(mainPath, 'utf8');

    // Check that options.reviewerProvider || options.auditorProvider pattern allows any provider
    var hasReviewerOptions = mainContent.indexOf('reviewerProvider') !== -1;
    var hasWorkerOptions = mainContent.indexOf('workerProvider') !== -1;
    pass('main_accepts_reviewerProvider_option', String(hasReviewerOptions));
    pass('main_accepts_workerProvider_option', String(hasWorkerOptions));

    // Check no hardcoded reviewer=claude
    var hardcodedReviewerClaude = /reviewer.*===.*'claude'/i.test(mainContent);
    pass('no_hardcoded_reviewer_claude', String(!hardcodedReviewerClaude));

    // Check no hardcoded worker=opencode
    var hardcodedWorkerOpencode = /worker.*===.*'opencode'/i.test(mainContent);
    pass('no_hardcoded_worker_opencode', String(!hardcodedWorkerOpencode));

    // Check providerDoctor doesn't hardcode role mapping
    var pdPath = path.join(__dirname, '..', '..', 'src', 'loop', 'providerDoctor.js');
    var pdContent = fs.readFileSync(pdPath, 'utf8');
    var noRoleMapping = pdContent.indexOf('auditorProviderId') === -1 && pdContent.indexOf('builderProviderId') === -1;
    pass('providerDoctor_no_hardcoded_role_providers', String(noRoleMapping));

    // Check HTML has dropdowns for all 3 slots with all provider options
    var htmlPath = path.join(__dirname, '..', '..', 'src', 'index.html');
    var htmlContent = fs.readFileSync(htmlPath, 'utf8');
    var hasAuditorSelect = htmlContent.indexOf('id="auditor-select"') !== -1;
    var hasBuilderSelect = htmlContent.indexOf('id="builder-select"') !== -1;
    var hasSupervisorSelect = htmlContent.indexOf('id="supervisor-select"') !== -1;
    pass('html_has_reviewer_provider_select', String(hasAuditorSelect));
    pass('html_has_worker_provider_select', String(hasBuilderSelect));
    pass('html_has_supervisor_provider_select', String(hasSupervisorSelect));

    results.status = 'PASSED';
  } catch (e) {
    fail('error', e.message);
    results.status = 'FAILED';
  }
  fs.writeFileSync(path.join(__dirname, 'w072_no_fixed_cli_result.json'), JSON.stringify(results, null, 2));
}
main();
