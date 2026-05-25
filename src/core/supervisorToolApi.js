// W081: Supervisor Tool API
// Exposes stable API for Supervisor CLI to call Worker/Reviewer slots
// Implementation: File command queue for MVP, extensible to JSON-RPC/MCP

const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

// ---- Tool command queue (file-based for MVP) ----
function getToolQueuePath(runDir) {
  return path.join(runDir, 'tool_queue.jsonl');
}

function getToolResultPath(runDir, toolId) {
  return path.join(runDir, 'tool_results', toolId + '.json');
}

function writeToolRequest(runDir, request) {
  const toolId = 'tool_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  const req = Object.assign({}, request, {
    toolId,
    timestamp: nowIso(),
    status: 'pending'
  });
  const queuePath = getToolQueuePath(runDir);
  const dir = path.dirname(queuePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(queuePath, JSON.stringify(req) + '\n', 'utf8');
  return req;
}

function writeToolResponse(runDir, toolId, response) {
  const resp = Object.assign({}, response, {
    toolId,
    timestamp: nowIso(),
    status: response.error ? 'error' : 'completed'
  });
  const respPath = getToolResultPath(runDir, toolId);
  const dir = path.dirname(respPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(respPath, JSON.stringify(resp, null, 2) + '\n', 'utf8');
  return resp;
}

function readToolResponse(runDir, toolId) {
  const respPath = getToolResultPath(runDir, toolId);
  if (!fs.existsSync(respPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(respPath, 'utf8'));
  } catch (_) {
    return null;
  }
}

// ---- Tool Definitions ----
const TOOL_DEFINITIONS = {
  get_run_state: {
    name: 'get_run_state',
    description: 'Get current run state including round, phase, status',
    params: []
  },
  list_rounds: {
    name: 'list_rounds',
    description: 'List all completed rounds for current run',
    params: []
  },
  call_worker: {
    name: 'call_worker',
    description: 'Dispatch Worker slot to execute a task on the target directory',
    params: ['task', 'round', 'provider']
  },
  call_reviewer: {
    name: 'call_reviewer',
    description: 'Dispatch Reviewer slot to review Worker output',
    params: ['workerResultPath', 'round']
  },
  read_result: {
    name: 'read_result',
    description: 'Read result.json from a step directory',
    params: ['stepDir']
  },
  write_decision: {
    name: 'write_decision',
    description: 'Write supervisor decision for current round',
    params: ['decision', 'nextAction', 'reason']
  },
  request_handoff: {
    name: 'request_handoff',
    description: 'Request supervisor epoch handoff (generation change)',
    params: ['reason', 'currentEpoch']
  },
  mark_done: {
    name: 'mark_done',
    description: 'Mark current run as FINISHED',
    params: ['reason']
  },
  mark_blocked: {
    name: 'mark_blocked',
    description: 'Mark current run as BLOCKED',
    params: ['reason', 'suggestedAction']
  },
  request_cleanup_preview: {
    name: 'request_cleanup_preview',
    description: 'Request a dry-run cleanup preview of old test artifacts',
    params: ['targetDir']
  },
  read_cleanup_manifest: {
    name: 'read_cleanup_manifest',
    description: 'Read the cleanup manifest for the current target directory',
    params: ['runDir']
  }
};

function getToolDefinitions() {
  return TOOL_DEFINITIONS;
}

function validateToolCall(toolName, params = {}) {
  const def = TOOL_DEFINITIONS[toolName];
  if (!def) return { valid: false, reason: 'Unknown tool: ' + toolName };
  for (const param of def.params) {
    if (params[param] === undefined) {
      return { valid: false, reason: 'Missing required param: ' + param };
    }
  }
  return { valid: true };
}

// ---- Tool call log ----
function logToolCall(runDir, toolId, toolName, params, result) {
  const logPath = path.join(runDir, 'tool_calls.jsonl');
  const dir = path.dirname(logPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const entry = {
    toolId,
    toolName,
    params,
    result,
    timestamp: nowIso()
  };
  fs.appendFileSync(logPath, JSON.stringify(entry) + '\n', 'utf8');
}

module.exports = {
  TOOL_DEFINITIONS,
  getToolDefinitions,
  validateToolCall,
  writeToolRequest,
  writeToolResponse,
  readToolResponse,
  logToolCall,
  getToolQueuePath,
  getToolResultPath,
  nowIso
};
