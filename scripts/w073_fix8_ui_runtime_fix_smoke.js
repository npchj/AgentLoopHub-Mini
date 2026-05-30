// W073-FIX8: UI header restore + runtime fix + auto adapter E2E smoke
var pd = require('../src/loop/providerDoctor.js');
var path = require('path');
var fs = require('fs');
var os = require('os');

var passCount = 0;
var failCount = 0;
function test(name, fn) {
  try {
    var r = fn();
    if (r === true || r === undefined) { console.log('PASS: ' + name); passCount++; }
    else { console.log('FAIL: ' + name + ' - ' + r); failCount++; }
  } catch (e) { console.log('FAIL: ' + name + ' - ERROR: ' + e.message); failCount++; }
}

console.log('===== W073-FIX8 UI Header + Runtime Fix Smoke =====\n');

// ============================================
// TEST 1: UI header - auto-status hidden
// ============================================
test('1a: auto-status CSS has display:none', function() {
  var css = fs.readFileSync(path.join(__dirname, '..', 'src', 'style.css'), 'utf8');
  if (!css.includes('.auto-status')) return 'auto-status CSS rule missing';
  if (!css.includes('display: none')) return 'display:none not set on auto-status';
});

test('1b: updateAutoStatus sets display:none', function() {
  var rjs = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer.js'), 'utf8');
  if (!rjs.includes("el.style.display = 'none'")) return 'display:none not in updateAutoStatus';
});

test('1c: No Auto: READY visible text in renderer', function() {
  var rjs = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer.js'), 'utf8');
  var lines = rjs.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if ((line.includes('Auto: READY') || line.includes('Auto: PTY READY') || line.includes('Auto: N/A') || line.includes('Auto: unavailable')) &&
        !line.trim().startsWith('//') && !line.trim().startsWith('*') && !line.includes('select.title')) {
      return 'Auto text in renderer at line ' + (i+1) + ': ' + line.trim();
    }
  }
});

// ============================================
// TEST 2: Runtime - runPtyPromptResultFileStep is top-level
// ============================================
test('2a: runPtyPromptResultFileStep is top-level function', function() {
  var main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  var drStart = main.indexOf('function buildDirectRelayInstruction');
  var drEnd = main.indexOf('\n}\n', drStart);
  if (drEnd === -1) drEnd = drStart + 500;
  var ptyIdx = main.indexOf('function runPtyPromptResultFileStep');
  if (ptyIdx === -1) return 'function not found';
  if (ptyIdx < drStart + 400) return 'may still be inside buildDirectRelayInstruction (ptyIdx=' + ptyIdx + ' drStart=' + drStart + ')';
});

test('2b: buildDirectRelayInstruction is short', function() {
  var main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  var drStart = main.indexOf('function buildDirectRelayInstruction');
  var nextFn = main.indexOf('async function runPtyPromptResultFileStep');
  var drBody = main.slice(drStart, nextFn);
  var lines = drBody.split('\n').length;
  if (lines > 25) return 'buildDirectRelayInstruction too long (' + lines + ' lines) - corruption suspected';
});

test('2c: buildDirectRelayInstruction body is correct', function() {
  var main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  var drStart = main.indexOf('function buildDirectRelayInstruction');
  var drBodyEnd = main.indexOf('\n}', drStart);
  if (drBodyEnd === -1) drBodyEnd = main.indexOf('\n\n', drStart);
  var body = main.slice(drStart, drBodyEnd + 2);
  if (!body.includes('Read this task file and execute it exactly')) return 'original content missing';
  // Only check inside actual function braces, not between functions
  var braceOpen = body.indexOf('{');
  var braceClose = body.lastIndexOf('}');
  var fnBody = body.slice(braceOpen, braceClose);
  if (fnBody.includes('PTY PROMPT RESULT')) return 'adapter comment inside function body - nesting!';
  if (fnBody.includes('async function ')) return 'nested async function found in buildDirectRelayInstruction';
});

// ============================================
// TEST 3: Core logic preserved
// ============================================
test('3a: autoCapable logic works', function() {
  var r = pd.isAutoCapable('opencode', false, 'pty_prompt_resultfile', 'unknown');
  if (r !== true) return 'expected true, got ' + r;
});

test('3b: buildPtyAutoInstruction exists', function() {
  var main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  if (!main.includes('function buildPtyAutoInstruction')) return 'function missing';
});

test('3c: pty_prompt_resultfile dispatch in main.js', function() {
  var main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  if (!main.includes("executionMode === 'pty_prompt_resultfile'")) return 'dispatch missing';
});

test('3d: Claude regression preserved', function() {
  var caps = pd.detectAllCapabilities('.', process.cwd());
  if (caps.claude.oneShotReady !== true) return 'Claude oneShotReady broken';
  if (caps.claude.automationAdapter !== 'claude_print') return 'Claude adapter changed';
});

// ============================================
// TEST 4: Goose path
// ============================================
test('4a: Goose path exact', function() {
  var caps = pd.detectAllCapabilities('.', process.cwd());
  var gp = caps.goose.commandPath;
  var expected = path.join(os.homedir(), '.local', 'bin', 'goose.exe');
  if (path.normalize(gp || '') !== path.normalize(expected)) return 'path mismatch: ' + gp;
});

// ============================================
// TEST 5: Send strategy
// ============================================
test('5a: OpenCode sendStrategy', function() {
  var s = pd.getProviderSendStrategy('opencode');
  if (s.adapter !== 'pty_prompt_resultfile') return 'wrong adapter: ' + s.adapter;
  if (s.pasteMode !== 'write') return 'wrong pasteMode';
});

// ============================================
// TEST 6: Exports
// ============================================
test('6a: ProviderDoctor exports', function() {
  if (typeof pd.detectAutomationAdapter !== 'function') return 'detectAutomationAdapter missing';
  if (typeof pd.isAutoCapable !== 'function') return 'isAutoCapable missing';
  if (typeof pd.getProviderSendStrategy !== 'function') return 'getProviderSendStrategy missing';
});

console.log('\n===== RESULTS: ' + passCount + ' passed, ' + failCount + ' failed =====');
process.exit(failCount > 0 ? 1 : 0);
