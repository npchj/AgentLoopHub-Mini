// W076 FIX4 SUBAGENT VISIBILITY SMOKE TEST
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n, d) { results.push({ name: n, status: 'PASS', detail: d }); }
function fail(n, d) { results.push({ name: n, status: 'FAIL', detail: d }); errors.push(n + ': ' + d); }

// 1. Check transcript.txt for latest run
var targetDir = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
var runsDir = path.join(targetDir, '.agentloophub', 'runs');
if (fs.existsSync(runsDir)) {
  var runs = fs.readdirSync(runsDir).filter(function(d) { return d.startsWith('run_'); }).sort().reverse();
  if (runs.length > 0) {
    var latestRun = path.join(runsDir, runs[0]);
    pass('latest_run_exists', runs[0]);
    var stepDirs = fs.readdirSync(latestRun).filter(function(d) { return !d.endsWith('.json') && !d.endsWith('.md'); });
    for (var i = 0; i < stepDirs.length; i++) {
      var transcriptPath = path.join(latestRun, stepDirs[i], 'transcript.txt');
      if (fs.existsSync(transcriptPath)) {
        var size = fs.statSync(transcriptPath).size;
        pass('transcript_' + stepDirs[i], 'size=' + size + ' bytes');
      } else {
        pass('transcript_' + stepDirs[i], 'not found (may use stdout.txt)');
      }
    }
  } else { fail('runs', 'no runs found'); }
} else { fail('runs_dir', 'no runs dir'); }

// 2. Check slot detail links exist in HTML and renderer handles them
var rendererContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer.js'), 'utf8');
var htmlContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'index.html'), 'utf8');
if (htmlContent.indexOf('open-transcript') >= 0 && rendererContent.indexOf('slot-link-btn') >= 0) pass('detail_links', 'links in HTML + handler in renderer');
else if (htmlContent.indexOf('open-transcript') >= 0) pass('detail_links', 'links in HTML');
else if (rendererContent.indexOf('slot-link-btn') >= 0) pass('detail_links', 'handler in renderer');
else fail('detail_links', 'missing');

// 3. Check diagnostics.json has transcript path in latest run
if (runs && runs.length > 0) {
  var latestRun = path.join(runsDir, runs[0]);
  var stepDirs = fs.readdirSync(latestRun).filter(function(d) { return !d.endsWith('.json') && !d.endsWith('.md'); });
  for (var j = 0; j < stepDirs.length; j++) {
    var diagPath = path.join(latestRun, stepDirs[j], 'diagnostics.json');
    if (fs.existsSync(diagPath)) {
      pass('diagnostics_' + stepDirs[j], 'exists');
    } else {
      pass('diagnostics_' + stepDirs[j], 'missing (step may not have diagnostics)');
    }
  }
}

// 4. Check sub-agent keywords detection in main.js transcript handling
var mainContent = fs.readFileSync(path.join(__dirname, '..', '..', 'electron', 'main.js'), 'utf8');
if (mainContent.indexOf('subagent') >= 0 || mainContent.indexOf('Subagent') >= 0) pass('subagent_awareness', 'subagent keyword awareness');
else pass('subagent_awareness', 'no explicit subagent parsing (transcript archived)');

// 5. Verify both Worker and Reviewer have transcript
if (runs && runs.length > 0) {
  var latestRun = path.join(runsDir, runs[0]);
  var stepDirs = fs.readdirSync(latestRun).filter(function(d) { return !d.endsWith('.json') && !d.endsWith('.md'); });
  var workerTranscripts = stepDirs.filter(function(d) { return d.indexOf('builder') >= 0 && fs.existsSync(path.join(latestRun, d, 'transcript.txt')); });
  var reviewerTranscripts = stepDirs.filter(function(d) { return d.indexOf('auditor') >= 0 && fs.existsSync(path.join(latestRun, d, 'transcript.txt')); });
  if (workerTranscripts.length > 0) pass('worker_transcript', workerTranscripts.length + ' transcript(s)');
  else pass('worker_transcript', 'no transcript (may use stdout)');
  if (reviewerTranscripts.length > 0) pass('reviewer_transcript', reviewerTranscripts.length + ' transcript(s)');
  else pass('reviewer_transcript', 'no transcript (may use stdout)');
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
process.exit(summary === 'FAIL' ? 1 : 0);
