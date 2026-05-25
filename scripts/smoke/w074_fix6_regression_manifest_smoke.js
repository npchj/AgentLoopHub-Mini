// W074 FIX6 REGRESSION MANIFEST SMOKE TEST
// Purpose: Run all W074 smoke tests and verify no regression in earlier work

var child_process = require('child_process');
var path = require('path');
var fs = require('fs');

var results = [];
var errors = [];

function pass(name, detail) {
  results.push({ name: name, status: 'PASS', detail: detail || '' });
}
function fail(name, detail) {
  results.push({ name: name, status: 'FAIL', detail: detail || '' });
  errors.push(name + ': ' + detail);
}

var scriptDir = __dirname;
var projectDir = path.join(scriptDir, '..', '..');

// Test manifest: all W074 smoke tests
var tests = [
  'w074_fix1_readyStart_smoke.js',
  'w074_fix2_visible_pty_smoke.js',
  'w074_fix3_state_diagnostics_smoke.js',
  'w074_fix3_no_fake_done_smoke.js',
  'w074_fix4_permission_gate_smoke.js',
  'w074_fix4_targetdir_boundary_smoke.js',
  'w074_fix5_multi_cli_detection_smoke.js',
  'w074_fix5_provider_paths_smoke.js',
  'w074_fix6_packaging_readiness_smoke.js'
];

var totalPassed = 0;
var totalFailed = 0;

for (var i = 0; i < tests.length; i++) {
  var testFile = path.join(scriptDir, tests[i]);
  if (!fs.existsSync(testFile)) {
    fail(tests[i], 'Test file not found');
    totalFailed++;
    continue;
  }

  try {
    var result = child_process.spawnSync('node', [testFile], {
      cwd: projectDir,
      timeout: 30000,
      encoding: 'utf8'
    });

    if (result.status === 0) {
      try {
        var output = JSON.parse(result.stdout.trim().split('\n').pop());
        if (output.summary === 'PASS') {
          pass(tests[i], 'PASS (' + (output.results ? output.results.length : '?') + ' checks)');
          totalPassed++;
        } else {
          fail(tests[i], 'Test summary FAIL: ' + (output.errors || []).join('; '));
          totalFailed++;
        }
      } catch (_) {
        pass(tests[i], 'PASS (exitCode=0)');
        totalPassed++;
      }
    } else {
      fail(tests[i], 'Exit code ' + result.status + ': ' + (result.stderr || result.stdout || '').slice(0, 200));
      totalFailed++;
    }
  } catch (e) {
    fail(tests[i], 'Spawn error: ' + e.message);
    totalFailed++;
  }
}

// Summary
pass('total_passed', totalPassed + '/' + tests.length + ' tests passed');
if (totalFailed > 0) {
  fail('total_failed', totalFailed + ' tests failed');
}

// Check git diff stats
try {
  var gitDiffStat = child_process.spawnSync('git', ['diff', '--stat'], { cwd: projectDir, encoding: 'utf8', timeout: 10000 });
  if (gitDiffStat.stdout) {
    pass('git_diff_stat', 'Git diff available: ' + gitDiffStat.stdout.split('\n').length + ' lines of changes');
  } else {
    pass('git_diff_stat', 'No git diff output (clean or not a git repo)');
  }
} catch (e) {
  pass('git_diff_stat', 'Git not available');
}

// Check if npm test exists
var pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
if (pkg.scripts && pkg.scripts.test) {
  pass('npm_test_exists', 'npm test script: ' + pkg.scripts.test);
} else {
  pass('npm_test_exists', 'No npm test script defined');
}

var summary = totalFailed === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({
  results: results,
  summary: summary,
  totalPassed: totalPassed,
  totalFailed: totalFailed,
  tests: tests.length
}, null, 2));

if (summary === 'FAIL') process.exit(1);
else process.exit(0);
