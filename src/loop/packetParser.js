const BUILDER_START = '===== BUILDER_RESULT_PACKET_START =====';
const BUILDER_END = '===== BUILDER_RESULT_PACKET_END =====';
const MEMORY_START = '===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_START =====';
const MEMORY_END = '===== NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE_END =====';
const HANDOFF_START = '===== HANDOFF_PACKET_START =====';
const HANDOFF_END = '===== HANDOFF_PACKET_END =====';
const AUDITOR_START = '===== AUDITOR_RESULT_PACKET_START =====';
const AUDITOR_END = '===== AUDITOR_RESULT_PACKET_END =====';
const SUPERVISOR_START = '===== SUPERVISOR_DECISION_PACKET_START =====';
const SUPERVISOR_END = '===== SUPERVISOR_DECISION_PACKET_END =====';

function extractBlock(text = '', startMarker, endMarker) {
  const source = String(text);
  const start = source.indexOf(startMarker);
  if (start === -1) {
    return '';
  }

  const contentStart = start + startMarker.length;
  const end = source.indexOf(endMarker, contentStart);
  if (end === -1) {
    return '';
  }

  return source.slice(contentStart, end).trim();
}

function extractLastBlock(text = '', startMarker, endMarker) {
  const source = String(text);
  const end = source.lastIndexOf(endMarker);
  if (end === -1) {
    return '';
  }

  const start = source.lastIndexOf(startMarker, end);
  if (start === -1) {
    return '';
  }

  return source.slice(start + startMarker.length, end).trim();
}

function parseKeyValuePacket(block = '') {
  const parsed = {};
  for (const rawLine of String(block).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.includes('=')) {
      continue;
    }
    const index = line.indexOf('=');
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    parsed[key] = value;
  }
  return parsed;
}

function parseExplicitAuditResult(text = '') {
  const auditMatches = Array.from(String(text).matchAll(/\bAUDIT_RESULT\s*=\s*(PASS|PARTIAL|FAIL|BLOCKED|FINISHED)\b/gi));
  if (auditMatches.length > 0) {
    return auditMatches[auditMatches.length - 1][1].toUpperCase();
  }
  return 'UNKNOWN';
}

function parseAuditResult(text = '') {
  const explicit = parseExplicitAuditResult(text);
  if (explicit !== 'UNKNOWN') {
    return explicit;
  }

  const upperText = String(text).toUpperCase();
  if (upperText.includes('PARTIAL')) {
    return 'PARTIAL';
  }
  if (upperText.includes('FINISHED')) {
    return 'FINISHED';
  }
  if (upperText.includes('BLOCKED')) {
    return 'BLOCKED';
  }
  if (upperText.includes('FAIL')) {
    return 'FAIL';
  }
  if (upperText.includes('PASS')) {
    return 'PASS';
  }

  return 'UNKNOWN';
}

function parseExplicitSupervisorDecision(text = '') {
  const matches = Array.from(String(text).matchAll(/\b(?:SUPERVISOR_FIX22_ROUND_\d+_DECISION|SUPERVISOR_FIX19_ROUND_\d+_DECISION|SUPERVISOR_DECISION|DECISION)\s*=\s*(CONTINUE|PASS|BLOCKED|FAIL|STOP|PARTIAL_TARGET_DIR_NO_EVIDENCE)\b/gi));
  if (matches.length > 0) {
    return matches[matches.length - 1][1].toUpperCase();
  }
  return 'UNKNOWN';
}

function parseSupervisorDecision(text = '') {
  const block = extractLastBlock(text, SUPERVISOR_START, SUPERVISOR_END);
  const fields = parseKeyValuePacket(block);
  const direct = fields.SUPERVISOR_DECISION || fields.DECISION || '';
  const explicit = parseExplicitSupervisorDecision(text);
  const decisionMatch = String(direct || '').match(/\b(CONTINUE|PASS|BLOCKED|FAIL|STOP|PARTIAL_TARGET_DIR_NO_EVIDENCE)\b/i);
  return {
    type: 'supervisor',
    resultBlock: block,
    fields,
    decision: explicit !== 'UNKNOWN'
      ? explicit
      : (decisionMatch ? decisionMatch[1].toUpperCase() : 'UNKNOWN')
  };
}

function parseMemoryPackage(text = '') {
  return extractLastBlock(text, MEMORY_START, MEMORY_END);
}

function parseHandoffPacket(text = '') {
  return extractLastBlock(text, HANDOFF_START, HANDOFF_END);
}

function parseBuilderPacket(text = '') {
  const resultBlock = extractLastBlock(text, BUILDER_START, BUILDER_END);
  const memoryBlock = parseMemoryPackage(text);
  const handoffBlock = parseHandoffPacket(text);

  return {
    type: 'builder',
    resultBlock,
    memoryBlock,
    handoffBlock,
    fields: parseKeyValuePacket(resultBlock)
  };
}

function parseAuditorPacket(text = '') {
  const resultBlock = extractLastBlock(text, AUDITOR_START, AUDITOR_END);
  const fields = parseKeyValuePacket(resultBlock);
  const explicitAuditResult = parseExplicitAuditResult(text);
  const auditResult = explicitAuditResult !== 'UNKNOWN'
    ? explicitAuditResult
    : (fields.AUDIT_RESULT || parseAuditResult(resultBlock || text));

  return {
    type: 'auditor',
    resultBlock,
    fields,
    auditResult
  };
}

function isPacketComplete(type, parsed = {}) {
  if (type === 'builder') {
    return Boolean(parsed.resultBlock && parsed.memoryBlock && parsed.handoffBlock);
  }
  if (type === 'auditor') {
    return Boolean(parsed.resultBlock && ['PASS', 'PARTIAL', 'FAIL', 'BLOCKED', 'FINISHED'].includes(parsed.auditResult));
  }
  if (type === 'supervisor') {
    return Boolean(parsed.resultBlock && ['CONTINUE', 'PASS', 'BLOCKED', 'FAIL', 'STOP', 'PARTIAL_TARGET_DIR_NO_EVIDENCE'].includes(parsed.decision));
  }
  return false;
}

module.exports = {
  parseBuilderPacket,
  parseAuditorPacket,
  parseSupervisorDecision,
  parseAuditResult,
  parseExplicitAuditResult,
  extractBlock,
  extractLastBlock,
  parseKeyValuePacket,
  parseMemoryPackage,
  parseHandoffPacket,
  isPacketComplete
};
