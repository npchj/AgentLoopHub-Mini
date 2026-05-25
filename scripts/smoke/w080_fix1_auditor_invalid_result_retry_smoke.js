// W080-FIX1: Auditor invalid result retry smoke test
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n,d){results.push({name:n,status:'PASS',detail:d});}
function fail(n,d){results.push({name:n,status:'FAIL',detail:d});errors.push(n+': '+d);}

var mainContent = fs.readFileSync(path.join(__dirname,'..','..','electron','main.js'),'utf8');

// 1. Retry loop exists
if (mainContent.indexOf('maxAuditRetries') >= 0) pass('retry_var','maxAuditRetries variable exists');
else fail('retry_var','no maxAuditRetries');

// 2. Retry count = 3
if (mainContent.indexOf('maxAuditRetries = 3') >= 0) pass('retry_count_3','max 3 retries');
else fail('retry_count_3','retry count not 3');

// 3. Invalid result detection
if (mainContent.indexOf('auditor_result_invalid') >= 0) pass('invalid_event','auditor_result_invalid event');
else fail('invalid_event','no auditor_result_invalid');

// 4. Retry dispatched event
if (mainContent.indexOf('auditor_retry_dispatched') >= 0) pass('retry_event','auditor_retry_dispatched event');
else fail('retry_event','no auditor_retry_dispatched');

// 5. Retry exhausted event
if (mainContent.indexOf('auditor_retry_exhausted') >= 0) pass('exhausted_event','auditor_retry_exhausted event');
else fail('exhausted_event','no auditor_retry_exhausted');

// 6. Invalid result saved
if (mainContent.indexOf('invalid_result.json') >= 0) pass('invalid_saved','invalid_result.json saved');
else fail('invalid_saved','invalid result not saved');

// 7. Correction note in retry prompt
if (mainContent.indexOf('YOUR LAST RESULT WAS INVALID') >= 0 || mainContent.indexOf('CORRECTION') >= 0) pass('correction_note','Correction note present');
else fail('correction_note','no correction note');

// 8. Retry step naming
if (mainContent.indexOf('_retry_') >= 0) pass('retry_stepname','Retry step naming pattern found');
else fail('retry_stepname','no retry step naming');

// 9. Only HUMAN_REQUIRED after exhaustion
if (mainContent.indexOf('retries exhausted') >= 0) pass('exhausted_msg','Exhaustion message present');
else fail('exhausted_msg','no exhaustion message');

// 10. validateAuditorReviewResult called
if (mainContent.indexOf('validateAuditorReviewResult') >= 0) pass('validation_called','validateAuditorReviewResult used in retry');
else fail('validation_called','validation not called in retry');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({results,summary,errors},null,2));
process.exit(summary==='FAIL'?1:0);
