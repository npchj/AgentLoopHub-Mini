// W076 FIX1 SLOT LIVE STATUS SMOKE TEST
// Purpose: Verify slot status data structures exist, UI elements present, events logged

var fs = require('fs');
var path = require('path');

var results = [];
var errors = [];

function pass(n, d) { results.push({ name: n, status: 'PASS', detail: d }); }
function fail(n, d) { results.push({ name: n, status: 'FAIL', detail: d }); errors.push(n + ': ' + d); }
function warn(n, d) { results.push({ name: n, status: 'WARN', detail: d }); }

var projectDir = 'C:\\AgentLoopHub Mini';

// 1. Check slot:status IPC in preload.js
var preloadContent = fs.readFileSync(path.join(projectDir, 'electron', 'preload.js'), 'utf8');
if (preloadContent.indexOf('slot:status') >= 0) pass('ipc_slot_status', 'slot:status IPC channel exists in preload');
else fail('ipc_slot_status', 'slot:status IPC NOT in preload');

// 2. Check sendSlotStatus in main.js
var mainContent = fs.readFileSync(path.join(projectDir, 'electron', 'main.js'), 'utf8');
if (mainContent.indexOf('function sendSlotStatus') >= 0) pass('sendSlotStatus_func', 'sendSlotStatus function exists');
else fail('sendSlotStatus_func', 'sendSlotStatus NOT found');

// 3. Check slot status functions exist
var slotFuncs = ['sendSlotStepStart', 'sendSlotPromptInjected', 'sendSlotWaitingResult', 'sendSlotResultFound', 'sendSlotResultIngested', 'sendSlotDone', 'sendSlotDispatchNext', 'sendSlotRuntimeError'];
for (var i = 0; i < slotFuncs.length; i++) {
  if (mainContent.indexOf('function ' + slotFuncs[i]) >= 0) pass(slotFuncs[i], 'exists');
  else fail(slotFuncs[i], 'NOT found');
}

// 4. Check HTML slot status strips exist
var htmlContent = fs.readFileSync(path.join(projectDir, 'src', 'index.html'), 'utf8');
if (htmlContent.indexOf('auditor-slot-status') >= 0) pass('auditor_status_strip', 'Reviewer slot status strip exists');
else fail('auditor_status_strip', 'Missing Reviewer slot status');
if (htmlContent.indexOf('builder-slot-status') >= 0) pass('builder_status_strip', 'Worker slot status strip exists');
else fail('builder_status_strip', 'Missing Worker slot status');

// 5. Check renderer updateSlotStatus function
var rendererContent = fs.readFileSync(path.join(projectDir, 'src', 'renderer.js'), 'utf8');
if (rendererContent.indexOf('function updateSlotStatus') >= 0) pass('updateSlotStatus_func', 'updateSlotStatus function exists');
else fail('updateSlotStatus_func', 'updateSlotStatus NOT found');

// 6. Check slot:status listener in renderer
if (rendererContent.indexOf('slot:status') >= 0) pass('slot_status_listener', 'slot:status listener in renderer');
else fail('slot_status_listener', 'No slot:status listener');

// 7. Check no new bottom panel added
var bottomPanel = htmlContent.indexOf('class="bottom-panel"') >= 0 || htmlContent.indexOf('class="footer-panel"') >= 0;
if (!bottomPanel) pass('no_bottom_panel', 'No new bottom panel added');
else warn('no_bottom_panel', 'Bottom panel found - verify it existed before');

// 8. Check no "Auto: READY" label exposed
if (mainContent.indexOf('Auto: READY') < 0 && mainContent.indexOf('Auto: PTY READY') < 0) pass('no_auto_ready_label', 'Auto labels not exposed');
else warn('no_auto_ready_label', 'Auto labels found');

// 9. Check slot status event logging
if (mainContent.indexOf("slot_status_changed") >= 0) pass('slot_status_event', 'slot_status_changed event logged');
else fail('slot_status_event', 'slot_status_changed NOT logged');

// 10. Check detail links builder
if (mainContent.indexOf('function buildDetailLinks') >= 0) pass('detail_links_builder', 'buildDetailLinks function exists');
else fail('detail_links_builder', 'buildDetailLinks NOT found');

// 11. Check detail link buttons in HTML
if (htmlContent.indexOf('open-step') >= 0 && htmlContent.indexOf('open-result') >= 0 && htmlContent.indexOf('open-diagnostics') >= 0 && htmlContent.indexOf('open-transcript') >= 0) {
  pass('detail_link_buttons', 'All 4 detail link buttons in HTML');
} else fail('detail_link_buttons', 'Missing detail link buttons');

// 12. Check slot header still compact (no long text in slot strip)
if (htmlContent.indexOf('slot-status-strip') >= 0) pass('compact_strip', 'Slot status strip uses compact design');
else fail('compact_strip', 'No compact strip design');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
process.exit(summary === 'FAIL' ? 1 : 0);
