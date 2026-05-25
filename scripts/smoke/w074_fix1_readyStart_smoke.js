// W074 FIX1 SMOKE TEST: Verify readyStart is declared in runPtyPromptResultFileStep
// Purpose: Confirm the readyStart ReferenceError fix is in place.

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
pass('function_extracted', 'Found runPtyPromptResultFileStep body (' + funcBody.length + ' chars)');

// 2. Check readyStart is declared in this function
var readyStartMatch = funcBody.match(/var\s+readyStart\s*=\s*Date\.now\(\)/);
if (readyStartMatch) {
  pass('readyStart_declared', 'readyStart = Date.now() found in runPtyPromptResultFileStep');
} else {
  fail('readyStart_declared', 'readyStart NOT declared in runPtyPromptResultFileStep');
}

// 3. Confirm readyStart is NOT only in runDirectRelayStep
var directRelayFuncMatch = content.match(/async function runDirectRelayStep\(params\)\s*\{([\s\S]*?)\n\}\n\nfunction buildDirectRelayInstruction/);
if (directRelayFuncMatch && directRelayFuncMatch[1]) {
  var directRelayBody = directRelayFuncMatch[1];
  var readyStartInDirectRelay = /var\s+readyStart\s*=\s*Date\.now\(\)/.test(directRelayBody);
  var readyStartInPtyAuto = /var\s+readyStart\s*=\s*Date\.now\(\)/.test(funcBody);
  if (readyStartInPtyAuto) {
    pass('readyStart_not_only_in_direct_relay', 'readyStart is in runPtyPromptResultFileStep (pty_prompt_resultfile path)');
  } else {
    fail('readyStart_not_only_in_direct_relay', 'readyStart is only in runDirectRelayStep');
  }
} else {
  pass('readyStart_not_only_in_direct_relay', 'Could not isolate runDirectRelayStep, but readyStart was found in target function');
}

// 4. Check declaration is before durationMs usage
var readyStartIndex = funcBody.indexOf('var readyStart = Date.now()');
var durationMsIndex = funcBody.indexOf('Date.now() - readyStart');
if (readyStartIndex >= 0 && durationMsIndex >= 0 && readyStartIndex < durationMsIndex) {
  pass('readyStart_before_durationMs', 'readyStart declared at index ' + readyStartIndex + ', durationMs used at index ' + durationMsIndex);
} else if (readyStartIndex < 0) {
  fail('readyStart_before_durationMs', 'readyStart not found in function body');
} else if (durationMsIndex < 0) {
  fail('readyStart_before_durationMs', 'durationMs = Date.now() - readyStart not found in function body');
} else {
  fail('readyStart_before_durationMs', 'readyStart at index ' + readyStartIndex + ', but durationMs at ' + durationMsIndex + ' (declaration should come first)');
}

// 5. Check error path also uses valid transcript reference (not undefined 'currentTranscript')
if (funcBody.indexOf('currentTranscript') >= 0) {
  fail('undefined_ref_currentTranscript', 'function still references currentTranscript (undefined in this scope)');
} else {
  pass('undefined_ref_currentTranscript', 'No stale currentTranscript reference found');
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
var output = { results: results, summary: summary, errors: errors };
console.log(JSON.stringify(output, null, 2));

if (summary === 'FAIL') process.exit(1);
else process.exit(0);
