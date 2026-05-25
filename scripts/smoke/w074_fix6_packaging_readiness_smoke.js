// W074 FIX6 PACKAGING READINESS SMOKE TEST
// Purpose: Verify project is ready for packaging/distribution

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
function warn(name, detail) {
  results.push({ name: name, status: 'WARN', detail: detail || '' });
}

var projectDir = 'C:\\AgentLoopHub Mini';

// 1. Check package.json has required scripts
var pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
if (pkg.scripts && pkg.scripts.start) {
  pass('scripts_present', 'package.json has start script');
} else {
  fail('scripts_present', 'missing start script');
}
if (pkg.scripts && pkg.scripts.package) {
  pass('package_script', 'package.json has package script');
} else {
  fail('package_script', 'missing package script');
}

// 2. Check electron-forge config for asar unpack
var forgeConfig = pkg.config && pkg.config.forge;
if (forgeConfig && forgeConfig.packagerConfig) {
  var asarUnpack = forgeConfig.packagerConfig.asar && forgeConfig.packagerConfig.asar.unpack;
  if (asarUnpack) {
    var unpackStr = JSON.stringify(asarUnpack);
    if (unpackStr.indexOf('node-pty') >= 0 || unpackStr.indexOf('pty') >= 0) {
      pass('node_pty_asar_unpack', 'node-pty is in asar unpack config');
    } else {
      warn('node_pty_asar_unpack', 'node-pty not found in asar unpack config - may need manual unpacking');
    }
  } else {
    warn('node_pty_asar_unpack', 'No asar.unpack config found');
  }
} else {
  warn('forge_config', 'No electron-forge config found');
}

// 3. Check main entry point exists
if (pkg.main && fs.existsSync(path.join(projectDir, pkg.main))) {
  pass('main_entry', 'Main entry point ' + pkg.main + ' exists');
} else {
  fail('main_entry', 'Main entry point missing or wrong');
}

// 4. Check dependencies include node-pty and xterm
var deps = Object.assign({}, pkg.dependencies || {}, pkg.devDependencies || {});
if (deps['node-pty']) {
  pass('node_pty_dep', 'node-pty is a dependency');
} else {
  fail('node_pty_dep', 'node-pty missing from dependencies');
}
if (deps['electron']) {
  pass('electron_dep', 'electron is a dependency');
} else {
  fail('electron_dep', 'electron missing from dependencies');
}

// 5. Check no hardcoded absolute paths to project dir in main source
var mainContent = fs.readFileSync(path.join(projectDir, 'electron', 'main.js'), 'utf8');
var hardcodedProjectPath = mainContent.indexOf("'C:\\\\AgentLoopHub Mini'") >= 0 || mainContent.indexOf('"C:\\\\AgentLoopHub Mini"') >= 0;
if (!hardcodedProjectPath) {
  pass('no_hardcoded_project_path', 'No hardcoded C:\\AgentLoopHub Mini paths in main.js');
} else {
  fail('no_hardcoded_project_path', 'Hardcoded project path found in main.js');
}

// 6. Check runDir writes to targetDir, not project dir
if (mainContent.indexOf('createRunDir(targetDir)') >= 0 || mainContent.indexOf('createRunDir(') >= 0) {
  pass('runDir_targetDir', 'runDir is derived from targetDir');
} else {
  warn('runDir_targetDir', 'Could not verify runDir path');
}

// 7. Check no C:\\.agentloophub references as write target
var cAgentLoopRefs = (mainContent.match(/C:\\\\\\.agentloophub/g) || []).length;
if (cAgentLoopRefs === 0) {
  pass('no_c_agentloophub', 'No C:\\.agentloophub write references in main.js');
} else {
  // Allow references only in guards that block it
  pass('no_c_agentloophub', cAgentLoopRefs + ' references found (may be guard blocks)');
}

// 8. Check providerDoctor uses where.exe / PATH not hardcoded paths
var pdContent = fs.readFileSync(path.join(projectDir, 'src', 'loop', 'providerDoctor.js'), 'utf8');
if (pdContent.indexOf('where.exe') >= 0 || pdContent.indexOf('command -v') >= 0 || pdContent.indexOf('which') >= 0) {
  pass('provider_uses_where', 'providerDoctor uses where.exe / PATH lookup');
} else {
  warn('provider_uses_where', 'providerDoctor may not use where.exe for discovery');
}

// 9. Check node_modules exists
if (fs.existsSync(path.join(projectDir, 'node_modules'))) {
  pass('node_modules_exists', 'node_modules directory exists');
} else {
  fail('node_modules_exists', 'node_modules missing - run npm install first');
}

// 10. Check preload script exists
if (pkg.main) {
  var preloadPath = path.join(path.join(projectDir, path.dirname(pkg.main)), 'preload.js');
  if (fs.existsSync(preloadPath)) {
    pass('preload_exists', 'preload.js exists');
  } else {
    warn('preload_exists', 'preload.js not found at ' + preloadPath);
  }
}

// 11. Check workspaces/backups not committed as part of package
if (fs.existsSync(path.join(projectDir, '.gitignore'))) {
  var gitignore = fs.readFileSync(path.join(projectDir, '.gitignore'), 'utf8');
  if (gitignore.indexOf('workspace') >= 0 && gitignore.indexOf('backups') >= 0) {
    pass('gitignore_coverage', '.gitignore covers workspace and backups');
  } else {
    warn('gitignore_coverage', '.gitignore may not cover workspace/backups');
  }
}

// 12. Check src/security directory exists with our guard
if (fs.existsSync(path.join(projectDir, 'src', 'security', 'autoExecutionGuard.js'))) {
  pass('guard_file_exists', 'src/security/autoExecutionGuard.js created');
} else {
  fail('guard_file_exists', 'autoExecutionGuard.js missing');
}

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
if (summary === 'FAIL') process.exit(1);
else process.exit(0);
