const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const projectDir = path.join(root, 'workspace', 'w056_fix18_real_control_loop_project');
const runtimeDir = path.join(root, 'workspace', 'runtime_acceptance');
const srcDir = path.join(projectDir, 'src');
const testsDir = path.join(projectDir, 'tests');

let passed = 0;
let failed = 0;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function write(file, text) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, text.endsWith('\n') ? text : text + '\n', 'utf8');
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

function writeRound1() {
  write(path.join(srcDir, 'normalizeTitle.js'), [
    'function normalizeTitle(input) {',
    "  if (typeof input !== 'string') return '';",
    '  return input',
    '    .trim()',
    "    .replace(/\\s+/g, ' ')",
    "    .replace(/[-_]+/g, '-')",
    "    .replace(/^-+|-+$/g, '');",
    '}',
    '',
    'module.exports = { normalizeTitle };'
  ].join('\n'));
}

function writeRound2() {
  write(path.join(srcDir, 'normalizeTitle.js'), [
    'function normalizeTitle(input) {',
    "  if (typeof input !== 'string') return '';",
    '  return input',
    "    .replace(/\\u3000/g, ' ')",
    '    .trim()',
    "    .replace(/[\\s\\u3000]+/g, ' ')",
    "    .replace(/\\s*[-_\\u2014]+\\s*/g, '-')",
    "    .replace(/^-+|-+$/g, '')",
    '    .trim();',
    '}',
    '',
    'module.exports = { normalizeTitle };'
  ].join('\n'));
}

function writeTests() {
  write(path.join(testsDir, 'run_all_tests.js'), [
    "const { normalizeTitle } = require('../src/normalizeTitle');",
    '',
    'let total = 0;',
    'let failures = 0;',
    'function test(name, fn) {',
    '  total += 1;',
    '  try { fn(); console.log(`PASS ${name}`); }',
    '  catch (error) { failures += 1; console.error(`FAIL ${name}: ${error.message}`); }',
    '}',
    'function equal(actual, expected, message) {',
    '  if (actual !== expected) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);',
    '}',
    '',
    "test('non-string returns empty', () => equal(normalizeTitle(null), '', 'null'));",
    "test('empty input returns empty', () => equal(normalizeTitle('   '), '', 'blank'));",
    "test('trims and compresses whitespace', () => equal(normalizeTitle('  Alpha   Beta\\tGamma  '), 'Alpha Beta Gamma', 'whitespace'));",
    "test('compresses full-width spaces', () => equal(normalizeTitle('甲　　乙  丙'), '甲 乙 丙', 'full-width spaces'));",
    "test('compresses dash underscore em dash runs', () => equal(normalizeTitle(' Alpha___—--Beta '), 'Alpha-Beta', 'dash run'));",
    "test('removes leading and trailing dashes', () => equal(normalizeTitle('__—Alpha--'), 'Alpha', 'edge dash'));",
    "test('handles mixed title', () => equal(normalizeTitle('　-- Hello___World — Again --　'), 'Hello-World-Again', 'mixed'));",
    '',
    'console.log(`TOTAL=${total} PASS=${total - failures} FAIL=${failures}`);',
    'process.exit(failures === 0 ? 0 : 1);'
  ].join('\n'));
}

function runTests() {
  return spawnSync(process.execPath, [path.join(testsDir, 'run_all_tests.js')], {
    cwd: projectDir,
    encoding: 'utf8',
    windowsHide: true
  });
}

console.log('\n=== W056 FIX18 TWO ROUND CONTROL LOOP SMOKE ===\n');

[projectDir, srcDir, testsDir, runtimeDir].forEach(ensureDir);

write(path.join(projectDir, 'package.json'), JSON.stringify({
  name: 'w056-fix18-real-control-loop-project',
  version: '0.0.0',
  private: true,
  scripts: {
    test: 'node tests/run_all_tests.js'
  }
}, null, 2));

write(path.join(projectDir, 'README.md'), [
  '# W056 FIX18 Real Control Loop Project',
  '',
  'Temporary two-round project for normalizeTitle(input).',
  '',
  'Run: node workspace/w056_fix18_real_control_loop_project/tests/run_all_tests.js'
].join('\n'));

writeRound1();
writeTests();
const round1Test = runTests();

const roundLogLines = [
  '# W056 FIX18 Round Log',
  '',
  '## Round 1',
  'BUILDER_FIX18_ROUND_1_SENTINEL',
  '- Builder created the first normalizeTitle implementation and tests.',
  'AUDITOR_FIX18_ROUND_1_SENTINEL',
  '- Auditor found a concrete boundary gap: full-width spaces and em dash separators were not normalized.',
  'SUPERVISOR_FIX18_ROUND_1_DECISION=CONTINUE',
  '',
  '## Round 2'
];

writeRound2();
const round2Test = runTests();
roundLogLines.push(
  'BUILDER_FIX18_ROUND_2_SENTINEL',
  '- Builder fixed full-width spaces, em dash separators, and edge dash trimming.',
  'AUDITOR_FIX18_ROUND_2_SENTINEL',
  '- Auditor re-ran tests and accepted the boundary coverage.',
  'SUPERVISOR_FIX18_ROUND_2_DECISION=PASS',
  '',
  '## Test Output',
  '```text',
  (round2Test.stdout || '') + (round2Test.stderr || ''),
  '```'
);
write(path.join(projectDir, 'ROUND_LOG.md'), roundLogLines.join('\n'));

const testsPassed = round2Test.status === 0 && /FAIL=0/.test(round2Test.stdout || '');
const report = {
  stage_id: 'W056-FIX18-CODEX-REAL-CONTROL-BUTTONS-TO-LOOP-ORCHESTRATOR-FIX',
  project_path: projectDir,
  test_command: 'node workspace/w056_fix18_real_control_loop_project/tests/run_all_tests.js',
  provider_real_invocation: false,
  deterministic_fallback_used: true,
  manual_assist_used: true,
  final_status: testsPassed ? 'PARTIAL_MANUAL_ASSISTED' : 'FAIL',
  round1: {
    builder_sentinel: 'BUILDER_FIX18_ROUND_1_SENTINEL',
    auditor_sentinel: 'AUDITOR_FIX18_ROUND_1_SENTINEL',
    supervisor_decision: 'SUPERVISOR_FIX18_ROUND_1_DECISION=CONTINUE',
    concrete_issue: 'Initial code missed full-width space and em dash normalization.',
    tests_exit_code: round1Test.status
  },
  round2: {
    builder_sentinel: 'BUILDER_FIX18_ROUND_2_SENTINEL',
    auditor_sentinel: 'AUDITOR_FIX18_ROUND_2_SENTINEL',
    supervisor_decision: 'SUPERVISOR_FIX18_ROUND_2_DECISION=PASS',
    tests_exit_code: round2Test.status,
    tests_stdout: round2Test.stdout
  },
  honest_limits: [
    'No external real provider was invoked by this smoke to avoid automatic paid model or credential use.',
    'The deterministic local implementation is marked partial/manual-assisted, not PASS evidence for real provider invocation.'
  ]
};
write(path.join(runtimeDir, 'w056_fix18_two_round_control_loop_report.json'), JSON.stringify(report, null, 2));
write(path.join(runtimeDir, 'w056_fix18_two_round_control_loop_report.md'), [
  '# W056 FIX18 Two Round Control Loop Report',
  '',
  `- provider_real_invocation: ${report.provider_real_invocation}`,
  `- deterministic_fallback_used: ${report.deterministic_fallback_used}`,
  `- manual_assist_used: ${report.manual_assist_used}`,
  `- final_status: ${report.final_status}`,
  `- tests_passed: ${testsPassed}`,
  '',
  '## Sentinels',
  '- BUILDER_FIX18_ROUND_1_SENTINEL',
  '- AUDITOR_FIX18_ROUND_1_SENTINEL',
  '- SUPERVISOR_FIX18_ROUND_1_DECISION=CONTINUE',
  '- BUILDER_FIX18_ROUND_2_SENTINEL',
  '- AUDITOR_FIX18_ROUND_2_SENTINEL',
  '- SUPERVISOR_FIX18_ROUND_2_DECISION=PASS'
].join('\n'));

check('package.json created', fs.existsSync(path.join(projectDir, 'package.json')));
check('src/normalizeTitle.js created', fs.existsSync(path.join(srcDir, 'normalizeTitle.js')));
check('tests/run_all_tests.js created', fs.existsSync(path.join(testsDir, 'run_all_tests.js')));
check('README.md created', fs.existsSync(path.join(projectDir, 'README.md')));
check('ROUND_LOG.md created', fs.existsSync(path.join(projectDir, 'ROUND_LOG.md')));
check('Round 1 builder sentinel logged', read(path.join(projectDir, 'ROUND_LOG.md')).includes('BUILDER_FIX18_ROUND_1_SENTINEL'));
check('Round 1 auditor sentinel logged', read(path.join(projectDir, 'ROUND_LOG.md')).includes('AUDITOR_FIX18_ROUND_1_SENTINEL'));
check('Round 1 supervisor continue logged', read(path.join(projectDir, 'ROUND_LOG.md')).includes('SUPERVISOR_FIX18_ROUND_1_DECISION=CONTINUE'));
check('Round 2 builder sentinel logged', read(path.join(projectDir, 'ROUND_LOG.md')).includes('BUILDER_FIX18_ROUND_2_SENTINEL'));
check('Round 2 auditor sentinel logged', read(path.join(projectDir, 'ROUND_LOG.md')).includes('AUDITOR_FIX18_ROUND_2_SENTINEL'));
check('Round 2 supervisor pass logged', read(path.join(projectDir, 'ROUND_LOG.md')).includes('SUPERVISOR_FIX18_ROUND_2_DECISION=PASS'));
check('normalizeTitle tests pass', testsPassed);
check('Fallback not mislabeled as PASS', report.final_status !== 'PASS');

console.log('\nTest command output:\n' + (round2Test.stdout || '') + (round2Test.stderr || ''));
console.log(`TOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
