const REQUIRED_PACKET_SECTIONS = [
  'WINDOW_ID',
  'STAGE_ID',
  'STAGE_NAME',
  'STAGE_TYPE',
  'PARENT_STAGE',
  'COMPLETION_STATUS',
  'EXECUTION_CONCLUSION',
  'SECURITY_BOUNDARY_CHECK',
  'TESTS_RUN',
  'PACKAGE_AND_MAKE',
  'UI_REGRESSION',
  'LEDGER_AND_AUDIT',
  'RISK_NOTES',
  'NEXT_STAGE_RECOMMENDATION',
  'NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE',
  'HANDOFF_PACKET',
  'CURRENT_CONVERSATION_HANDOFF_PACKET'
];

function nowIso() { return new Date().toISOString(); }

function validatePacketCompliance(packetText, stageLabel) {
  const checks = [];
  let allPassed = true;

  function addCheck(item, pass, detail) {
    if (!pass) allPassed = false;
    checks.push({ item, pass, detail: String(detail || '').slice(0, 100) });
  }

  addCheck('packet_text_provided', typeof packetText === 'string' && packetText.length > 0, '');

  if (!packetText || packetText.length === 0) {
    return { passed: false, checks, summary: 'PACKET_EMPTY_OR_MISSING' };
  }

  addCheck('has_chatgpt_review_packet_start', packetText.includes('CHATGPT_REVIEW_PACKET_START'), '');
  addCheck('has_chatgpt_review_packet_end', packetText.includes('CHATGPT_REVIEW_PACKET_END'), '');

  for (const section of REQUIRED_PACKET_SECTIONS) {
    const escapedName = section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hasSection = new RegExp(escapedName + '[=:]', 'i').test(packetText);
    addCheck('section_' + section.toLowerCase(), hasSection, '');
  }

  addCheck('not_only_executive_summary', packetText.length > 500, 'length=' + packetText.length);

  const hasCompressedMemory = packetText.includes('NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE') ||
    packetText.includes('COMPRESSED_MEMORY');
  const hasHandoff = packetText.includes('HANDOFF_PACKET') || packetText.includes('handoff');
  const hasCurrentHandoff = packetText.includes('CURRENT_CONVERSATION_HANDOFF') || packetText.includes('current_handoff');

  addCheck('has_compressed_memory', hasCompressedMemory, '');
  addCheck('has_handoff', hasHandoff, '');
  addCheck('has_current_handoff', hasCurrentHandoff, '');

  addCheck('has_execution_conclusion', packetText.includes('EXECUTION_CONCLUSION'), '');
  addCheck('has_security_boundary', packetText.includes('SECURITY_BOUNDARY_CHECK'), '');
  addCheck('has_ui_regression', packetText.includes('UI_REGRESSION'), '');
  addCheck('has_tests_run', packetText.includes('TESTS_RUN'), '');
  addCheck('has_next_stage', packetText.includes('NEXT_STAGE_RECOMMENDATION'), '');
  addCheck('has_risk_notes', packetText.includes('RISK_NOTES'), '');

  const passCount = checks.filter(c => c.pass).length;

  return {
    passed: allPassed,
    stageLabel: stageLabel || 'UNKNOWN',
    totalSections: REQUIRED_PACKET_SECTIONS.length,
    sectionsPresent: checks.filter(c => c.item.startsWith('section_') && c.pass).length,
    sectionsMissing: checks.filter(c => c.item.startsWith('section_') && !c.pass).map(c => c.item.replace('section_', '')),
    passCount,
    failCount: checks.filter(c => !c.pass).length,
    totalCount: checks.length,
    checks,
    summary: allPassed ? 'PACKET_COMPLIANCE_PASS' : 'PACKET_COMPLIANCE_FAIL',
    verifiedAt: nowIso()
  };
}

function buildW035ComplianceResult(w034PacketText, w033LedgerExists) {
  return {
    stage: 'W035',
    w034PacketCompliant: w034PacketText ? validatePacketCompliance(w034PacketText, 'W034').passed : false,
    w033EvidenceVerified: w033LedgerExists,
    packetComplianceEnforced: true,
    providerNotFoundStateFrozen: false,
    noRealCliSpawnThisStage: true,
    verifiedAt: nowIso()
  };
}

module.exports = { REQUIRED_PACKET_SECTIONS, validatePacketCompliance, buildW035ComplianceResult };
