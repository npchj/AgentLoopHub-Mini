const fs = require('fs');
const path = require('path');
const stateManager = require('./stateManager');

const allowedFiles = new Map([
  ['workspace/memory_latest.md', 'memory_latest.md'],
  ['workspace/handoff_latest.md', 'handoff_latest.md'],
  ['workspace/next_builder_prompt.md', 'next_builder_prompt.md'],
  ['workspace/current_builder_prompt.md', 'current_builder_prompt.md'],
  ['workspace/current_auditor_prompt.md', 'current_auditor_prompt.md'],
  ['workspace/archive/archive_index.json', path.join('archive', 'archive_index.json')],
  ['workspace/archive/archive_index.md', path.join('archive', 'archive_index.md')],
  ['workspace/blocked_history.json', 'blocked_history.json'],
  ['workspace/blocked_history.md', 'blocked_history.md']
]);

function nowIso() {
  return new Date().toISOString();
}

function normalizeWorkspacePath(inputPath) {
  const normalized = String(inputPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!allowedFiles.has(normalized)) {
    throw new Error(`Workspace file is not allowed: ${inputPath}`);
  }
  return normalized;
}

function resolveAllowedPath(inputPath) {
  const normalized = normalizeWorkspacePath(inputPath);
  const absolutePath = path.join(stateManager.workspaceDir, allowedFiles.get(normalized));
  const workspaceRoot = path.resolve(stateManager.workspaceDir);
  const resolved = path.resolve(absolutePath);
  if (resolved !== workspaceRoot && !resolved.startsWith(`${workspaceRoot}${path.sep}`)) {
    throw new Error('Resolved path escaped workspace.');
  }
  return { normalized, absolutePath: resolved };
}

function reviewStatusFromState(state) {
  const nextPromptPath = path.join(stateManager.workspaceDir, 'next_builder_prompt.md');
  const nextPromptExists = fs.existsSync(nextPromptPath);
  if (nextPromptExists && !state.next_prompt_reviewed) {
    return 'NEXT_PROMPT_PENDING_REVIEW';
  }
  if (nextPromptExists && state.next_prompt_reviewed) {
    return 'NEXT_PROMPT_REVIEWED';
  }
  return 'NEXT_PROMPT_MISSING';
}

function updateReviewPanelStatus(patch = {}) {
  const currentState = stateManager.readState();
  const merged = { ...currentState, ...patch };
  const reviewPanelStatus = reviewStatusFromState(merged);
  return stateManager.writeState({
    ...merged,
    review_panel_status: reviewPanelStatus
  });
}

function readWorkspaceFile(inputPath) {
  stateManager.ensureWorkspace();
  const { normalized, absolutePath } = resolveAllowedPath(inputPath);
  const content = fs.existsSync(absolutePath) ? fs.readFileSync(absolutePath, 'utf8') : '';
  return {
    ok: true,
    path: normalized,
    content,
    exists: fs.existsSync(absolutePath),
    state: updateReviewPanelStatus()
  };
}

function writeWorkspaceFile(inputPath, content) {
  stateManager.ensureWorkspace();
  const { normalized, absolutePath } = resolveAllowedPath(inputPath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, String(content ?? ''), 'utf8');

  const timestamp = nowIso();
  const patch = {};
  if (normalized === 'workspace/memory_latest.md') {
    patch.memory_last_manual_edit_at = timestamp;
  }
  if (normalized === 'workspace/handoff_latest.md') {
    patch.handoff_last_manual_edit_at = timestamp;
  }
  if (normalized === 'workspace/next_builder_prompt.md') {
    patch.next_prompt_last_manual_edit_at = timestamp;
    patch.next_prompt_reviewed = false;
    patch.next_prompt_reviewed_at = '';
  }

  return {
    ok: true,
    path: normalized,
    saved_at: timestamp,
    state: updateReviewPanelStatus(patch)
  };
}

function getReviewStatus() {
  const state = updateReviewPanelStatus();
  return {
    ok: true,
    next_prompt_reviewed: Boolean(state.next_prompt_reviewed),
    next_prompt_reviewed_at: state.next_prompt_reviewed_at || '',
    review_panel_status: state.review_panel_status,
    memory_last_manual_edit_at: state.memory_last_manual_edit_at || '',
    handoff_last_manual_edit_at: state.handoff_last_manual_edit_at || '',
    next_prompt_last_manual_edit_at: state.next_prompt_last_manual_edit_at || '',
    archive_index_round_count: state.archive_index_round_count || 0,
    last_archive_backfill_at: state.last_archive_backfill_at || '',
    state
  };
}

function markNextPromptReviewed() {
  const timestamp = nowIso();
  const state = updateReviewPanelStatus({
    next_prompt_reviewed: true,
    next_prompt_reviewed_at: timestamp
  });
  return { ok: true, reviewed: true, reviewed_at: timestamp, state };
}

function clearNextPromptReviewed() {
  const state = updateReviewPanelStatus({
    next_prompt_reviewed: false,
    next_prompt_reviewed_at: ''
  });
  return { ok: true, reviewed: false, reviewed_at: '', state };
}

module.exports = {
  allowedFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  getReviewStatus,
  markNextPromptReviewed,
  clearNextPromptReviewed,
  reviewStatusFromState
};
