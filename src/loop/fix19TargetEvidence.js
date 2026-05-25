const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REQUIRED_PROJECT_FILES = [
  'package.json',
  path.join('src', 'normalizeTitle.js'),
  path.join('tests', 'run_all_tests.js'),
  'README.md',
  'ROUND_LOG.md'
];

const REQUIRED_EVIDENCE_FILES = [
  path.join('agentloophub_evidence', 'round1_builder.txt'),
  path.join('agentloophub_evidence', 'round1_auditor.txt'),
  path.join('agentloophub_evidence', 'round1_supervisor.txt'),
  path.join('agentloophub_evidence', 'round2_builder.txt'),
  path.join('agentloophub_evidence', 'round2_auditor.txt'),
  path.join('agentloophub_evidence', 'round2_supervisor.txt')
];

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeText(filePath, text) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, String(text).endsWith('\n') ? String(text) : String(text) + '\n', 'utf8');
}

function appendText(filePath, text) {
  ensureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, String(text).endsWith('\n') ? String(text) : String(text) + '\n', 'utf8');
}

function roleEvidencePath(targetDir, role, roundId) {
  const resolved = normalizeTargetDir(targetDir);
  const safeRole = String(role || '').trim().toLowerCase();
  const round = Number(roundId || 1);
  return path.join(resolved, 'agentloophub_evidence', `round${round}_${safeRole}.txt`);
}

function readRoleEvidence(targetDir, role, roundId) {
  const filePath = roleEvidencePath(targetDir, role, roundId);
  try {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  } catch (_) {
    return '';
  }
}

function roleEvidenceContains(targetDir, role, roundId, needle) {
  const expected = String(needle || '');
  return Boolean(expected && readRoleEvidence(targetDir, role, roundId).includes(expected));
}

function normalizeTargetDir(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  return path.resolve(raw);
}

function validateTargetDir(targetDir) {
  const resolved = normalizeTargetDir(targetDir);
  if (!resolved || !fs.existsSync(resolved)) {
    return { ok: false, targetDir: resolved, reason: 'TARGET_DIR_NOT_FOUND' };
  }
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch (_) {
    return { ok: false, targetDir: resolved, reason: 'TARGET_DIR_NOT_FOUND' };
  }
  if (!stat.isDirectory()) {
    return { ok: false, targetDir: resolved, reason: 'TARGET_DIR_NOT_FOUND' };
  }
  const probe = path.join(resolved, `.agentloophub_fix19_write_test_${process.pid}_${Date.now()}.tmp`);
  try {
    fs.writeFileSync(probe, 'write test\n', 'utf8');
    fs.unlinkSync(probe);
  } catch (_) {
    try { if (fs.existsSync(probe)) fs.unlinkSync(probe); } catch (e) {}
    return { ok: false, targetDir: resolved, reason: 'TARGET_DIR_NOT_WRITABLE' };
  }
  return { ok: true, targetDir: resolved, reason: '' };
}

function packageJsonText() {
  return JSON.stringify({
    name: 'agentloophub-fix19-target-dir-test',
    version: '0.0.0',
    private: true,
    scripts: {
      test: 'node tests/run_all_tests.js'
    }
  }, null, 2);
}

function assertSafeFix19TargetDir(targetDir) {
  const pkgPath = path.join(targetDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg && pkg.name === 'agentloophub-fix19-target-dir-test') return;
  } catch (_) {}
  throw new Error('TARGET_DIR_NOT_FIX19_TEST_FOLDER');
}

function round1NormalizeTitleText() {
  return [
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
  ].join('\n');
}

function round2NormalizeTitleText() {
  return [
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
  ].join('\n');
}

function testsText() {
  return [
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
    "test('compresses full-width spaces', () => equal(normalizeTitle('\\u7532\\u3000\\u3000\\u4e59  \\u4e19'), '\\u7532 \\u4e59 \\u4e19', 'full-width spaces'));",
    "test('compresses dash underscore em dash runs', () => equal(normalizeTitle(' Alpha___\\u2014--Beta '), 'Alpha-Beta', 'dash run'));",
    "test('removes leading and trailing dashes', () => equal(normalizeTitle('__\\u2014Alpha--'), 'Alpha', 'edge dash'));",
    "test('handles mixed title', () => equal(normalizeTitle('\\u3000-- Hello___World \\u2014 Again --\\u3000'), 'Hello-World-Again', 'mixed'));",
    '',
    'console.log(`TOTAL=${total} PASS=${total - failures} FAIL=${failures}`);',
    'process.exit(failures === 0 ? 0 : 1);'
  ].join('\n');
}

function ensureBaseProjectFiles(targetDir) {
  assertSafeFix19TargetDir(targetDir);
  writeText(path.join(targetDir, 'package.json'), packageJsonText());
  writeText(path.join(targetDir, 'tests', 'run_all_tests.js'), testsText());
  writeText(path.join(targetDir, 'README.md'), [
    '# AgentLoopHub Fix19 Target Directory Test',
    '',
    'This folder is the exact targetDir selected in the UI.',
    '',
    'Run tests from this directory:',
    '',
    '```powershell',
    'node tests\\run_all_tests.js',
    '```'
  ].join('\n'));
}

function ensureRoundLog(targetDir) {
  const roundLog = path.join(targetDir, 'ROUND_LOG.md');
  if (!fs.existsSync(roundLog)) {
    writeText(roundLog, '# AgentLoopHub Fix19 Round Log\n');
  }
  return roundLog;
}

function nodeExecutable() {
  if (process.versions && process.versions.electron) {
    return process.env.AGENTLOOPHUB_NODE_PATH || process.env.npm_node_execpath || 'node';
  }
  return process.execPath || 'node';
}

function targetTestPassed(exitCode, stdout = '', stderr = '') {
  const output = `${stdout || ''}\n${stderr || ''}`;
  if (exitCode !== 0) return false;
  if (/\bFAIL\s*=\s*[1-9]\d*\b/i.test(output)) return false;
  if (/\b[1-9]\d*\s+failed\b/i.test(output)) return false;
  return true;
}

function runTargetTests(targetDir) {
  const resolved = normalizeTargetDir(targetDir);
  const result = spawnSync(nodeExecutable(), [path.join(resolved, 'tests', 'run_all_tests.js')], {
    cwd: resolved,
    encoding: 'utf8',
    windowsHide: true
  });
  return {
    command: 'node tests\\run_all_tests.js',
    cwd: resolved,
    exitCode: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    passed: targetTestPassed(result.status, result.stdout || '', result.stderr || '')
  };
}

function writeRoleEvidence(targetDir, role, roundId, text, metadata = {}) {
  const resolved = normalizeTargetDir(targetDir);
  const filePath = roleEvidencePath(resolved, role, roundId);
  const existingEvidence = String(metadata.existingEvidence || '').trim();
  const incoming = String(text || '').trim();
  const body = [];
  if (incoming && (!existingEvidence || !existingEvidence.includes(incoming))) {
    if (metadata.preserveExistingEvidence && existingEvidence) {
      body.push('----- ROLE_STDOUT_START -----');
    }
    body.push(incoming);
    if (metadata.preserveExistingEvidence && existingEvidence) {
      body.push('----- ROLE_STDOUT_END -----');
    }
  }
  if (metadata.preserveExistingEvidence && existingEvidence) {
    if (body.length > 0) body.push('');
    body.push(
      '----- EXISTING_TARGET_DIR_EVIDENCE_START -----',
      existingEvidence,
      '----- EXISTING_TARGET_DIR_EVIDENCE_END -----'
    );
  }
  const header = [
    'AGENTLOOPHUB_FIX19_TARGET_DIR_EVIDENCE',
    `role=${role}`,
    `round=${Number(roundId || 1)}`,
    `targetDir=${resolved}`,
    `cwd=${metadata.cwd || resolved}`,
    `createdAt=${new Date().toISOString()}`,
    ''
  ];
  writeText(filePath, header.join('\n') + body.join('\n') + '\n');
  return filePath;
}

function hasRequiredFiles(targetDir) {
  const resolved = normalizeTargetDir(targetDir);
  const missing = REQUIRED_PROJECT_FILES
    .concat(REQUIRED_EVIDENCE_FILES)
    .filter((relativePath) => !fs.existsSync(path.join(resolved, relativePath)));
  return {
    ok: missing.length === 0,
    missing
  };
}

function writeBuilderRound(targetDir, roundId) {
  const resolved = normalizeTargetDir(targetDir);
  ensureBaseProjectFiles(resolved);
  const normalizedRound = Number(roundId || 1);
  writeText(
    path.join(resolved, 'src', 'normalizeTitle.js'),
    normalizedRound >= 2 ? round2NormalizeTitleText() : round1NormalizeTitleText()
  );
  const logPath = ensureRoundLog(resolved);
  appendText(logPath, [
    '',
    `## Round ${normalizedRound} Builder`,
    `BUILDER_FIX19_ROUND_${normalizedRound}_SENTINEL`,
    `BUILDER_FIX22_ROUND_${normalizedRound}_SENTINEL`,
    normalizedRound >= 2
      ? '- Builder fixed full-width spaces, em dash separators, dash trimming, and rerunnable tests.'
      : '- Builder created the first implementation and test harness; auditor must verify boundary coverage.'
  ].join('\n'));
  return {
    filesChanged: [
      path.join(resolved, 'package.json'),
      path.join(resolved, 'src', 'normalizeTitle.js'),
      path.join(resolved, 'tests', 'run_all_tests.js'),
      path.join(resolved, 'README.md'),
      path.join(resolved, 'ROUND_LOG.md')
    ]
  };
}

function writeAuditorRound(targetDir, roundId, testResult) {
  const resolved = normalizeTargetDir(targetDir);
  const normalizedRound = Number(roundId || 1);
  const result = testResult || runTargetTests(resolved);
  appendText(ensureRoundLog(resolved), [
    '',
    `## Round ${normalizedRound} Auditor`,
    `AUDITOR_FIX19_ROUND_${normalizedRound}_SENTINEL`,
    `AUDITOR_FIX22_ROUND_${normalizedRound}_SENTINEL`,
    normalizedRound >= 2 && result.passed
      ? '- Auditor re-ran node tests\\run_all_tests.js in targetDir and verified PASS.'
      : '- Auditor found a concrete boundary issue: full-width spaces and em dash separator runs are not normalized correctly.',
    '```text',
    (result.stdout + result.stderr).trim(),
    '```'
  ].join('\n'));
  return result;
}

function writeSupervisorRound(targetDir, roundId, decision) {
  const resolved = normalizeTargetDir(targetDir);
  const normalizedRound = Number(roundId || 1);
  appendText(ensureRoundLog(resolved), [
    '',
    `## Round ${normalizedRound} Supervisor`,
    `SUPERVISOR_FIX19_ROUND_${normalizedRound}_DECISION=${decision}`,
    `SUPERVISOR_FIX22_ROUND_${normalizedRound}_DECISION=${decision}`,
    `- Supervisor decision used targetDir evidence from ${resolved}.`
  ].join('\n'));
}

module.exports = {
  REQUIRED_PROJECT_FILES,
  REQUIRED_EVIDENCE_FILES,
  normalizeTargetDir,
  validateTargetDir,
  roleEvidencePath,
  readRoleEvidence,
  roleEvidenceContains,
  writeRoleEvidence,
  writeBuilderRound,
  writeAuditorRound,
  writeSupervisorRound,
  nodeExecutable,
  targetTestPassed,
  runTargetTests,
  hasRequiredFiles
};
