// W079 DOM PROBE: Monitor interval control row overflow check
// Purpose: Use DOM/bounding-box measurements to verify the monitor interval select
// is NOT overflowed/clipped. Does NOT require visual inspection of screenshots.
//
// Usage: Run this script from the Electron main process, or inject via
// webContents.executeJavaScript() when the renderer is loaded.
// Output JSON to: C:\MINICS\AGLH_FIX22_REAL_AUTO\.agentloophub\reports\w079_gui_probe.json

var results = [];
var failures = [];

function pass(name, detail) { results.push({ check: name, status: 'PASS', detail: detail }); }
function fail(name, detail) { results.push({ check: name, status: 'FAIL', detail: detail }); failures.push(name); }
function warn(name, detail) { results.push({ check: name, status: 'WARN', detail: detail }); }

// 1. Find elements
var supervisorRow = document.querySelector('.supervisor-status-row-compact.monitor-interval-control');
if (!supervisorRow) {
  fail('supervisor_row_found', 'Cannot find .supervisor-status-row-compact.monitor-interval-control');
  return report();
}
pass('supervisor_row_found', 'Found supervisor control row');

var select = document.getElementById('supervisor-monitor-interval');
if (!select) {
  fail('select_found', 'Cannot find #supervisor-monitor-interval');
  return report();
}
pass('select_found', 'Found monitor interval select (value=' + (select.value || '?') + ')');

// 2. Get bounding rectangles
var parentRect = supervisorRow.getBoundingClientRect();
var selectRect = select.getBoundingClientRect();

// 3. Get computed styles
var selectStyle = window.getComputedStyle(select);
var parentStyle = window.getComputedStyle(supervisorRow);

// 4. Check select width
if (selectRect.width >= 80) pass('select_width_min', 'select width=' + Math.round(selectRect.width) + 'px >= 80');
else fail('select_width_min', 'select width=' + Math.round(selectRect.width) + 'px < 80');

if (selectRect.width <= 120) pass('select_width_max', 'select width=' + Math.round(selectRect.width) + 'px <= 120');
else warn('select_width_max', 'select width=' + Math.round(selectRect.width) + 'px > 120 (may be wider than expected)');

// 5. Check select is within parent bounds
var rightMargin = parentRect.right - selectRect.right;
if (rightMargin >= 8) pass('select_right_margin', 'right margin=' + Math.round(rightMargin) + 'px >= 8');
else fail('select_right_margin', 'right margin=' + Math.round(rightMargin) + 'px < 8 (select may be clipped)');

if (selectRect.left >= parentRect.left) pass('select_left_in_bounds', 'select left=' + Math.round(selectRect.left) + ' >= parent left=' + Math.round(parentRect.left));
else fail('select_left_in_bounds', 'select extends left of parent');

if (selectRect.top >= parentRect.top) pass('select_top_in_bounds', 'select top=' + Math.round(selectRect.top) + ' >= parent top=' + Math.round(parentRect.top));
else fail('select_top_in_bounds', 'select extends above parent');

if (selectRect.bottom <= parentRect.bottom + 10) pass('select_bottom_in_bounds', 'select bottom=' + Math.round(selectRect.bottom) + ' <= parent bottom=' + Math.round(parentRect.bottom) + ' + 10');
else warn('select_bottom_in_bounds', 'select may wrap to next line (bottom=' + Math.round(selectRect.bottom) + ' > parent=' + Math.round(parentRect.bottom) + ')');

// 6. Check no horizontal overflow
var hasScroll = supervisorRow.scrollWidth > supervisorRow.clientWidth + 2;
if (!hasScroll) pass('no_horizontal_overflow', 'parent scrollWidth=' + supervisorRow.scrollWidth + ' <= clientWidth=' + supervisorRow.clientWidth);
else fail('no_horizontal_overflow', 'parent has horizontal overflow: scrollWidth=' + supervisorRow.scrollWidth + ' > clientWidth=' + supervisorRow.clientWidth);

// 7. Check select is visible
if (selectStyle.display !== 'none') pass('select_display', 'select display=' + selectStyle.display + ' (not none)');
else fail('select_display', 'select is display:none');

if (selectStyle.visibility !== 'hidden') pass('select_visibility', 'select visibility=' + selectStyle.visibility + ' (not hidden)');
else fail('select_visibility', 'select is visibility:hidden');

// 8. Check select is NOT flex:1 or width:100% that would blow out
if (selectStyle.flexGrow === '0' || selectStyle.flex === '0 0 auto') pass('select_no_flex_grow', 'select flexGrow=' + selectStyle.flexGrow + ' (not flex:1)');
else warn('select_no_flex_grow', 'select flexGrow=' + selectStyle.flexGrow + ' (may stretch)');

// 9. Check parent has min-width:0 protection
if (parentStyle.minWidth === '0px' || parentStyle.minWidth === '0' || parentStyle.minWidth.indexOf('0') === 0) pass('parent_minwidth_zero', 'parent minWidth=' + parentStyle.minWidth);
else warn('parent_minwidth_zero', 'parent minWidth=' + parentStyle.minWidth + ' (should be 0)');

// 10. Check no bottom panel violation
var bottomPanel = document.querySelector('.bottom-panel, .footer-panel');
if (!bottomPanel) pass('no_bottom_panel', 'No bottom panel found');
else fail('no_bottom_panel', 'Found bottom panel: ' + (bottomPanel.className || ''));

// 11. Check Auto: READY not exposed
var autoReadyEl = document.querySelector('.auto-status');
if (autoReadyEl && autoReadyEl.style.display === 'none') pass('auto_ready_hidden', 'Auto status is display:none');
else if (autoReadyEl) warn('auto_ready_hidden', 'Auto status is visible');
else pass('auto_ready_hidden', 'No auto-status element found');

function report() {
  var passed = failures.length === 0;
  var output = {
    generated_at: new Date().toISOString(),
    pass: passed,
    totalChecks: results.length,
    passedChecks: results.filter(function(r) { return r.status === 'PASS'; }).length,
    failedChecks: results.filter(function(r) { return r.status === 'FAIL'; }).length,
    warnChecks: results.filter(function(r) { return r.status === 'WARN'; }).length,
    reasons: failures,
    parentRect: { left: parentRect ? Math.round(parentRect.left) : null, top: parentRect ? Math.round(parentRect.top) : null, width: parentRect ? Math.round(parentRect.width) : null, height: parentRect ? Math.round(parentRect.height) : null, right: parentRect ? Math.round(parentRect.right) : null, bottom: parentRect ? Math.round(parentRect.bottom) : null },
    selectRect: { left: selectRect ? Math.round(selectRect.left) : null, top: selectRect ? Math.round(selectRect.top) : null, width: selectRect ? Math.round(selectRect.width) : null, height: selectRect ? Math.round(selectRect.height) : null, right: selectRect ? Math.round(selectRect.right) : null, bottom: selectRect ? Math.round(selectRect.bottom) : null },
    computedStyle: selectStyle ? {
      display: selectStyle.display,
      visibility: selectStyle.visibility,
      flex: selectStyle.flex,
      flexGrow: selectStyle.flexGrow,
      maxWidth: selectStyle.maxWidth,
      minWidth: selectStyle.minWidth,
      width: selectStyle.width,
      paddingRight: selectStyle.paddingRight,
      marginRight: selectStyle.marginRight,
      overflow: parentStyle ? parentStyle.overflow : null
    } : null,
    selectRightMarginPx: Math.round(rightMargin || 0),
    hasHorizontalOverflow: hasScroll || false,
    results: results
  };
  console.log(JSON.stringify(output, null, 2));
  return output;
}

return report();
