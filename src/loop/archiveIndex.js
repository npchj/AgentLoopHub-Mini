const fs = require('fs');
const path = require('path');

function nowIso() {
  return new Date().toISOString();
}

function formatRoundId(roundId) {
  return String(roundId).padStart(3, '0');
}

function projectRootFromWorkspace(workspaceDir) {
  return path.dirname(workspaceDir);
}

function projectRelative(workspaceDir, filePath) {
  return path.relative(projectRootFromWorkspace(workspaceDir), filePath).replace(/\\/g, '/');
}

function readArchiveIndex(indexPath, projectName) {
  if (!fs.existsSync(indexPath)) {
    return {
      project_name: projectName,
      updated_at: '',
      rounds: []
    };
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    return {
      project_name: parsed.project_name || projectName,
      updated_at: parsed.updated_at || '',
      rounds: Array.isArray(parsed.rounds) ? parsed.rounds : []
    };
  } catch (_error) {
    return {
      project_name: projectName,
      updated_at: '',
      rounds: []
    };
  }
}

function renderArchiveIndexMarkdown(index) {
  const rows = [
    '# Archive Index',
    '',
    `updated_at: ${index.updated_at}`,
    '',
    '| Round | Stage | Audit Result | Status | Builder Output | Auditor Output | Loop Log | Memory Updated | Handoff Updated | Next Prompt Updated | Backfilled |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  ];

  for (const round of index.rounds) {
    rows.push([
      `| ${round.round_id}`,
      round.stage_id || '',
      round.audit_result || '',
      round.status_after_round || '',
      round.builder_output || '',
      round.auditor_output || '',
      round.loop_log || '',
      String(Boolean(round.memory_updated)),
      String(Boolean(round.handoff_updated)),
      String(Boolean(round.next_builder_prompt_updated)),
      `${String(Boolean(round.backfilled))} |`
    ].join(' | '));
  }

  return `${rows.join('\n')}\n`;
}

function writeArchiveIndex(workspaceDir, index) {
  const archiveDir = path.join(workspaceDir, 'archive');
  const indexJsonPath = path.join(archiveDir, 'archive_index.json');
  const indexMdPath = path.join(archiveDir, 'archive_index.md');
  fs.mkdirSync(archiveDir, { recursive: true });
  fs.writeFileSync(indexJsonPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  fs.writeFileSync(indexMdPath, renderArchiveIndexMarkdown(index), 'utf8');
  return { indexJsonPath, indexMdPath };
}

function fillEmptyFields(target, source) {
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null) {
      continue;
    }
    if (target[key] === undefined || target[key] === null || target[key] === '') {
      target[key] = value;
    }
  }
  return target;
}

function sortRounds(rounds) {
  return rounds.sort((a, b) => Number(a.round_id || 0) - Number(b.round_id || 0));
}

function updateArchiveIndex({
  stateManager,
  state,
  roundId,
  timestamp,
  auditResult,
  builderArchivePath,
  auditorArchivePath,
  loopLogPath,
  artifacts
}) {
  const archiveDir = path.join(stateManager.workspaceDir, 'archive');
  const indexJsonPath = path.join(archiveDir, 'archive_index.json');
  const index = readArchiveIndex(indexJsonPath, state.project_name || stateManager.defaultState.project_name);
  const existing = index.rounds.find((round) => Number(round.round_id) === Number(roundId));
  const record = {
    round_id: roundId,
    stage_id: state.stage_id,
    audit_result: auditResult,
    status_after_round: state.status,
    builder_output: projectRelative(stateManager.workspaceDir, builderArchivePath),
    auditor_output: projectRelative(stateManager.workspaceDir, auditorArchivePath),
    loop_log: projectRelative(stateManager.workspaceDir, loopLogPath),
    memory_updated: Boolean(artifacts.memoryUpdated),
    handoff_updated: Boolean(artifacts.handoffUpdated),
    next_builder_prompt_updated: Boolean(artifacts.nextPromptUpdated),
    backfilled: false,
    created_at: timestamp,
    updated_at: timestamp
  };

  if (existing) {
    Object.assign(existing, record);
  } else {
    index.rounds.push(record);
  }

  index.updated_at = timestamp;
  index.rounds = sortRounds(index.rounds);
  const paths = writeArchiveIndex(stateManager.workspaceDir, index);

  return {
    ...paths,
    roundsCount: index.rounds.length,
    index
  };
}

function parseField(text, field) {
  const pattern = new RegExp(`^${field}=([^\\r\\n]+)`, 'm');
  const match = String(text || '').match(pattern);
  return match ? match[1].trim() : '';
}

function readIfExists(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
}

function fileTimestamp(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    return fallback;
  }
  return fs.statSync(filePath).mtime.toISOString();
}

function discoverRoundIds(workspaceDir) {
  const archiveDir = path.join(workspaceDir, 'archive');
  const logsDir = path.join(workspaceDir, 'logs');
  const roundIds = new Set();
  const patterns = [
    { dir: archiveDir, regex: /^builder_output_round_(\d{3})\.md$/ },
    { dir: archiveDir, regex: /^auditor_output_round_(\d{3})\.md$/ },
    { dir: logsDir, regex: /^loop_round_(\d{3})\.log$/ }
  ];

  for (const { dir, regex } of patterns) {
    if (!fs.existsSync(dir)) {
      continue;
    }
    for (const entry of fs.readdirSync(dir)) {
      const match = entry.match(regex);
      if (match) {
        roundIds.add(Number(match[1]));
      }
    }
  }
  return [...roundIds].sort((a, b) => a - b);
}

function backfillArchiveIndex(stateManager) {
  stateManager.ensureWorkspace();
  const state = stateManager.readState();
  const timestamp = nowIso();
  const archiveDir = path.join(stateManager.workspaceDir, 'archive');
  const logsDir = path.join(stateManager.workspaceDir, 'logs');
  const indexJsonPath = path.join(archiveDir, 'archive_index.json');
  const index = readArchiveIndex(indexJsonPath, state.project_name || stateManager.defaultState.project_name);
  const byRound = new Map(index.rounds.map((round) => [Number(round.round_id), round]));
  const discovered = discoverRoundIds(stateManager.workspaceDir);
  const addedRounds = [];

  for (const roundId of discovered) {
    const label = formatRoundId(roundId);
    const builderPath = path.join(archiveDir, `builder_output_round_${label}.md`);
    const auditorPath = path.join(archiveDir, `auditor_output_round_${label}.md`);
    const logPath = path.join(logsDir, `loop_round_${label}.log`);
    const builderText = readIfExists(builderPath);
    const auditorText = readIfExists(auditorPath);
    const logText = readIfExists(logPath);
    const existing = byRound.get(roundId);
    const record = existing || { round_id: roundId };
    const createdAt = fileTimestamp(logPath, fileTimestamp(builderPath, timestamp));

    fillEmptyFields(record, {
      stage_id: parseField(logText, 'STAGE_ID') || parseField(builderText, 'STAGE_ID') || parseField(auditorText, 'STAGE_ID') || state.stage_id || 'P0-S001',
      audit_result: parseField(logText, 'AUDIT_RESULT') || parseField(auditorText, 'AUDIT_RESULT') || 'UNKNOWN',
      status_after_round: parseField(logText, 'STATE_STATUS') || 'UNKNOWN',
      builder_output: fs.existsSync(builderPath) ? projectRelative(stateManager.workspaceDir, builderPath) : '',
      auditor_output: fs.existsSync(auditorPath) ? projectRelative(stateManager.workspaceDir, auditorPath) : '',
      loop_log: fs.existsSync(logPath) ? projectRelative(stateManager.workspaceDir, logPath) : '',
      memory_updated: true,
      handoff_updated: true,
      next_builder_prompt_updated: true,
      backfilled: existing ? false : true,
      created_at: createdAt,
      updated_at: timestamp
    });

    if (!existing) {
      index.rounds.push(record);
      byRound.set(roundId, record);
      addedRounds.push(roundId);
    }
  }

  index.updated_at = timestamp;
  index.rounds = sortRounds(index.rounds);
  const paths = writeArchiveIndex(stateManager.workspaceDir, index);
  const nextState = stateManager.updateState({
    last_archive_backfill_at: timestamp,
    archive_index_round_count: index.rounds.length,
    last_archive_index_update_at: timestamp,
    last_archive_index_json_path: projectRelative(stateManager.workspaceDir, paths.indexJsonPath),
    last_archive_index_md_path: projectRelative(stateManager.workspaceDir, paths.indexMdPath)
  });

  return {
    ok: true,
    added_rounds: addedRounds,
    discovered_rounds: discovered,
    rounds_count: index.rounds.length,
    indexJsonPath: paths.indexJsonPath,
    indexMdPath: paths.indexMdPath,
    state: nextState
  };
}

module.exports = {
  readArchiveIndex,
  renderArchiveIndexMarkdown,
  updateArchiveIndex,
  backfillArchiveIndex,
  projectRelative
};
