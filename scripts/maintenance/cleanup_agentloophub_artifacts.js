// W081: Cleanup CLI script
// Usage:
//   node scripts/maintenance/cleanup_agentloophub_artifacts.js --targetDir "C:\MINICS\AGLH_FIX22_REAL_AUTO" --dry-run
//   node scripts/maintenance/cleanup_agentloophub_artifacts.js --targetDir "C:\MINICS\AGLH_FIX22_REAL_AUTO" --apply --keep-latest-runs 3 --archive-before-delete

const path = require('path');
const fs = require('fs');

// Try to load artifactCleaner from src/core
let artifactCleaner;
try {
  artifactCleaner = require('../../src/core/artifactCleaner');
} catch (e) {
  console.error('Cannot load artifactCleaner:', e.message);
  console.error('Ensure you are running from the project root.');
  process.exit(1);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    targetDir: '',
    projectDir: path.resolve(__dirname, '..', '..'),
    dryRun: false,
    apply: false,
    keepLatestRuns: 3,
    archiveBeforeDelete: false
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--targetDir':
        options.targetDir = args[++i] || '';
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--apply':
        options.apply = true;
        break;
      case '--keep-latest-runs':
        options.keepLatestRuns = parseInt(args[++i], 10) || 3;
        break;
      case '--archive-before-delete':
        options.archiveBeforeDelete = true;
        break;
      default:
        break;
    }
  }

  return options;
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function main() {
  const options = parseArgs();

  if (!options.targetDir) {
    console.error('ERROR: --targetDir is required.');
    console.error('Usage: node cleanup_agentloophub_artifacts.js --targetDir "C:\\path\\to\\target" [--dry-run|--apply]');
    process.exit(1);
  }

  if (!options.dryRun && !options.apply) {
    console.log('No mode specified. Defaulting to --dry-run for safety.');
    options.dryRun = true;
  }

  if (options.dryRun && options.apply) {
    console.log('Both --dry-run and --apply specified. Using --dry-run for safety.');
    options.apply = false;
  }

  console.log('=== AgentLoopHub Artifact Cleanup ===');
  console.log('Stage: W081');
  console.log('Target Dir: ' + options.targetDir);
  console.log('Project Dir: ' + options.projectDir);
  console.log('Mode: ' + (options.dryRun ? 'DRY-RUN (no files will be deleted)' : 'APPLY (files will be deleted)'));
  console.log('Keep Latest Runs: ' + options.keepLatestRuns);
  console.log('Archive Before Delete: ' + options.archiveBeforeDelete);
  console.log('');

  // Check targetDir exists
  if (!fs.existsSync(options.targetDir)) {
    console.log('Target directory does not exist: ' + options.targetDir);
    console.log('No artifacts to clean.');
    process.exit(0);
  }

  // Generate manifest
  console.log('Scanning for old artifacts...');
  const manifest = artifactCleaner.generateManifest({
    targetDir: options.targetDir,
    projectDir: options.projectDir,
    keepLatestRuns: options.keepLatestRuns,
    archiveBeforeDelete: options.archiveBeforeDelete,
    mode: options.dryRun ? 'dry-run' : 'apply'
  });

  // Display summary
  console.log('');
  console.log('=== Scan Results ===');
  console.log('Total candidates: ' + manifest.summary.candidateCount);
  console.log('Allowed for cleanup: ' + manifest.summary.allowedCount);
  console.log('Blocked/Skipped: ' + manifest.summary.blockedCount);
  console.log('Estimated space: ' + formatBytes(manifest.summary.estimatedBytes));
  console.log('');

  // Group by category
  const byCategory = {};
  for (const c of manifest.candidates) {
    if (!byCategory[c.category]) byCategory[c.category] = [];
    byCategory[c.category].push(c);
  }

  for (const [cat, items] of Object.entries(byCategory)) {
    const allowed = items.filter(i => i.allowed);
    const blocked = items.filter(i => !i.allowed);
    if (allowed.length > 0) {
      console.log('[' + cat + '] ' + allowed.length + ' files to clean:');
      allowed.forEach(i => console.log('  [ALLOWED] ' + i.path + ' - ' + i.reason));
    }
    if (blocked.length > 0) {
      console.log('[' + cat + '] ' + blocked.length + ' files BLOCKED:');
      blocked.forEach(i => console.log('  [BLOCKED] ' + i.path + ' - ' + i.reason));
    }
  }

  // Write manifest
  const manifestDir = path.join(options.projectDir, '.agentloophub', 'cleanup_archive');
  if (!fs.existsSync(manifestDir)) fs.mkdirSync(manifestDir, { recursive: true });
  const manifestPath = path.join(manifestDir, 'cleanup_manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('');
  console.log('Manifest written to: ' + manifestPath);

  // Execute if apply mode
  if (options.apply) {
    console.log('');
    console.log('=== Executing Cleanup ===');

    const result = artifactCleaner.executeCleanup(manifest, options.archiveBeforeDelete);

    const resultPath = path.join(manifestDir, 'cleanup_result.json');
    fs.writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n', 'utf8');

    console.log('');
    console.log('=== Cleanup Complete ===');
    console.log('Deleted: ' + result.summary.deletedCount + ' items');
    console.log('Archived: ' + result.summary.archivedCount + ' items');
    console.log('Skipped: ' + result.summary.skippedCount + ' items');
    console.log('Blocked: ' + result.summary.blockedCount + ' items');
    console.log('Errors: ' + result.summary.errorCount + ' items');
    console.log('Space freed: ' + formatBytes(result.summary.bytesDeleted));
    console.log('');
    console.log('Result written to: ' + resultPath);

    // Safety summary
    console.log('');
    console.log('=== Safety Check ===');
    console.log('Source files touched: ' + result.safety.sourceFilesTouched);
    console.log('Git touched: ' + result.safety.gitTouched);
    console.log('Node modules touched: ' + result.safety.nodeModulesTouched);
    console.log('Package files touched: ' + result.safety.packageFilesTouched);
    console.log('Credentials touched: ' + result.safety.credentialsTouched);
    console.log('Global CLI config touched: ' + result.safety.globalCliConfigTouched);
    console.log('System files touched: ' + result.safety.systemFilesTouched);
    console.log('Registry touched: ' + result.safety.registryTouched);

    if (result.errors.length > 0) {
      console.log('');
      console.log('ERRORS encountered:');
      result.errors.forEach(e => console.log('  ' + e.path + ': ' + e.error));
    }
  } else {
    console.log('');
    console.log('DRY-RUN complete. No files were deleted.');
    console.log('To apply, run with --apply flag.');
  }
}

main();
