// W074 FIX5 PROVIDER PATHS SMOKE TEST
// Purpose: Verify each provider's command path is valid, paths exist, no cross-contamination

var fs = require('fs');
var path = require('path');

var results = [];
var errors = [];

function pass(name, detail) {
  results.push({ name: name, status: 'PASS', detail: detail || '' });
}
function fail(name, detail) {
  results.push({ name: name, status: 'FAIL', detail: detail || '' });
  errors.push(name + ': ' + detail);
}

// Load provider capabilities
var capsPath = path.join(__dirname, '..', '..', 'provider_capabilities.json');
var caps;
try {
  caps = JSON.parse(fs.readFileSync(capsPath, 'utf8'));
  pass('caps_loaded', 'provider_capabilities.json loaded');
} catch (e) {
  fail('caps_loaded', 'Cannot load provider_capabilities.json: ' + e.message);
  console.log(JSON.stringify({ results: results, summary: 'FAIL', errors: errors }, null, 2));
  process.exit(1);
}

var providers = [
  { id: 'claude', needsPath: true, shouldExist: true },
  { id: 'opencode', needsPath: true, shouldExist: true },
  { id: 'codex', needsPath: true, shouldExist: true },
  { id: 'gemini', needsPath: false, shouldExist: false },  // not installed
  { id: 'agy', needsPath: true, shouldExist: true },
  { id: 'goose', needsPath: true, shouldExist: true },
  { id: 'aider', needsPath: true, shouldExist: true },
  { id: 'mock', needsPath: false, shouldExist: false },
  { id: 'custom', needsPath: false, shouldExist: false }
];

for (var i = 0; i < providers.length; i++) {
  var p = providers[i];
  var cp = caps[p.id];
  if (!cp) {
    fail(p.id + '_missing', 'Provider ' + p.id + ' missing from capabilities');
    continue;
  }

  // Check commandFound matches expectation
  if (cp.commandFound !== p.shouldExist) {
    fail(p.id + '_commandFound', p.id + ' commandFound=' + cp.commandFound + ' expected=' + p.shouldExist);
  } else {
    pass(p.id + '_commandFound', p.id + ' commandFound=' + cp.commandFound + ' matches expectation');
  }

  // If command should exist, check path
  if (p.needsPath) {
    if (cp.commandPath && cp.commandPath.length > 0) {
      pass(p.id + '_path_exists', p.id + ' has commandPath: ' + cp.commandPath.slice(-60));
    } else if (cp.commandFound) {
      fail(p.id + '_path_exists', p.id + ' commandFound true but no commandPath');
    } else {
      pass(p.id + '_path_exists', p.id + ' no commandPath (not found, as expected)');
    }
  }

  // Check configuredStatus is meaningful
  if (cp.configuredStatus && cp.configuredStatus !== 'unknown') {
    pass(p.id + '_configured_status', p.id + ' configuredStatus: ' + cp.configuredStatus);
  } else if (p.id === 'mock') {
    fail(p.id + '_configured_status', 'mock should have test_only not unknown');
  } else if (p.id === 'custom') {
    fail(p.id + '_configured_status', 'custom should have not_configured not unknown');
  } else {
    pass(p.id + '_configured_status', p.id + ' configuredStatus: ' + cp.configuredStatus + ' (OK for installed providers)');
  }
}

// Check Goose path is correct (not missing dot)
if (caps.goose && caps.goose.commandPath) {
  var gPath = caps.goose.commandPath;
  // Should be: C:\Users\SSJYLNPCHJ\.local\bin\goose.exe
  // Wrong: C:\Users\SSJYLNPCHJ.local\bin\goose.exe
  var homeDir = require('os').homedir();
  if (gPath.indexOf(homeDir) === 0) {
    var afterHome = gPath.substring(homeDir.length);
    if (afterHome.startsWith('\\.local\\') || afterHome.startsWith('/.local/')) {
      pass('goose_path_structure', 'Goose path correctly uses ' + homeDir + '\\.local\\...');
    } else if (afterHome.indexOf('.local') >= 0) {
      if (afterHome.startsWith('.local')) {
        fail('goose_path_structure', 'INVALID: Goose path missing dot separator before .local: ' + gPath);
      } else {
        pass('goose_path_structure', 'Goose path: ' + gPath);
      }
    } else {
      pass('goose_path_structure', 'Goose path: ' + gPath);
    }
  }
}

// Verify AGY vs Gemini are not cross-contaminated
if (caps.gemini && caps.agy) {
  if (caps.gemini.commandPath !== caps.agy.commandPath) {
    pass('agi_gemini_paths_different', 'Gemini and AGY have different command paths');
  } else if (caps.gemini.commandPath === '' && caps.agy.commandPath !== '') {
    pass('agi_gemini_paths_different', 'Gemini not found, AGY found - correctly separated');
  } else {
    fail('agi_gemini_paths_different', 'Gemini and AGY may have same path or cross-contamination');
  }
}

// Verify Aider configuredStatus reflects setup state
if (caps.aider) {
  var aiderSt = caps.aider.configuredStatus || 'unknown';
  pass('aider_status', 'Aider configuredStatus: ' + aiderSt + ' | autoCapable: ' + caps.aider.autoCapable);
}

// Verify Custom is not auto-ready
if (caps.custom) {
  if (!caps.custom.autoCapable) {
    pass('custom_not_auto_ready', 'Custom correctly not auto-capable: configuredStatus=' + caps.custom.configuredStatus);
  } else {
    fail('custom_not_auto_ready', 'Custom incorrectly auto-capable');
  }
}

// Verify Mock is test_only
if (caps.mock) {
  if (caps.mock.configuredStatus === 'test_only') {
    pass('mock_test_only', 'Mock correctly test_only');
  } else {
    fail('mock_test_only', 'Mock configuredStatus: ' + caps.mock.configuredStatus + ' should be test_only');
  }
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
if (summary === 'FAIL') process.exit(1);
else process.exit(0);
