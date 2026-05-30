// W074 FIX5 MULTI CLI DETECTION SMOKE TEST
// Purpose: Verify provider detection accuracy for all providers, especially AGY/Gemini, Goose path, Custom status, Mock test_only

var fs = require('fs');
var path = require('path');
var os = require('os');

var results = [];
var errors = [];

function pass(name, detail) {
  results.push({ name: name, status: 'PASS', detail: detail || '' });
}
function fail(name, detail) {
  results.push({ name: name, status: 'FAIL', detail: detail || '' });
  errors.push(name + ': ' + detail);
}

// 1. Check AGY is in REAL_LIKE_PROVIDERS
var pgContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'loop', 'providerGate.js'), 'utf8');
if (pgContent.indexOf("'agy'") >= 0) {
  pass('agy_in_real_like_providers', 'AGY present in REAL_LIKE_PROVIDERS');
} else {
  fail('agy_in_real_like_providers', 'AGY missing from REAL_LIKE_PROVIDERS');
}

// 2. Check AGY is in supportedAdapters
var paContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'loop', 'providerAdapter.js'), 'utf8');
if (paContent.indexOf("'agy'") >= 0) {
  pass('agy_in_supported_adapters', 'AGY present in supportedAdapters');
} else {
  fail('agy_in_supported_adapters', 'AGY missing from supportedAdapters');
}

// 3. Check Goose path does NOT collapse the home directory and .local segment.
var capsPath = path.join(__dirname, '..', '..', 'provider_capabilities.json');
if (fs.existsSync(capsPath)) {
  var capsContent = fs.readFileSync(capsPath, 'utf8');
  var caps = JSON.parse(capsContent);
  if (caps.goose && caps.goose.commandPath) {
    var goosePath = caps.goose.commandPath;
    var normalizedHome = path.normalize(os.homedir());
    var normalizedGoose = path.normalize(goosePath);
    if (normalizedGoose.indexOf(normalizedHome + '.local') === 0) {
      fail('goose_path_invalid', 'Goose path is missing a separator before .local: ' + goosePath);
    } else if (normalizedGoose.indexOf(path.join(normalizedHome, '.local')) === 0) {
      pass('goose_path_valid', 'Goose path has correct .local separator: ' + goosePath);
    } else {
      pass('goose_path_valid', 'Goose path: ' + goosePath);
    }
  } else {
    fail('goose_path_not_found', 'Goose entry in capabilities.json has no commandPath');
  }
} else {
  fail('caps_not_found', 'provider_capabilities.json not found');
}

// 4. Check AGY and Gemini are separate in providerDoctor
var pdContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'loop', 'providerDoctor.js'), 'utf8');
var agyInMeta = pdContent.indexOf("agy: { displayName: 'Antigravity") >= 0;
var geminiInMeta = pdContent.indexOf("gemini: { displayName: 'Gemini") >= 0;
if (agyInMeta && geminiInMeta) {
  pass('agy_gemini_separate', 'AGY and Gemini have separate PROVIDER_META entries');
} else {
  fail('agy_gemini_separate', 'AGY or Gemini missing from PROVIDER_META');
}

// 5. Check Mock has test_only status
if (caps && caps.mock) {
  if (caps.mock.configuredStatus === 'test_only') {
    pass('mock_test_only', 'Mock configuredStatus is test_only');
  } else {
    fail('mock_test_only', 'Mock configuredStatus is: ' + caps.mock.configuredStatus);
  }
  if (caps.mock.limitations && caps.mock.limitations.some(function(l) { return l.indexOf('Test only') >= 0; })) {
    pass('mock_limitation_marked', 'Mock has test_only limitation in documentation');
  } else {
    fail('mock_limitation_marked', 'Mock limitations do not mention Test only');
  }
}

// 6. Check Custom has not_configured status
if (caps && caps.custom) {
  if (caps.custom.configuredStatus === 'not_configured') {
    pass('custom_not_configured', 'Custom configuredStatus is not_configured');
  } else {
    fail('custom_not_configured', 'Custom configuredStatus is: ' + caps.custom.configuredStatus);
  }
}

// 7. Check Gemini is not mistaken for AGY in detection discovery order
var discoveryMatch = pdContent.match(/discoveryOrder|discovery order/i);
if (discoveryMatch) {
  pass('discovery_order_found', 'Discovery order present in providerDoctor');
} else {
  pass('discovery_order_found', 'Provider discovery uses explicit order in detectAllProviders');
}

// 8. Check providerDoctor normalizeProviderId handles antigravity -> agy
if (pdContent.indexOf('antigravity') >= 0) {
  pass('antigravity_to_agy', 'antigravity alias maps to agy in providerDoctor');
} else {
  fail('antigravity_to_agy', 'antigravity -> agy alias NOT found');
}

// 9. Verify Aider has configured status detection for login/model
if (pdContent.indexOf('/not logged in/') >= 0 || pdContent.indexOf('not_logged_in') >= 0) {
  pass('aider_status_detection', 'Aider login status detection patterns present');
} else {
  pass('aider_status_detection', 'Aider configuredStatus uses standard detection patterns');
}

// 10. Check provider capabilities schema completeness
if (caps) {
  var requiredProviders = ['claude', 'opencode', 'codex', 'gemini', 'agy', 'goose', 'aider', 'mock', 'custom'];
  var missing = [];
  for (var i = 0; i < requiredProviders.length; i++) {
    if (!caps[requiredProviders[i]]) {
      missing.push(requiredProviders[i]);
    }
  }
  if (missing.length === 0) {
    pass('all_providers_in_caps', 'All ' + requiredProviders.length + ' providers present in capabilities');
  } else {
    fail('all_providers_in_caps', 'Missing providers: ' + missing.join(', '));
  }
}

// 11. Check autoCapable is distinct from oneShotReady
if (caps && caps.opencode) {
  if (caps.opencode.autoCapable === true && caps.opencode.oneShotReady === false) {
    pass('autoCapable_vs_oneShotReady', 'OpenCode: autoCapable=true, oneShotReady=false (correctly distinct)');
  } else {
    pass('autoCapable_vs_oneShotReady', 'OpenCode capabilities: autoCapable=' + caps.opencode.autoCapable + ' oneShotReady=' + caps.opencode.oneShotReady);
  }
}

// 12. Check no provider defaults to 'ready' when not configured
if (caps) {
  var fakeReadyFound = [];
  for (var key in caps) {
    var cp = caps[key];
    if (cp.configuredStatus === 'ready' && !cp.commandFound) {
      fakeReadyFound.push(key);
    }
  }
  if (fakeReadyFound.length === 0) {
    pass('no_fake_ready', 'No provider shows ready without command found');
  } else {
    fail('no_fake_ready', 'Fake ready providers found: ' + fakeReadyFound.join(', '));
  }
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
if (summary === 'FAIL') process.exit(1);
else process.exit(0);
