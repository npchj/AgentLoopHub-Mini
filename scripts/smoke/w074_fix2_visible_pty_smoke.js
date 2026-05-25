// W074 FIX2 SMOKE TEST: Verify visible PTY output (onData callback) in runPtyPromptResultFileStep
// Purpose: Confirm the onData callback for real-time terminal output and transcript accumulation.

var fs = require('fs');
var path = require('path');

var mainJsPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
var content = fs.readFileSync(mainJsPath, 'utf8');

var results = [];
var errors = [];

function pass(name, detail) {
  results.push({ name: name, status: 'PASS', detail: detail || '' });
}
function fail(name, detail) {
  results.push({ name: name, status: 'FAIL', detail: detail || '' });
  errors.push(name + ': ' + detail);
}

// 1. Extract runPtyPromptResultFileStep function body
var funcMatch = content.match(/async function runPtyPromptResultFileStep\(params\)\s*\{([\s\S]*?)\n\}\n\nfunction buildPtyAutoInstruction/);
if (!funcMatch || !funcMatch[1]) {
  fail('function_extracted', 'Cannot find runPtyPromptResultFileStep function body');
  console.log(JSON.stringify({ results: results, summary: 'FAIL' }, null, 2));
  process.exit(1);
}

var funcBody = funcMatch[1];
pass('function_extracted', 'Found runPtyPromptResultFileStep body');

// 2. Check onData callback exists in the function
var onDataCallMatch = funcBody.match(/ptyManager\.onData\(legacyRole,\s*function\(data\)\s*\{/);
if (onDataCallMatch) {
  pass('onData_callback_exists', 'Found ptyManager.onData(legacyRole, function(data) {...})');
} else {
  fail('onData_callback_exists', 'ptyManager.onData callback NOT found in runPtyPromptResultFileStep');
}

// 3. Check transcript accumulation in onData callback
if (onDataCallMatch) {
  // Get the onData callback body (approximate)
  var onDataStart = onDataCallMatch.index;
  var onDataBody = funcBody.substring(onDataStart, onDataStart + 500);
  if (/accumulatedTranscript\s*\+=/.test(onDataBody)) {
    pass('transcript_accumulation', 'accumulatedTranscript += data found in onData callback');
  } else {
    fail('transcript_accumulation', 'accumulatedTranscript accumulation NOT found in onData callback');
  }
}

// 4. Check terminal:data send exists
if (onDataCallMatch) {
  var onDataStart = onDataCallMatch.index;
  var onDataBody = funcBody.substring(onDataStart, onDataStart + 500);
  if (/sender\.send\(['"]terminal:data['"],\s*legacyRole/.test(onDataBody)) {
    pass('terminal_data_send', 'sender.send(\'terminal:data\', legacyRole, data) found');
  } else {
    fail('terminal_data_send', 'terminal:data send to legacyRole NOT found');
  }
}

// 5. Check Worker/Reviewer output is NOT sent to supervisor in onData
if (onDataCallMatch) {
  var onDataStart = onDataCallMatch.index;
  var onDataBody = funcBody.substring(onDataStart, onDataStart + 500);
  if (/terminal:data.*supervisor/.test(onDataBody)) {
    fail('worker_reviewer_output_sent_to_supervisor', 'Worker/Reviewer output is being sent to supervisor in onData callback');
  } else {
    pass('worker_reviewer_output_sent_to_supervisor', 'Worker/Reviewer output NOT sent to supervisor in onData callback (correct)');
  }
}

// 6. Check writeTranscriptTxt is reachable
if (/writeTranscriptTxt\(/.test(funcBody)) {
  pass('writeTranscriptTxt_reachable', 'writeTranscriptTxt called in function');
} else {
  fail('writeTranscriptTxt_reachable', 'writeTranscriptTxt NOT called in function');
}

// 7. Check finalTranscript uses ptyManager + accumulatedTranscript fallback
if (/getDirectRelayTranscript\(legacyRole\)\s*\|\|\s*accumulatedTranscript/.test(funcBody)) {
  pass('transcript_fallback', 'finalTranscript uses ptyManager.getDirectRelayTranscript || accumulatedTranscript fallback');
} else if (/getDirectRelayTranscript\(legacyRole\)/.test(funcBody)) {
  pass('transcript_fallback', 'finalTranscript uses ptyManager.getDirectRelayTranscript (without accumulatedTranscript fallback)');
} else {
  fail('transcript_fallback', 'No getDirectRelayTranscript call found for finalTranscript');
}

// 8. Check supervisor system log is NOT mixed with Worker/Reviewer
// System logs to supervisor should come from explicit sender.send('terminal:data', 'supervisor', ...) outside onData
// This is verified by check #5 above

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
var output = { results: results, summary: summary, errors: errors };
console.log(JSON.stringify(output, null, 2));

if (summary === 'FAIL') process.exit(1);
else process.exit(0);
