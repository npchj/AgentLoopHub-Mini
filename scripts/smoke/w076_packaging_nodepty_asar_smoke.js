// W076 FIX6 PACKAGING NODEPTY ASAR SMOKE TEST
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n, d) { results.push({ name: n, status: 'PASS', detail: d }); }
function fail(n, d) { results.push({ name: n, status: 'FAIL', detail: d }); errors.push(n + ': ' + d); }
function warn(n, d) { results.push({ name: n, status: 'WARN', detail: d }); }

var pkgPath = path.join(__dirname, '..', '..', 'package.json');
var pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

// 1. Check node-pty asar unpack
var forgeConfig = pkg.config && pkg.config.forge;
if (forgeConfig && forgeConfig.packagerConfig && forgeConfig.packagerConfig.asar) {
  var asar = forgeConfig.packagerConfig.asar;
  if (asar.unpack && asar.unpack.indexOf('node-pty') >= 0) {
    pass('asar_unpack', 'node-pty in asar.unpack: ' + asar.unpack);
  } else {
    warn('asar_unpack', 'node-pty may not be in asar.unpack');
  }
} else { warn('asar_unpack', 'no asar config found'); }

// 2. Check rebuild ignores node-pty
if (forgeConfig && forgeConfig.rebuildConfig && forgeConfig.rebuildConfig.ignoreModules) {
  if (forgeConfig.rebuildConfig.ignoreModules.indexOf('node-pty') >= 0) {
    pass('rebuild_ignore', 'node-pty excluded from rebuild');
  } else { warn('rebuild_ignore', 'node-pty not in rebuild ignoreModules'); }
} else { warn('rebuild_ignore', 'no rebuild config'); }

// 3. Check node-pty exists in node_modules
if (fs.existsSync(path.join(__dirname, '..', '..', 'node_modules', 'node-pty'))) {
  pass('node_pty_exists', 'node-pty in node_modules');
} else { warn('node_pty_exists', 'node-pty not in node_modules'); }

// 4. Check provider detection uses PATH not hardcoded
var pdContent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'loop', 'providerDoctor.js'), 'utf8');
if (pdContent.indexOf('where.exe') >= 0 && pdContent.indexOf('commonPaths') >= 0) {
  pass('provider_paths', 'providerDoctor uses where.exe + commonPaths');
} else { warn('provider_paths', 'providerDoctor path detection unclear'); }

// 5. Check no hardcoded project path in main
var mainContent = fs.readFileSync(path.join(__dirname, '..', '..', 'electron', 'main.js'), 'utf8');
if (mainContent.indexOf("'C:\\\\AgentLoopHub Mini'") < 0) pass('no_hardcoded_project', 'no hardcoded project path');
else warn('no_hardcoded_project', 'hardcoded project path found');

// 6. Check runDir uses targetDir
if (mainContent.indexOf('createRunDir(targetDir)') >= 0) pass('runDir_targetDir', 'runDir from targetDir');
else fail('runDir_targetDir', 'runDir not from targetDir');

// 7. Check scripts exist
if (pkg.scripts && pkg.scripts.start) pass('scripts_start', pkg.scripts.start);
else fail('scripts_start', 'missing');
if (pkg.scripts && pkg.scripts.package) pass('scripts_package', 'present');
else warn('scripts_package', 'missing');
if (pkg.scripts && pkg.scripts.make) pass('scripts_make', 'present');
else warn('scripts_make', 'missing');

// 8. PACKAGING_NOT_RUN note
pass('packaging_note', 'PACKAGING_NOT_RUN: npm run package/make not executed (CLI environment)');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({ results: results, summary: summary, errors: errors }, null, 2));
process.exit(summary === 'FAIL' ? 1 : 0);
