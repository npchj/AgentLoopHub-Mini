const registry = require('../src/providerRegistry');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed++;
  } else {
    console.error(`[FAIL] ${label}`);
    failed++;
  }
}

const all = registry.getAllProviders();
check('Provider count >= 8', all.length >= 8);

const mockProviders = registry.getMockProviders();
check('Has mock providers', mockProviders.length >= 1);
check('Mock builder exists', registry.getProvider('mock-builder') !== null);
check('Mock builder isMock=true', registry.getProvider('mock-builder').isMock === true);
check('Mock builder isRealLike=false', registry.getProvider('mock-builder').isRealLike === false);
check('Mock builder allowedWhenRealCliDisabled=true', registry.getProvider('mock-builder').allowedWhenRealCliDisabled === true);

check('Mock auditor exists', registry.getProvider('mock-auditor') !== null);
check('Mock auditor isMock=true', registry.getProvider('mock-auditor').isMock === true);

const realLikeProviders = registry.getRealLikeProviders();
check('Has real-like providers', realLikeProviders.length >= 5);

const realIds = ['opencode', 'codex', 'claude', 'gemini', 'goose'];
for (const id of realIds) {
  const p = registry.getProvider(id);
  check(`${id} exists`, p !== null);
  if (p) {
    check(`${id} isRealLike=true`, p.isRealLike === true);
    check(`${id} isMock=false`, p.isMock === false);
    check(`${id} gateRequired=true`, p.gateRequired === true);
    check(`${id} allowedWhenRealCliDisabled=false`, p.allowedWhenRealCliDisabled === false);
    check(`${id} spawnAllowed=false`, p.spawnAllowed === false);
    check(`${id} dryRunOnly=true`, p.dryRunOnly === true);
  }
}

const custom = registry.getCustomProvider();
check('Custom provider exists', custom !== null);
if (custom) {
  check('Custom isCustom=true', custom.isCustom === true);
  check('Custom isRealLike=true', custom.isRealLike === true);
  check('Custom spawnAllowed=false', custom.spawnAllowed === false);
}

const validation = registry.validateRegistry();
check('Registry schema valid', validation.valid);
check('Validation has no errors', validation.errors.length === 0);
check('Validation customProviderPresent', validation.customProviderPresent === true);

all.forEach((p) => {
  const requiredFields = ['id', 'label', 'providerType', 'isMock', 'isRealLike', 'isCustom', 'gateRequired', 'allowedWhenRealCliDisabled', 'spawnAllowed', 'dryRunOnly'];
  for (const field of requiredFields) {
    if (p[field] === undefined || p[field] === null) {
      check(`${p.id} has field ${field}`, false);
    }
  }
});

const summary = registry.registrySummary();
check('Registry summary has all providers', summary.length === all.length);

console.log('');
console.log(`provider registry smoke: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
else console.log('provider registry smoke PASS');
