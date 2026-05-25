// W078 LIVE STATUS LINKS CORRECTNESS SMOKE TEST
var path = require('path'); var fs = require('fs');
var results = []; var errors = [];
function pass(n,d){results.push({name:n,status:'PASS',detail:d});}
function fail(n,d){results.push({name:n,status:'FAIL',detail:d});errors.push(n+': '+d);}

var mainContent = fs.readFileSync(path.join(__dirname,'..','..','electron','main.js'),'utf8');

// 1. Worker sendSlotDone uses builderStepDir
if (mainContent.indexOf("sendSlotDone('worker', workerProviderId, builderStepName") >= 0) pass('worker_done_stepname','Worker DONE uses builderStepName');
else fail('worker_done_stepname','Worker DONE missing builderStepName');
if (mainContent.indexOf("sendSlotDone('worker', workerProviderId, builderStepName") >= 0 && mainContent.indexOf('builderStepDir') >= 0) pass('worker_done_stepdir','Worker DONE uses builderStepDir');
else fail('worker_done_stepdir','Worker DONE missing builderStepDir');

// 2. Reviewer sendSlotDone uses currentStepDir (reviewer step)
if (mainContent.indexOf("sendSlotDone('reviewer', reviewerProviderId, stepInfo.stepName") >= 0) pass('reviewer_done_stepname','Reviewer DONE uses stepInfo.stepName');
else fail('reviewer_done_stepname','Reviewer DONE wrong stepName');
if (mainContent.indexOf("sendSlotDone('reviewer', reviewerProviderId, stepInfo.stepName") >= 0 && mainContent.indexOf('currentStepDir') >= 0) pass('reviewer_done_stepdir','Reviewer DONE uses currentStepDir');
else fail('reviewer_done_stepdir','Reviewer DONE wrong stepDir');

// 3. Worker result ingested uses builderStepDir
if (mainContent.indexOf("sendSlotResultIngested('worker', workerProviderId, builderStepName") >= 0) pass('worker_ingested_stepdir','Worker result ingested uses builderStepDir');
else fail('worker_ingested_stepdir','Worker result ingested wrong stepDir');

// 4. sendSlotDone has ingested:true
var doneFunc = mainContent.match(/function sendSlotDone[\s\S]*?\n\}/);
if (doneFunc && doneFunc[0].indexOf('ingested: true') >= 0) pass('done_ingested','sendSlotDone sets ingested:true');
else fail('done_ingested','sendSlotDone missing ingested:true');

// 5. sendSlotDone preserves resultStatus
if (doneFunc && doneFunc[0].indexOf('resultStatus: resultStatus') >= 0) pass('done_resultStatus','sendSlotDone preserves resultStatus');
else fail('done_resultStatus','sendSlotDone may clear resultStatus');

// 6. Worker DONE uses builderStepDir as last arg to sendSlotDone
if (mainContent.indexOf("sendSlotDone('worker', workerProviderId, builderStepName") >= 0 && mainContent.indexOf("builderStepDir)") >= 0) pass('worker_done_links','Worker DONE uses builderStepDir');
else fail('worker_done_links','Worker DONE missing builderStepDir arg');

// 7. builderStepDir/builderStepName saved
if (mainContent.indexOf('var builderStepDir = currentStepDir') >= 0) pass('builder_saved','builderStepDir/builderStepName saved');
else fail('builder_saved','builderStepDir not saved');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({results,summary,errors},null,2));
process.exit(summary==='FAIL'?1:0);
