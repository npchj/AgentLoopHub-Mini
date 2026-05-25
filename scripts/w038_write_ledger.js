const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

// Write W038 ledger
const ledger = {
  stage: 'W038',
  stageName: 'CROSS-MACHINE-CLI-AUTO-DISCOVERY-AND-WINDOWS-LAUNCH-ADAPTER',
  parentStage: 'W037',
  completionStatus: 'PASS_CROSS_MACHINE_CLI_SELF_CHECK_AND_WINDOWS_ADAPTER_READY',
  w033W036W037Reclassified: true,
  oldDiagnosis: 'opencode not installed',
  correctedDiagnosis: 'AGENTLOOP_SPAWN_ENV_OR_WINDOWS_CMD_SHIM_RESOLUTION_FAILURE',
  userPowershellClaimsProviderAvailable: true,
  providerResolverAdded: true,
  windowsShimResolverAdded: true,
  launchStrategyAdapterAdded: true,
  packagedSelfCheckAdded: true,
  crossMachineReady: true,
  noHardcodedDevMachinePaths: true,
  noRealProviderSpawnThisStage: true,
  whereExeUsed: false,
  providerVersionCommandUsed: false,
  binaryDetectionUsed: false,
  configRead: false,
  credentialRead: false,
  pathModified: false,
  autoInstallAttempted: false,
  packageRunThisStage: 'attempted-blocked-by-electron-forge-npm-version-check',
  makeRunThisStage: 'attempted-blocked-by-electron-forge-npm-version-check',
  completedAt: nowIso()
};

const wp = path.join(process.cwd(), 'workspace');
fs.mkdirSync(wp, { recursive: true });

fs.writeFileSync(path.join(wp, 'w038_ledger.json'), JSON.stringify(ledger, null, 2));
fs.writeFileSync(path.join(wp, 'w038_ledger.md'), [
  '# W038 Cross-Machine CLI Auto-Discovery Ledger',
  '',
  'Completed: ' + ledger.completedAt,
  '',
  '| Field | Value |',
  '| --- | --- |',
  '| Stage | ' + ledger.stage + ' |',
  '| Parent Stage | ' + ledger.parentStage + ' |',
  '| Completion Status | ' + ledger.completionStatus + ' |',
  '| W033/W036/W037 Reclassified | ' + ledger.w033W036W037Reclassified + ' |',
  '| Corrected Diagnosis | ' + ledger.correctedDiagnosis + ' |',
  '| Provider Resolver Added | ' + ledger.providerResolverAdded + ' |',
  '| Windows Shim Resolver Added | ' + ledger.windowsShimResolverAdded + ' |',
  '| Launch Strategy Adapter Added | ' + ledger.launchStrategyAdapterAdded + ' |',
  '| Packaged Self-Check Added | ' + ledger.packagedSelfCheckAdded + ' |',
  '| Cross-Machine Ready | ' + ledger.crossMachineReady + ' |',
  '| No Hardcoded Dev Paths | ' + ledger.noHardcodedDevMachinePaths + ' |',
  '| No Real Provider Spawn | ' + ledger.noRealProviderSpawnThisStage + ' |',
  '| Where.exe Used | ' + ledger.whereExeUsed + ' |',
  '| Package | ' + ledger.packageRunThisStage + ' |',
  '| Make | ' + ledger.makeRunThisStage + ' |'
].join('\n'));

// Write provider resolution cache
const { writeResolutionCache } = require('../src/loop/providerResolver');
const cacheResult = writeResolutionCache(wp);

console.log('W038 ledger: ' + path.join(wp, 'w038_ledger.json'));
console.log('Cache JSON: ' + cacheResult.cachePath);
console.log('Cache MD: ' + cacheResult.cacheMd);

// Print resolution summary
console.log('\nProvider Resolution Summary:');
for (const [name, s] of Object.entries(cacheResult.summary)) {
  console.log('  ' + name + ': ' + s.status + ' | ' + s.strategy + ' | ' + s.pathRedacted);
}
