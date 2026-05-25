// W078 CONTROL ROW OVERFLOW SMOKE TEST
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n,d){results.push({name:n,status:'PASS',detail:d});}
function fail(n,d){results.push({name:n,status:'FAIL',detail:d});errors.push(n+': '+d);}

var cssContent = fs.readFileSync(path.join(__dirname,'..','..','src','style.css'),'utf8');
var htmlContent = fs.readFileSync(path.join(__dirname,'..','..','src','index.html'),'utf8');

// 1. Monitor interval select has max-width
if (cssContent.indexOf('.monitor-interval-select') >= 0) {
  var misBlock = cssContent.match(/\.monitor-interval-select\s*\{[^}]*\}/) || [''];
  if (misBlock[0].indexOf('max-width') >= 0) pass('select_max_width','Monitor select has max-width');
  else fail('select_max_width','Monitor select missing max-width');
  if (misBlock[0].indexOf('margin-right') >= 0) pass('select_margin','Monitor select has margin-right');
  else fail('select_margin','Monitor select missing margin-right');
  if (misBlock[0].indexOf('flex: 1') < 0) pass('select_no_flex1','Monitor select NOT flex:1');
  else fail('select_no_flex1','Monitor select has flex:1');
} else fail('select_css','.monitor-interval-select not in CSS');

// 2. W079: Switched from grid to flex layout to prevent overflow
if (cssContent.indexOf('display: flex') >= 0 && cssContent.indexOf('white-space: nowrap') >= 0) pass('flex_layout', 'Row uses flex layout (grid replaced to fix overflow)');
else fail('flex_layout', 'Row missing flex layout');

// 3. Control row has min-width:0
if (cssContent.indexOf('.supervisor-status-row-compact') >= 0) {
  var rowBlock = cssContent.match(/\.supervisor-status-row-compact\s*\{[^}]*\}/) || [''];
  if (rowBlock[0].indexOf('min-width: 0') >= 0) pass('row_minwidth','Row has min-width:0');
  else fail('row_minwidth','Row missing min-width:0');
}

// 4. No new bottom panel
if (htmlContent.indexOf('class="bottom-panel"') < 0 && htmlContent.indexOf('class="footer-panel"') < 0) pass('no_bottom_panel','No bottom panel');
else fail('no_bottom_panel','Bottom panel found');

// 5. Auto READY still hidden
if (htmlContent.indexOf('Auto: READY') < 0) pass('auto_ready_hidden','Auto: READY not exposed');
else fail('auto_ready_hidden','Auto: READY exposed');

// 6. Select arrow has padding-right clearance
if (cssContent.indexOf('padding: 3px 18px 3px 5px') >= 0) pass('select_arrow_clearance','Select has right padding for arrow');
else fail('select_arrow_clearance','Select missing arrow clearance');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({results,summary,errors},null,2));
process.exit(summary==='FAIL'?1:0);
