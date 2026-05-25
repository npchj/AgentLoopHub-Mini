const { validateInputContract, getCurrentInputContractSummary } = require('../src/loop/sessionLifecycle');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) { console.log(`[PASS] ${label}`); passed++; }
  else { console.error(`[FAIL] ${label}`); failed++; }
}

// Allowed inputs
const allowedResult = validateInputContract(['memory_latest.md', 'handoff_latest.md', 'current_stage_prompt.md', 'current_round_required_output']);
check('All allowed inputs pass', allowedResult.inputContractValid);
check('Memory allowed', allowedResult.memoryLatestUsed);
check('Handoff allowed', allowedResult.handoffLatestUsed);
check('Stage prompt allowed', allowedResult.currentStagePromptUsed);
check('No historical context detected', !allowedResult.historicalContextDetected);
check('Result is PASS', allowedResult.result === 'PASS');

// Blocked: archive full text
const archiveBlocked = validateInputContract(['memory_latest.md', 'archive_full_text']);
check('Archive full text blocked', !archiveBlocked.inputContractValid);
check('Archive in blockedFiles', archiveBlocked.blockedFiles.includes('archive_full_text'));
check('Historical context detected', archiveBlocked.historicalContextDetected);

// Blocked: logs full text
const logsBlocked = validateInputContract(['memory_latest.md', 'logs_full_text']);
check('Logs full text blocked', !logsBlocked.inputContractValid);

// Blocked: previous terminal transcript
const transcriptBlocked = validateInputContract(['memory_latest.md', 'previous_terminal_transcript']);
check('Terminal transcript blocked', !transcriptBlocked.inputContractValid);
check('Transcript injected flag', transcriptBlocked.previousTranscriptInjected);

// Blocked: old conversation full text
const convBlocked = validateInputContract(['memory_latest.md', 'old_conversation_full_text']);
check('Old conversation blocked', !convBlocked.inputContractValid);

// Blocked: full history text
const historyBlocked = validateInputContract(['memory_latest.md', 'full_history_text']);
check('Full history blocked', !historyBlocked.inputContractValid);

// Blocked: all archive files
const allArchiveBlocked = validateInputContract(['memory_latest.md', 'all_archive_files']);
check('All archive files blocked', !allArchiveBlocked.inputContractValid);

// Blocked: all log files
const allLogsBlocked = validateInputContract(['memory_latest.md', 'all_log_files']);
check('All log files blocked', !allLogsBlocked.inputContractValid);

// Mixed: some allowed, some blocked
const mixed = validateInputContract(['memory_latest.md', 'handoff_latest.md', 'archive_full_text', 'previous_terminal_transcript']);
check('Mixed: blocked', !mixed.inputContractValid);
check('Mixed: memory still allowed', mixed.memoryLatestUsed);
check('Mixed: 2 blocked files', mixed.blockedFiles.length === 2);

// All blocked
const allBlocked = validateInputContract(['archive_full_text', 'logs_full_text', 'previous_terminal_transcript']);
check('All blocked: not valid', !allBlocked.inputContractValid);
check('All blocked: 3 blocked', allBlocked.blockedFiles.length === 3);

// Summary
const summary = getCurrentInputContractSummary();
check('Summary has allowed list', summary.allowed.length === 4);
check('Summary has blocked list', summary.blocked.length === 7);
check('Summary has note', summary.note.length > 0);

console.log(`\ninput contract smoke: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
else console.log('input contract smoke PASS');
