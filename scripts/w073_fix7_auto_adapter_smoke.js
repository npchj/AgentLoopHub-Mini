// W073-FIX7: Auto adapter + visible execution + UI header smoke test
const pd = require('../src/loop/providerDoctor.js');
const path = require('path');
const fs = require('fs');
const os = require('os');

var passCount = 0;
var failCount = 0;
var tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }

function runAllTests() {
  console.log('===== W073-FIX7 Auto Adapter Smoke Test =====\n');
  tests.forEach(function(t) {
    try {
      var result = t.fn();
      if (result === true || result === undefined || result === 'ok') {
        console.log('PASS: ' + t.name);
        passCount++;
      } else {
        console.log('FAIL: ' + t.name + ' - ' + result);
        failCount++;
      }
    } catch (e) {
      console.log('FAIL: ' + t.name + ' - ERROR: ' + e.message);
      failCount++;
    }
  });
  console.log('\n===== RESULTS: ' + passCount + ' passed, ' + failCount + ' failed =====');
  process.exit(failCount > 0 ? 1 : 0);
}

// Test 1: autoCapable logic
test('Test 1: OpenCode autoCapable with pty_prompt_resultfile', function() {
  var result = pd.isAutoCapable('opencode', false, 'pty_prompt_resultfile', 'unknown');
  if (result !== true) return 'expected true, got ' + result;
});

test('Test 1b: OpenCode autoCapable blocked when setup_required', function() {
  var result = pd.isAutoCapable('opencode', false, 'pty_prompt_resultfile', 'setup_required');
  if (result !== false) return 'expected false, got ' + result;
});

test('Test 1c: Codex autoCapable blocked when login_required', function() {
  var result = pd.isAutoCapable('codex', false, 'pty_prompt_resultfile', 'login_required');
  if (result !== false) return 'expected false, got ' + result;
});

test('Test 1d: Goose autoCapable when unknown config', function() {
  var result = pd.isAutoCapable('goose', false, 'pty_prompt_resultfile', 'unknown');
  if (result !== true) return 'expected true, got ' + result;
});

test('Test 1e: Aider autoCapable blocked when model_required', function() {
  var result = pd.isAutoCapable('aider', false, 'pty_prompt_resultfile', 'model_required');
  if (result !== false) return 'expected false, got ' + result;
});

test('Test 1f: Claude autoCapable with oneShotReady', function() {
  var result = pd.isAutoCapable('claude', true, 'claude_print', 'unknown');
  if (result !== true) return 'expected true, got ' + result;
});

test('Test 1g: Mock always autoCapable', function() {
  var result = pd.isAutoCapable('mock', false, 'mock_internal', 'test_only');
  if (result !== true) return 'expected true, got ' + result;
});

// Test 2: automationAdapter assignment
test('Test 2a: OpenCode gets pty_prompt_resultfile adapter', function() {
  var adapter = pd.detectAutomationAdapter('opencode', false, 'unknown', true);
  if (adapter !== 'pty_prompt_resultfile') return 'expected pty_prompt_resultfile, got ' + adapter;
});

test('Test 2b: Claude with oneShotReady gets claude_print', function() {
  var adapter = pd.detectAutomationAdapter('claude', true, 'unknown', true);
  if (adapter !== 'claude_print') return 'expected claude_print, got ' + adapter;
});

test('Test 2c: Codex gets pty_prompt_resultfile', function() {
  var adapter = pd.detectAutomationAdapter('codex', false, 'unknown', true);
  if (adapter !== 'pty_prompt_resultfile') return 'expected pty_prompt_resultfile, got ' + adapter;
});

test('Test 2d: Goose gets pty_prompt_resultfile', function() {
  var adapter = pd.detectAutomationAdapter('goose', false, 'unknown', true);
  if (adapter !== 'pty_prompt_resultfile') return 'expected pty_prompt_resultfile, got ' + adapter;
});

test('Test 2e: AGY gets pty_prompt_resultfile', function() {
  var adapter = pd.detectAutomationAdapter('agy', false, 'unknown', true);
  if (adapter !== 'pty_prompt_resultfile') return 'expected pty_prompt_resultfile, got ' + adapter;
});

test('Test 2f: Custom gets custom_pty_prompt_resultfile when command found', function() {
  var adapter = pd.detectAutomationAdapter('custom', false, 'not_configured', true);
  if (adapter !== 'custom_pty_prompt_resultfile') return 'expected custom_pty_prompt_resultfile, got ' + adapter;
});

test('Test 2g: Custom gets none when no command', function() {
  var adapter = pd.detectAutomationAdapter('custom', false, 'not_configured', false);
  if (adapter !== 'none') return 'expected none, got ' + adapter;
});

// Test 3: sendStrategy
test('Test 3a: OpenCode sendStrategy adapter is pty_prompt_resultfile', function() {
  var s = pd.getProviderSendStrategy('opencode');
  if (s.adapter !== 'pty_prompt_resultfile') return 'wrong adapter: ' + s.adapter;
  if (s.pasteMode !== 'write') return 'wrong pasteMode: ' + s.pasteMode;
});

test('Test 3b: Goose sendStrategy has pasteMode=write', function() {
  var s = pd.getProviderSendStrategy('goose');
  if (s.pasteMode !== 'write') return 'wrong pasteMode: ' + s.pasteMode;
});

test('Test 3c: Goose sendStrategy commandHint exists', function() {
  var s = pd.getProviderSendStrategy('goose');
  if (!s.commandHint || s.commandHint.length < 5) return 'commandHint missing or too short';
});

test('Test 3d: Claude sendStrategy adapter is claude_print', function() {
  var s = pd.getProviderSendStrategy('claude');
  if (s.adapter !== 'claude_print') return 'wrong adapter: ' + s.adapter;
});

// Test 4: Full capability detection
test('Test 4a: OpenCode autoCapable in detectAllCapabilities', function() {
  var caps = pd.detectAllCapabilities('.', process.cwd());
  if (!caps.opencode) return 'opencode not in caps';
  if (caps.opencode.autoCapable !== true) return 'expected autoCapable=true, got ' + caps.opencode.autoCapable;
  if (caps.opencode.automationAdapter !== 'pty_prompt_resultfile') return 'expected pty_prompt_resultfile, got ' + caps.opencode.automationAdapter;
  if (!caps.opencode.sendStrategy) return 'sendStrategy missing';
});

test('Test 4b: Claude autoCapable in detectAllCapabilities', function() {
  var caps = pd.detectAllCapabilities('.', process.cwd());
  if (caps.claude.autoCapable !== true) return 'expected autoCapable=true, got ' + caps.claude.autoCapable;
});

test('Test 4c: Custom autoCapable=false in detectAllCapabilities', function() {
  var caps = pd.detectAllCapabilities('.', process.cwd());
  if (caps.custom.autoCapable !== false) return 'expected autoCapable=false, got ' + caps.custom.autoCapable;
  if (caps.custom.automationAdapter !== 'none') return 'expected none, got ' + caps.custom.automationAdapter;
});

test('Test 4d: Mock autoCapable=true in detectAllCapabilities', function() {
  var caps = pd.detectAllCapabilities('.', process.cwd());
  if (caps.mock.autoCapable !== true) return 'expected autoCapable=true, got ' + caps.mock.autoCapable;
});

// Test 5: Goose path exact
test('Test 5: Goose commandPath is exact expected path', function() {
  var expected = path.join(os.homedir(), '.local', 'bin', 'goose.exe');
  var caps = pd.detectAllCapabilities('.', process.cwd());
  var goosePath = caps.goose.commandPath;
  if (!goosePath) return 'Goose path not found';
  if (path.normalize(goosePath) !== path.normalize(expected)) return 'Goose path mismatch: got ' + goosePath + ', expected ' + expected;
});

// Test 6: Renderer.js UI logic
test('Test 6a: updateOneshotBlockedWarning no longer creates long INFO text', function() {
  var code = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer.js'), 'utf8');
  if (code.includes('Auto one-shot not supported')) return 'Long INFO text still present in renderer.js';
  if (code.includes('manual PTY available. Auto one-shot not supported')) return 'Long INFO text still present';
  if (code.includes('Switch to Claude for auto-run')) return 'Manual bridge text still in renderer';
});

test('Test 6b: updateAutoStatus uses autoCapable', function() {
  var code = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer.js'), 'utf8');
  if (!code.includes('cap.autoCapable')) return 'autoCapable not used in updateAutoStatus';
  if (code.includes('Auto: blocked')) return 'Old Auto: blocked text still present';
});

test('Test 6c: renderProviderOptions uses compact labels', function() {
  var code = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer.js'), 'utf8');
  if (code.includes('Auto blocked')) return 'Old long label still present';
  if (!code.includes('Auto PTY')) return 'Auto PTY label not found';
});

// Test 7: Main.js contains new functions
test('Test 7a: runPtyPromptResultFileStep exists in main.js', function() {
  var code = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  if (!code.includes('function runPtyPromptResultFileStep') && !code.includes('async function runPtyPromptResultFileStep')) {
    return 'runPtyPromptResultFileStep not found in main.js';
  }
});

test('Test 7b: buildPtyAutoInstruction exists in main.js', function() {
  var code = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  if (!code.includes('function buildPtyAutoInstruction')) {
    return 'buildPtyAutoInstruction not found in main.js';
  }
});

test('Test 7c: autoCapable check replaces oneShotReady in slot gate', function() {
  var code = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  if (!code.includes('workerAutoCapable') || !code.includes('reviewerAutoCapable')) {
    return 'autoCapable gate variables not found';
  }
  if (code.includes('WORKER_NO_ONESHOT') || code.includes('REVIEWER_NO_ONESHOT')) {
    return 'Old WORKER_NO_ONESHOT/REVIEWER_NO_ONESHOT still in code';
  }
});

test('Test 7d: pty_prompt_resultfile execution mode dispatch in builder', function() {
  var code = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');
  if (!code.includes("executionMode === 'pty_prompt_resultfile'")) {
    return 'pty_prompt_resultfile dispatch not found in builder loop';
  }
});

// Test 8: Claude regression
test('Test 8: Claude oneShotReady preserved', function() {
  var caps = pd.detectAllCapabilities('.', process.cwd());
  if (caps.claude.oneShotReady !== true) return 'Claude oneShotReady was broken!';
  if (caps.claude.automationAdapter !== 'claude_print') return 'Claude adapter changed!';
});

// Test 9: UI header compact
test('Test 9a: HTML header has compact structure', function() {
  var html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  if (!html.includes('role-topline')) return 'role-topline class not found';
  if (!html.includes('auto-status')) return 'auto-status span not found';
});

test('Test 9b: HTML has no long INFO text in header', function() {
  var html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  if (html.includes('[INFO]')) return 'Long INFO text in HTML';
});

// Test 10: Export verification
test('Test 10: All new functions exported from providerDoctor', function() {
  if (typeof pd.detectAutomationAdapter !== 'function') return 'detectAutomationAdapter not exported';
  if (typeof pd.isAutoCapable !== 'function') return 'isAutoCapable not exported';
  if (typeof pd.getProviderSendStrategy !== 'function') return 'getProviderSendStrategy not exported';
});

runAllTests();
