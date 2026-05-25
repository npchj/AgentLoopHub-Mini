const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const projectDir = path.join(root, 'workspace', 'w056_fix17_loop_tiny_project');
const reportPath = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix17_small_loop_e2e_report.json');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else { failures += 1; console.log('[FAIL]', name); }
}

let report = {};
try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch (_) {}

check('w056_fix17_loop_tiny_project exists', fs.existsSync(projectDir));
check('round 1 builder result exists', Boolean(report.builder_result && report.builder_result.round1));
check('round 1 auditor result exists', Boolean(report.auditor_result && report.auditor_result.round1));
check('round 1 supervisor decision exists', Boolean(report.supervisor_decision && report.supervisor_decision.round1));
check('round 2 builder result exists', Boolean(report.builder_result && report.builder_result.round2));
check('round 2 auditor result exists', Boolean(report.auditor_result && report.auditor_result.round2));
check('round 2 supervisor decision exists', Boolean(report.supervisor_decision && report.supervisor_decision.round2));

const testFile = path.join(projectDir, 'tests', 'run_all_tests.js');
const testResult = fs.existsSync(testFile) ? spawnSync(process.execPath, [testFile], {
  cwd: projectDir,
  encoding: 'utf8',
  windowsHide: true
}) : { status: 1, stdout: '', stderr: '' };

check('tests pass', testResult.status === 0 && /FAIL=0/.test(testResult.stdout));
check('provider_real_invocation flag exists', typeof report.provider_real_invocation === 'boolean');
check('deterministic_fallback flag exists', typeof report.deterministic_fallback_used === 'boolean');
check('checkpoint exists', Array.isArray(report.checkpoint_paths) && report.checkpoint_paths.length >= 2 && report.checkpoint_paths.every((p) => fs.existsSync(p)));
check('memory exists', Array.isArray(report.memory_paths) && report.memory_paths.length >= 2 && report.memory_paths.every((p) => fs.existsSync(p)));
check('handoff exists', Array.isArray(report.handoff_paths) && report.handoff_paths.length >= 2 && report.handoff_paths.every((p) => fs.existsSync(p)));
check('final_status honest', ['PASS', 'PARTIAL', 'BLOCKED', 'FAIL'].includes(report.final_status) && (report.provider_real_invocation === true || report.final_status !== 'PASS'));

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
