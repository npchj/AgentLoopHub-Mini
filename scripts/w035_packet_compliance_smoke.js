const { validatePacketCompliance, REQUIRED_PACKET_SECTIONS } = require('../src/loop/w035PacketCompliance');

let p = 0, f = 0;
function check(l, c) { if (c) { console.log('[PASS] ' + l); p++; } else { console.error('[FAIL] ' + l); f++; } }

// Test 1: Empty/missing packet
const emptyResult = validatePacketCompliance('', 'TEST');
check('Empty packet fails', emptyResult.passed === false);
check('Empty packet reason', emptyResult.summary === 'PACKET_EMPTY_OR_MISSING');

// Test 2: Executive summary only (too short)
const shortResult = validatePacketCompliance('Stage done. All tests pass.', 'TEST');
check('Short text fails', shortResult.passed === false);
check('Not only summary flag', shortResult.checks.find(c => c.item === 'not_only_executive_summary').pass === false);

// Test 3: Complete valid packet
const validPacket = `===== CHATGPT_REVIEW_PACKET_START =====
WINDOW_ID=TEST-001
STAGE_ID=TEST-S001
STAGE_NAME=TEST
STAGE_TYPE=TEST
PARENT_STAGE=NONE
COMPLETION_STATUS=PASS
EXECUTION_CONCLUSION: passed=true
SECURITY_BOUNDARY_CHECK: real_cli_spawn_attempted_this_stage=false
TESTS_RUN: all pass
PACKAGE_AND_MAKE: done
UI_REGRESSION: pass
LEDGER_AND_AUDIT: verified
RISK_NOTES: none
NEXT_STAGE_RECOMMENDATION: continue
NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE: test state
HANDOFF_PACKET: test handoff
CURRENT_CONVERSATION_HANDOFF_PACKET: test current
===== CHATGPT_REVIEW_PACKET_END =====`;

const validResult = validatePacketCompliance(validPacket, 'TEST');
check('Valid packet passes', validResult.passed === true);
check('Has start marker', validResult.checks.find(c => c.item === 'has_chatgpt_review_packet_start').pass);
check('Has end marker', validResult.checks.find(c => c.item === 'has_chatgpt_review_packet_end').pass);
check('All required sections present', validResult.sectionsPresent === REQUIRED_PACKET_SECTIONS.length);

// Test 4: Missing sections
const missingPacket = `===== CHATGPT_REVIEW_PACKET_START =====
WINDOW_ID=TEST
STAGE_ID=TEST
COMPLETION_STATUS=PASS
===== CHATGPT_REVIEW_PACKET_END =====`;

const missingResult = validatePacketCompliance(missingPacket, 'TEST');
check('Missing sections detected', missingResult.passed === false);
check('Has missing sections', missingResult.sectionsMissing.length > 0);

// Test 5: Missing both markers
const noMarkers = 'Just some random text without markers';
const noMarkersResult = validatePacketCompliance(noMarkers, 'TEST');
check('No markers fails', noMarkersResult.passed === false);

console.log('\nW035 packet compliance: ' + p + ' passed, ' + f + ' failed');
if (f > 0) process.exitCode = 1; else console.log('W035 packet compliance smoke PASS');
