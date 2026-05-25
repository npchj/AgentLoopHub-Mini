const stateManager = require('../src/state/stateManager');
const archiveIndex = require('../src/loop/archiveIndex');

const result = archiveIndex.backfillArchiveIndex(stateManager);

console.log('archive index backfill PASS');
console.log(`discovered_rounds=${result.discovered_rounds.map((round) => String(round).padStart(3, '0')).join(',')}`);
console.log(`added_rounds=${result.added_rounds.map((round) => String(round).padStart(3, '0')).join(',') || 'none'}`);
console.log(`archive_index_round_count=${result.rounds_count}`);
