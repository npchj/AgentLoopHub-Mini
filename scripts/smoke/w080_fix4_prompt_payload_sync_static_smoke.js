// W080-FIX4: Prompt payload sync static smoke test
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n,d){results.push({name:n,status:'PASS',detail:d});}
function fail(n,d){results.push({name:n,status:'FAIL',detail:d});errors.push(n+': '+d);}

var renderer = fs.readFileSync(path.join(__dirname,'..','..','src','renderer.js'),'utf8');
var main = fs.readFileSync(path.join(__dirname,'..','..','electron','main.js'),'utf8');

// 1. Renderer captures start payload
if (renderer.indexOf('window.__AGLH_LAST_START_PAYLOAD') >= 0) pass('renderer_payload_capture','window.__AGLH_LAST_START_PAYLOAD assigned');
else fail('renderer_payload_capture','missing');

// 2. Renderer logs start_payload_captured event
if (renderer.indexOf('start_payload_captured') >= 0) pass('renderer_event','start_payload_captured event');
else fail('renderer_event','missing');

// 3. Renderer sends totalPrompt in options
if (renderer.indexOf('totalPrompt: promptText') >= 0) pass('renderer_totalPrompt','totalPrompt included in start payload');
else fail('renderer_totalPrompt','totalPrompt not in payload');

// 4. Main logs main_start_payload_received
if (main.indexOf('main_start_payload_received') >= 0) pass('main_event_received','main_start_payload_received event');
else fail('main_event_received','missing');

// 5. Main supports testExpectedToken
if (main.indexOf('testExpectedToken') >= 0) pass('main_testToken','testExpectedToken supported');
else fail('main_testToken','missing');

// 6. Main supports testExpectedFile
if (main.indexOf('testExpectedFile') >= 0) pass('main_testFile','testExpectedFile supported');
else fail('main_testFile','missing');

// 7. Main supports testExpectedSha256
if (main.indexOf('testExpectedSha256') >= 0) pass('main_testSha256','testExpectedSha256 supported');
else fail('main_testSha256','missing');

// 8. Main has mismatch gate
if (main.indexOf('START_PAYLOAD_STALE_OR_MISMATCH') >= 0) pass('main_mismatch_gate','START_PAYLOAD_STALE_OR_MISMATCH gate');
else fail('main_mismatch_gate','missing');

// 9. Main logs payload_mismatch_blocked
if (main.indexOf('payload_mismatch_blocked') >= 0) pass('main_mismatch_event','payload_mismatch_blocked event');
else fail('main_mismatch_event','missing');

// 10. Main computes sha256 for comparison
if (main.indexOf("createHash('sha256')") >= 0) pass('main_sha256','sha256 computation present');
else fail('main_sha256','missing');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
var output = { results, summary, errors };
var reportDir = path.join('C:','MINICS','AGLH_FIX22_REAL_AUTO','.agentloophub','reports');
if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, {recursive: true});
fs.writeFileSync(path.join(reportDir,'w080_fix4_prompt_payload_sync_static_smoke.json'), JSON.stringify(output,null,2));
console.log(JSON.stringify(output,null,2));
process.exit(summary==='FAIL'?1:0);
