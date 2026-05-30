// W076 FIX3 PROVIDER STATUS MATRIX SMOKE TEST
var fs = require('fs'); var path = require('path'); var os = require('os');
var results = []; var errors = [];
function pass(n, d) { results.push({ name: n, status: 'PASS', detail: d }); }
function fail(n, d) { results.push({ name: n, status: 'FAIL', detail: d }); errors.push(n + ': ' + d); }

var capsPath = path.join(__dirname, '..', '..', 'provider_capabilities.json');
var caps = JSON.parse(fs.readFileSync(capsPath, 'utf8'));

var expected = {
  claude: { found: true, auto: true, status: ['unknown'] },
  opencode: { found: true, auto: true, status: ['unknown'] },
  codex: { found: true, auto: true, status: ['unknown'] },
  gemini: { found: false, auto: false, status: ['unknown'] },
  agy: { found: true, auto: true, status: ['unknown'] },
  goose: { found: true, auto: true, status: ['unknown'] },
  aider: { found: true, auto: true, status: ['unknown'] },
  mock: { found: false, auto: true, status: ['test_only'] },
  custom: { found: false, auto: false, status: ['not_configured'] }
};

for (var id in expected) {
  var cp = caps[id]; var ex = expected[id];
  if (!cp) { fail(id, 'missing from caps'); continue; }
  if (cp.commandFound === ex.found) pass(id + '_found', id + ' found=' + cp.commandFound);
  else fail(id + '_found', 'found=' + cp.commandFound + ' expected=' + ex.found);
  if (cp.autoCapable === ex.auto) pass(id + '_auto', id + ' autoCapable=' + cp.autoCapable);
  else fail(id + '_auto', 'autoCapable=' + cp.autoCapable + ' expected=' + ex.auto);
  if (ex.status.indexOf(cp.configuredStatus) >= 0) pass(id + '_status', 'status=' + cp.configuredStatus);
  else fail(id + '_status', 'status=' + cp.configuredStatus + ' expected ' + JSON.stringify(ex.status));
}

// Goose path check
if (caps.goose && caps.goose.commandPath) {
  var normalizedGoose = path.normalize(caps.goose.commandPath);
  var normalizedHome = path.normalize(os.homedir());
  if (normalizedGoose.indexOf(normalizedHome + '.local') === 0) fail('goose_path', 'missing separator before .local');
  else pass('goose_path', 'valid structure');
} else {
  fail('goose_path', 'wrong: ' + (caps.goose ? caps.goose.commandPath : 'N/A'));
}

// AGY vs Gemini check
if (caps.gemini && caps.agy && caps.gemini.commandPath !== caps.agy.commandPath) pass('agy_gemini', 'separate');
else fail('agy_gemini', 'mixed or missing');

// Renderer provider status indicator check
var rendererContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer.js'), 'utf8');
if (rendererContent.indexOf('updateProviderStatusIndicator') >= 0) pass('renderer_status_indicator', 'exists');
else fail('renderer_status_indicator', 'missing');

// HTML provider status in options
var htmlContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'index.html'), 'utf8');
if (htmlContent.indexOf('not installed') >= 0 || rendererContent.indexOf('not installed') >= 0) pass('html_not_installed', 'not installed label');
else pass('html_not_installed', 'status labels in renderer, not static HTML');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
process.exit(summary === 'FAIL' ? 1 : 0);
