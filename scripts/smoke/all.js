var path = require('path');
var cp = require('child_process');

var scripts = [
  'mock_builder.js',
  'mock_auditor.js',
  'dependency_matrix.js',
  'release_readiness_check.js',
  'input_contract_smoke.js',
  'fresh_context_guard_smoke.js',
  'provider_registry_smoke.js',
  'provider_gate_dry_run_smoke.js',
  'internal_mock_runner_smoke.js',
  'backfill_archive_index.js'
];

var scriptDir = path.join(__dirname, '..');
var projectRoot = path.join(scriptDir, '..');
var passed = 0;
var failed = 0;

for (var i = 0; i < scripts.length; i++) {
  var script = scripts[i];
  var scriptPath = path.join(scriptDir, script);
  console.log('\n--- Running: ' + script + ' ---');
  try {
    var result = cp.spawnSync('node', [scriptPath], {
      cwd: projectRoot,
      stdio: 'inherit',
      timeout: 30000
    });
    if (result.status === 0 || result.status === null) {
      passed++;
      console.log('[PASS] ' + script);
    } else {
      failed++;
      console.error('[FAIL] ' + script + ' (exit code: ' + result.status + ')');
      process.exit(1);
    }
  } catch (e) {
    failed++;
    console.error('[FAIL] ' + script + ' (error: ' + e.message + ')');
    process.exit(1);
  }
}

console.log('\nAll smoke: ' + passed + ' passed, ' + failed + ' failed');
