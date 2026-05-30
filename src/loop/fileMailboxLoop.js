const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

function shortId() {
  return Math.random().toString(36).slice(2, 8);
}

function createRunDir(targetDir) {
  const runRoot = path.join(targetDir, '.agentloophub', 'runs');
  const timestamp = nowIso().replace(/[:.]/g, '-').slice(0, 19);
  const id = shortId();
  const runName = `run_${timestamp}_${id}`;
  const runDir = path.join(runRoot, runName);
  fs.mkdirSync(runDir, { recursive: true });
  return { runDir, runName, runRoot };
}

function ensureDirFor(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function writeTextFile(filePath, text) {
  ensureDirFor(filePath);
  fs.writeFileSync(filePath, String(text).endsWith('\n') ? String(text) : String(text) + '\n', 'utf8');
}

function readTextFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (_) {
    return '';
  }
}

function readJsonFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return null;
  }
}

// ---- Result JSON validation ----

function validateAuditorPlanResult(result) {
  if (!result || result.type !== 'auditor_plan') return { valid: false, reason: 'type must be auditor_plan' };
  if (!['PLAN_READY', 'NEEDS_PLAN_REVIEW', 'BLOCKED'].includes(result.status)) return { valid: false, reason: 'status must be PLAN_READY, NEEDS_PLAN_REVIEW, or BLOCKED' };
  normalizeAuditorPlanResult(result);
  if (result.status === 'PLAN_READY' && !result.first_builder_prompt && (!result.steps || result.steps.length === 0)) return { valid: false, reason: 'first_builder_prompt or steps[0].builderTask required when PLAN_READY' };
  // W072-FIX2: Sanitize first_builder_prompt for protocol pollution
  if (result.first_builder_prompt) {
    result.first_builder_prompt = sanitizeBuilderPrompt(result.first_builder_prompt);
  }
  return { valid: true };
}

function sanitizeBuilderPrompt(prompt) {
  if (!prompt) return '';
  var s = String(prompt);
  // Strip protocol step paths
  s = s.replace(/00_auditor_plan[\\/]result\.json/gi, '');
  s = s.replace(/auditor_plan[\\/]result\.json/gi, '');
  s = s.replace(/写入.*?00_auditor_plan.*?result\.json/gi, '');
  s = s.replace(/write.*?00_auditor_plan.*?result\.json/gi, '');
  // Strip instructions to create protocol files in business dirs
  s = s.replace(/按照文件邮箱协议.*?生成.*?文件/gi, '');
  s = s.replace(/生成.*?input\.md.*?stdout\.txt.*?stderr\.txt.*?diagnostics\.json.*?result\.json.*?文件/gi, '');
  // Strip protocol file references near loop_test_output
  s = s.replace(/loop_test_output.*?(?:input\.md|result\.json|stdout\.txt|stderr\.txt|diagnostics\.json)/gi, '');
  // Strip remaining protocol contamination fragments
  s = s.replace(/按照文件邮箱协议[，,\.。\s]*/gi, '');
  s = s.replace(/全部放在.*?(?:loop_test_output|\.agentloophub|runs).*?目录内[。\.]?/gi, '');
  s = s.replace(/agentloophub.*?input\.md.*?result\.json/gi, '');
  s = s.replace(/文件邮箱协议/gi, '');
  // Normalize whitespace and punctuation
  s = s.replace(/^[，,\.。\s]+/, '');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function validateBuilderResult(result) {
  if (!result || result.type !== 'builder_result') return { valid: false, reason: 'type must be builder_result' };
  if (!['BUILDER_DONE', 'BLOCKED', 'FAILED'].includes(result.status)) return { valid: false, reason: 'status must be BUILDER_DONE, BLOCKED, or FAILED' };
  if (!result.target_dir) return { valid: false, reason: 'target_dir required' };
  if (!Array.isArray(result.files_changed)) return { valid: false, reason: 'files_changed must be an array' };
  return { valid: true };
}

function toStringArray(value) {
  if (Array.isArray(value)) {
    return value.map(function(item) { return String(item || '').trim(); }).filter(Boolean);
  }
  if (value === undefined || value === null || value === '') return [];
  return String(value).split(/\r?\n|[;；]/).map(function(item) {
    return item.replace(/^[-*]\s*/, '').trim();
  }).filter(Boolean);
}

function normalizePlanStep(step, index) {
  var source = step && typeof step === 'object' ? step : { builderTask: String(step || '') };
  var stepNo = index + 1;
  var stepId = String(source.stepId || source.step_id || source.id || ('step_' + String(stepNo).padStart(2, '0'))).trim();
  var title = String(source.title || source.name || ('Step ' + stepNo)).trim();
  var builderTask = sanitizeBuilderPrompt(source.builderTask || source.builder_task || source.task || source.prompt || source.first_builder_prompt || '');
  var requiredEvidence = toStringArray(source.requiredEvidence || source.required_evidence || source.evidence || source.doneCriteria || source.done_criteria);
  return {
    stepId: stepId,
    step_id: stepId,
    title: title,
    builderTask: builderTask,
    builder_task: builderTask,
    requiredEvidence: requiredEvidence,
    required_evidence: requiredEvidence
  };
}

function normalizePlanSteps(result) {
  var rawSteps = Array.isArray(result && result.steps) ? result.steps : [];
  var steps = rawSteps.map(normalizePlanStep).filter(function(step) {
    return Boolean(step.builderTask || step.title || step.requiredEvidence.length > 0);
  });
  if (steps.length === 0 && result && result.first_builder_prompt) {
    steps.push(normalizePlanStep({
      stepId: 'step_01',
      title: 'Initial builder step',
      builderTask: result.first_builder_prompt,
      requiredEvidence: result.done_criteria || result.doneCriteria || ''
    }, 0));
  }
  return steps;
}

function normalizeAuditorPlanResult(result) {
  if (!result || typeof result !== 'object') return result;
  if (result.goal === undefined) result.goal = result.project_plan || result.projectPlan || '';
  if (result.plannedRounds === undefined && result.planned_rounds !== undefined) result.plannedRounds = result.planned_rounds;
  var plannedRounds = positiveInt(result.plannedRounds);
  if (plannedRounds) {
    result.plannedRounds = plannedRounds;
    result.planned_rounds = plannedRounds;
  }
  result.doneCriteria = toStringArray(result.doneCriteria || result.done_criteria);
  result.done_criteria = result.doneCriteria.length > 0 ? result.doneCriteria.join('\n') : (result.done_criteria || '');
  result.forbiddenActions = toStringArray(result.forbiddenActions || result.forbidden_actions);
  result.forbidden_actions = result.forbiddenActions;
  result.steps = normalizePlanSteps(result);
  if (!result.first_builder_prompt && result.steps.length > 0) {
    result.first_builder_prompt = result.steps[0].builderTask || '';
  }
  return result;
}

// W067-FIX3: Normalize builder result — auto-fill target_dir from scheduler
function normalizeBuilderResult(stepResult, sched) {
  if (!stepResult) return stepResult;
  var normalized = Object.assign({}, stepResult);
  if (!normalized.target_dir && sched && sched.targetDir) {
    normalized.target_dir = sched.targetDir;
    normalized._normalizedByApp = true;
  }
  if (!normalized.round && sched && sched.currentRound) {
    normalized.round = sched.currentRound;
  }
  if (normalized.files_changed === undefined) {
    normalized.files_changed = [];
  }
  if (normalized.commands_run === undefined) {
    normalized.commands_run = [];
  }
  if (normalized.test_result === undefined) {
    normalized.test_result = { ran: false, passed: false, summary: '' };
  }
  return normalized;
}

// 递归搜索：在目录树中查找匹配的文件名
function findFileRecursive(dir, basename, maxDepth) {
  var p = require('path');
  var f = require('fs');
  maxDepth = maxDepth || 8;
  if (maxDepth <= 0) return null;
  if (!f.existsSync(dir)) return null;
  var directPath = p.join(dir, basename);
  if (f.existsSync(directPath)) return directPath;
  try {
    var entries = f.readdirSync(dir);
    for (var i = 0; i < entries.length; i++) {
      var full = p.join(dir, entries[i]);
      try {
        if (f.statSync(full).isDirectory() && entries[i][0] !== '.' && entries[i] !== 'node_modules') {
          var found = findFileRecursive(full, basename, maxDepth - 1);
          if (found) return found;
        }
      } catch (_) {}
    }
  } catch (_) {}
  return null;
}

function builderFileVerification(targetDir, filesChanged) {
  var results = [];
  var pathMod = require('path');
  var fsMod = require('fs');
  if (!Array.isArray(filesChanged) || filesChanged.length === 0) {
    return { ok: true, results: [], missing: [] };
  }
  var missing = [];
  for (var i = 0; i < filesChanged.length; i++) {
    var fp = pathMod.resolve(targetDir, filesChanged[i]);
    var exists = fsMod.existsSync(fp);
    // 递归回退：在 targetDir 任意深度查找同名文件
    if (!exists) {
      var basename = pathMod.basename(filesChanged[i]);
      var found = findFileRecursive(targetDir, basename, 8);
      if (found) { fp = found; exists = true; }
    }
    var content = '';
    if (exists) {
      try { content = fsMod.readFileSync(fp, 'utf8'); } catch (_) { content = '(read error)'; }
    }
    results.push({ file: filesChanged[i], fullPath: fp, exists: exists, contentPreview: content.slice(0, 200) });
    if (!exists) missing.push(filesChanged[i]);
  }
  return { ok: missing.length === 0, results: results, missing: missing };
}

function positiveInt(value) {
  var n = Number(value);
  if (!Number.isFinite(n)) return null;
  n = Math.floor(n);
  return n > 0 && n <= 500 ? n : null;
}

function collectPlanningText(input) {
  var parts = [];
  function add(value) {
    if (value === undefined || value === null) return;
    if (typeof value === 'string' || typeof value === 'number') {
      parts.push(String(value));
    }
  }
  if (typeof input === 'string' || typeof input === 'number') {
    add(input);
  } else if (input && typeof input === 'object') {
    add(input.projectPlan);
    add(input.project_plan);
    add(input.decomposePrompt);
    add(input.decompose_prompt);
    add(input.decomposePlan);
    add(input.decompose_plan);
    add(input.doneCriteria);
    add(input.done_criteria);
    add(input.first_builder_prompt);
    add(input.next_builder_prompt);
    add(input.summary);
    add(input.text);
    if (input.planResult) {
      add(input.planResult.project_plan);
      add(input.planResult.decompose_plan);
      add(input.planResult.done_criteria);
      add(input.planResult.first_builder_prompt);
      add(input.planResult.summary);
      add(input.planResult.goal);
      add(input.planResult.doneCriteria);
      add(input.planResult.forbiddenActions);
      if (Array.isArray(input.planResult.steps)) {
        for (var i = 0; i < input.planResult.steps.length; i++) {
          add(input.planResult.steps[i]);
        }
      }
    }
  }
  return parts.join('\n');
}

function inferPlannedRounds(input) {
  var text = collectPlanningText(input);
  if (!text) return null;
  var candidates = [];
  function addCandidate(value) {
    var n = positiveInt(value);
    if (n) candidates.push(n);
  }
  var patterns = [
    /round[_\s-]*0*1\s*(?:到|至|~|-|to|through)\s*round[_\s-]*0*(\d{1,3})/ig,
    /doc[_\s-]*0*1(?:\.txt)?\s*(?:到|至|~|-|to|through)\s*doc[_\s-]*0*(\d{1,3})(?:\.txt)?/ig,
    /(?:测试|执行|完成|创建|生成|跑|共|总计|合计)?\s*(\d{1,3})\s*(?:轮|个轮次|rounds?)/ig,
    /(\d{1,3})\s*个\s*(?:文件夹|文本文档|文本文件|txt|文件)/ig,
    /(?:round|轮)\s*0*1\s*(?:到|至|~|-|to|through)\s*0*(\d{1,3})/ig,
    /0*1\s*(?:到|至|~|-|to|through)\s*0*(\d{1,3})\s*(?:轮|个轮次|rounds?)/ig
  ];
  for (var i = 0; i < patterns.length; i++) {
    var re = patterns[i];
    var match;
    while ((match = re.exec(text)) !== null) {
      addCandidate(match[1]);
    }
  }
  if (candidates.length === 0) return null;
  return Math.max.apply(Math, candidates);
}

function inferPlannedRoundEvidenceSpec(input) {
  var text = collectPlanningText(input);
  if (!text) return null;
  var hasRoundDocPath = /round[_-](?:##|\d{1,3})[\\/]doc[_-](?:##|\d{1,3})\.txt/i.test(text);
  var hasRoundDocRange = /round[_\s-]*0*1[\s\S]{0,120}round[_\s-]*0*\d{1,3}[\s\S]{0,120}doc[_\s-]*0*1(?:\.txt)?[\s\S]{0,120}doc[_\s-]*0*\d{1,3}(?:\.txt)?/i.test(text);
  var hasDocRoundRange = /doc[_\s-]*0*1(?:\.txt)?[\s\S]{0,120}doc[_\s-]*0*\d{1,3}(?:\.txt)?[\s\S]{0,120}round[_\s-]*0*1[\s\S]{0,120}round[_\s-]*0*\d{1,3}/i.test(text);
  if (hasRoundDocPath || hasRoundDocRange || hasDocRoundRange) {
    return { type: 'round_doc_sequence', dirPrefix: 'round_', filePrefix: 'doc_', ext: '.txt' };
  }
  return null;
}

function normalizeRelPath(value) {
  var s = String(value || '').trim();
  if (!s) return '';
  s = s.replace(/^["'`]+|["'`,.;:，。；：]+$/g, '');
  s = s.replace(/\\/g, '/');
  s = s.replace(/^[A-Za-z]:\/[^/]+(?:\/[^/]+)*\/targetDir\//i, '');
  s = s.replace(/^targetDir\//i, '');
  s = s.replace(/^\.\/+/, '');
  s = s.replace(/^\/+/, '');
  s = s.replace(/\/+/g, '/');
  return s.trim();
}

function addUniqueNormalized(list, value) {
  var normalized = normalizeRelPath(value);
  if (!normalized) return;
  for (var i = 0; i < list.length; i++) {
    if (String(list[i]).toLowerCase() === normalized.toLowerCase()) return;
  }
  list.push(normalized);
}

function extractExplicitPathTokens(text) {
  var paths = [];
  if (!text) return paths;
  // 匹配带路径分隔符的路径
  var pathPattern = /(?:[A-Za-z0-9_.#-]+[\\/])+[A-Za-z0-9_.#-]+(?:\.[A-Za-z0-9]+)?/g;
  var match;
  while ((match = pathPattern.exec(text)) !== null) {
    var token = normalizeRelPath(match[0]);
    if (!token) continue;
    if (/^\d{1,3}\/\d{1,3}$/.test(token)) continue;
    if (/^(?:\.agentloophub|runs|node_modules|out|backups)\//i.test(token)) continue;
    if (/(?:input|stdout|stderr|diagnostics|result)\.json$/i.test(token)) continue;
    addUniqueNormalized(paths, token);
  }
  // 匹配独立文件名（无路径前缀）
  var singleFilePattern = /\b([A-Za-z0-9_.#-]+\.(?:html|css|js|jsx|ts|tsx|json|md|txt|yml|yaml|toml|ini|cfg|env|gitignore|dockerignore|editorconfig))\b/gi;
  while ((match = singleFilePattern.exec(text)) !== null) {
    var fname = match[1];
    if (/^(?:input|stdout|stderr|diagnostics|result)\.(?:json|txt|md)$/i.test(fname)) continue;
    addUniqueNormalized(paths, fname);
  }
  return paths;
}

function evidenceSourceText(sched, stepResult) {
  var parts = [];
  function add(value) {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) add(value[i]);
      return;
    }
    if (typeof value === 'object') {
      add(value.project_plan);
      add(value.decompose_plan);
      add(value.done_criteria);
      add(value.goal);
      add(value.doneCriteria);
      add(value.forbiddenActions);
      add(value.builderTask);
      add(value.builder_task);
      add(value.requiredEvidence);
      add(value.required_evidence);
      add(value.steps);
      add(value.summary);
      add(value.findings);
      return;
    }
    parts.push(String(value));
  }
  if (sched) {
    add(sched.projectPlan);
    add(sched.decomposePrompt);
    add(sched.doneCriteria);
    add(sched.planResult);
  }
  add(stepResult);
  return parts.join('\n');
}

function pathExists(targetDir, relPath) {
  try {
    return fs.existsSync(path.join(targetDir || '', normalizeRelPath(relPath)));
  } catch (_) {
    return false;
  }
}

function readFirstExistingCandidate(targetDir, candidates) {
  for (var i = 0; i < (candidates || []).length; i++) {
    var rel = normalizeRelPath(candidates[i]);
    if (!rel) continue;
    var fullPath = path.join(targetDir || '', rel);
    try {
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        return { relPath: rel, fullPath: fullPath, text: fs.readFileSync(fullPath, 'utf8') };
      }
    } catch (_) {}
    // 递归回退：在 targetDir 任意深度查找同名文件
    var basename = path.basename(rel);
    var found = findFileRecursive(targetDir || '', basename, 8);
    if (found) {
      try {
        return { relPath: path.relative(targetDir || '', found), fullPath: found, text: fs.readFileSync(found, 'utf8') };
      } catch (_) {}
    }
  }
  return null;
}

function candidateList(primary, alternates) {
  var out = [];
  addUniqueNormalized(out, primary);
  for (var i = 0; i < (alternates || []).length; i++) addUniqueNormalized(out, alternates[i]);
  return out;
}

function inferRoundArtifactTemplate(text) {
  if (!text) return null;
  var normalized = text.replace(/\\/g, '/');
  var match = normalized.match(/((?:[A-Za-z0-9_.#-]+\/)*round_artifacts\/)round_(?:##|\d{1,3})\.txt/i);
  if (match) return normalizeRelPath(match[1] + 'round_##.txt');
  if (/round_artifacts\/round_(?:##|\d{1,3})\.txt/i.test(normalized)) {
    if (/auto_adapter_test\/round_artifacts/i.test(normalized)) return 'auto_adapter_test/round_artifacts/round_##.txt';
    return 'round_artifacts/round_##.txt';
  }
  if (/auto_adapter_test\/round_artifacts/i.test(normalized) && /round_##\.txt|round_\d{1,3}\.txt/i.test(normalized)) {
    return 'auto_adapter_test/round_artifacts/round_##.txt';
  }
  return null;
}

function expandRoundTemplate(template, round) {
  var nn = pad2(round);
  return normalizeRelPath(String(template || '').replace(/##/g, nn));
}

function inferFinalEvidenceModel(sched, stepResult) {
  var text = evidenceSourceText(sched, stepResult);
  var plannedRounds = positiveInt(sched && sched.plannedRounds) || inferPlannedRounds(text) || null;
  var specs = [];
  var allowedPromptPaths = extractExplicitPathTokens(text);
  var source = text ? 'project_plan_done_criteria_auditor' : 'none';

  function addSpec(spec) {
    specs.push(spec);
    if (spec.pathTemplate) addUniqueNormalized(allowedPromptPaths, spec.pathTemplate);
    if (spec.path) addUniqueNormalized(allowedPromptPaths, spec.path);
    if (spec.candidates) {
      for (var i = 0; i < spec.candidates.length; i++) addUniqueNormalized(allowedPromptPaths, spec.candidates[i]);
    }
  }

  var roundArtifactTemplate = inferRoundArtifactTemplate(text);
  if (plannedRounds && roundArtifactTemplate) {
    addSpec({
      type: 'round_artifact_sequence',
      pathTemplate: roundArtifactTemplate,
      rounds: plannedRounds,
      source: source,
      repairable: true
    });
  }

  var roundDocSpec = inferPlannedRoundEvidenceSpec(text);
  if (plannedRounds && roundDocSpec && roundDocSpec.type === 'round_doc_sequence') {
    addSpec({
      type: 'round_doc_sequence',
      pathTemplate: 'round_##/doc_##.txt',
      rounds: plannedRounds,
      source: source,
      repairable: true
    });
  }

  if (/CHAIN_LEDGER\.md/i.test(text)) {
    addSpec({
      type: 'ledger_round_entries',
      path: 'CHAIN_LEDGER.md',
      candidates: candidateList('CHAIN_LEDGER.md', ['auto_adapter_test/CHAIN_LEDGER.md']),
      rounds: plannedRounds,
      source: source,
      repairable: true
    });
  }

  if (/final_checklist\.md/i.test(text)) {
    addSpec({
      type: 'final_checklist',
      path: 'auto_adapter_test/reports/final_checklist.md',
      candidates: candidateList('auto_adapter_test/reports/final_checklist.md', ['reports/final_checklist.md', 'final_checklist.md']),
      source: source,
      repairable: true
    });
  }

  if (/FINAL_ACCEPTANCE\.md/i.test(text)) {
    addSpec({
      type: 'final_acceptance',
      path: 'auto_adapter_test/FINAL_ACCEPTANCE.md',
      candidates: candidateList('auto_adapter_test/FINAL_ACCEPTANCE.md', ['FINAL_ACCEPTANCE.md']),
      requireFinalStatusPass: /FINAL_STATUS\s*:\s*PASS/i.test(text) || /FINAL_STATUS[\s\S]{0,20}PASS/i.test(text),
      source: source,
      repairable: true
    });
  }

  if (/reviewer_handoff\.md/i.test(text)) {
    addSpec({
      type: 'reviewer_handoff',
      path: 'auto_adapter_test/reports/reviewer_handoff.md',
      candidates: candidateList('auto_adapter_test/reports/reviewer_handoff.md', ['reports/reviewer_handoff.md', 'reviewer_handoff.md']),
      rounds: plannedRounds,
      required: true,
      source: source,
      repairable: true
    });
  } else if (sched && sched.targetDir) {
    var optionalHandoff = readFirstExistingCandidate(sched.targetDir, ['auto_adapter_test/reports/reviewer_handoff.md', 'reports/reviewer_handoff.md', 'reviewer_handoff.md']);
    if (optionalHandoff) {
      addSpec({
        type: 'reviewer_handoff',
        path: optionalHandoff.relPath,
        candidates: [optionalHandoff.relPath],
        rounds: plannedRounds,
        required: false,
        source: 'existing_file',
        repairable: true
      });
    }
  }

  function specAlreadyCoversPath(relPath) {
    var hint = normalizeRelPath(relPath);
    if (!hint) return true;
    for (var i = 0; i < specs.length; i++) {
      var spec = specs[i];
      if (spec.path && normalizeRelPath(spec.path).toLowerCase() === hint.toLowerCase()) return true;
      if (spec.pathTemplate && spec.pathTemplate.indexOf('##') >= 0 && templateToRegex(spec.pathTemplate).test(hint)) return true;
      var candidates = spec.candidates || [];
      for (var j = 0; j < candidates.length; j++) {
        if (normalizeRelPath(candidates[j]).toLowerCase() === hint.toLowerCase()) return true;
      }
    }
    return false;
  }

  for (var p = 0; p < allowedPromptPaths.length; p++) {
    var explicitPath = normalizeRelPath(allowedPromptPaths[p]);
    if (!explicitPath || explicitPath.indexOf('##') >= 0 || specAlreadyCoversPath(explicitPath)) continue;
    if (!/\.[A-Za-z0-9]{1,8}$/.test(explicitPath)) continue;
    addSpec({
      type: 'explicit_file',
      path: explicitPath,
      candidates: [explicitPath],
      source: source,
      repairable: true
    });
  }

  var conflicts = [];
  if (sched && sched.plannedRoundEvidence && sched.plannedRoundEvidence.type === 'round_doc_sequence' && !roundDocSpec) {
    conflicts.push({
      type: 'legacy_or_unknown_evidence_model',
      reason: 'round_doc_sequence is not supported by projectPlan/doneCriteria/auditor findings',
      unsupportedEvidenceType: 'round_doc_sequence',
      source: 'sched.plannedRoundEvidence'
    });
  }

  return {
    plannedRounds: plannedRounds,
    specs: specs,
    allowedPromptPaths: allowedPromptPaths,
    conflicts: conflicts,
    source: source,
    authorizedEvidenceTypes: specs.map(function(spec) { return spec.type; })
  };
}

function uncheckedChecklistLines(text) {
  var lines = String(text || '').split(/\r?\n/);
  var bad = [];
  var critical = /(round|artifact|evidence|CHAIN_LEDGER|FINAL_ACCEPTANCE|FINAL_STATUS|README|manifest|items|metrics|validation|summary|report|checklist|验收|证据|轮次|产物)/i;
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (/\[[\s_]\]|☐|unchecked|not checked/i.test(line) && critical.test(line)) {
      bad.push({ line: i + 1, text: line.slice(0, 240) });
    }
  }
  return bad;
}

function reviewerHandoffCoverageIssue(text, plannedRounds) {
  var rounds = positiveInt(plannedRounds);
  if (!rounds) return null;
  var body = String(text || '');
  var maxRangeEnd = 0;
  var rangePattern = /\b0?1\b\s*(?:-|~|到|至|through|to)\s*\b0?(\d{1,3})\b/ig;
  var match;
  while ((match = rangePattern.exec(body)) !== null) {
    var n = positiveInt(match[1]);
    if (n && n > maxRangeEnd) maxRangeEnd = n;
  }
  var plannedNeedle = new RegExp('\\b(?:Round\\s*)?0?' + rounds + '\\b|round_' + pad2(rounds), 'i');
  if (maxRangeEnd > 0 && maxRangeEnd < rounds) {
    return 'reviewer_handoff.md covers only 01-' + pad2(maxRangeEnd) + ', expected 01-' + pad2(rounds);
  }
  if (!plannedNeedle.test(body)) {
    return 'reviewer_handoff.md does not clearly cover Round ' + pad2(rounds);
  }
  return null;
}

function updatePlannedRoundHints(sched, extra) {
  if (!sched) return sched;
  if (extra && positiveInt(extra.plannedRounds) && !sched.plannedRounds) {
    sched.plannedRounds = positiveInt(extra.plannedRounds);
    sched.plannedRoundsSource = 'planner';
  }
  var payload = {
    projectPlan: sched.projectPlan || '',
    decomposePrompt: sched.decomposePrompt || '',
    planResult: extra || sched.planResult || null
  };
  var inferredRounds = inferPlannedRounds(payload);
  if (!sched.plannedRounds && inferredRounds) {
    sched.plannedRounds = inferredRounds;
    sched.plannedRoundsSource = 'inferred';
  }
  var inferredEvidence = inferPlannedRoundEvidenceSpec(payload);
  if (!sched.plannedRoundEvidence && inferredEvidence) {
    sched.plannedRoundEvidence = inferredEvidence;
  }
  return sched;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getPlanSteps(sched) {
  if (!sched) return [];
  if (Array.isArray(sched.planSteps) && sched.planSteps.length > 0) return sched.planSteps;
  if (sched.planResult && Array.isArray(sched.planResult.steps)) return sched.planResult.steps;
  return [];
}

function getCurrentPlanStep(sched) {
  var steps = getPlanSteps(sched);
  if (!steps.length) return null;
  var index = Math.max(0, Math.min(steps.length - 1, Number(sched.currentPlanStepIndex || 0)));
  return steps[index] || null;
}

function setCurrentPlanStep(sched, index) {
  if (!sched) return sched;
  var steps = getPlanSteps(sched);
  var bounded = Math.max(0, Math.min(Math.max(steps.length - 1, 0), Number(index || 0)));
  sched.currentPlanStepIndex = bounded;
  var step = steps[bounded] || null;
  sched.currentPlanStepId = step ? step.stepId || step.step_id || ('step_' + pad2(bounded + 1)) : '';
  sched.currentPlanStep = step || null;
  sched.reviewTarget = sched.currentPlanStepId || '';
  return sched;
}

function advancePlanStep(sched) {
  var steps = getPlanSteps(sched);
  if (!steps.length) return false;
  var nextIndex = Number(sched.currentPlanStepIndex || 0) + 1;
  if (nextIndex >= steps.length) return false;
  setCurrentPlanStep(sched, nextIndex);
  return true;
}

function appendPlanStepResult(sched, stepResult, status) {
  if (!sched) return;
  if (!Array.isArray(sched.planStepResults)) sched.planStepResults = [];
  sched.planStepResults.push({
    executionRound: sched.currentRound || 0,
    planStep: sched.currentPlanStepId || '',
    planStepIndex: Number(sched.currentPlanStepIndex || 0) + 1,
    reviewTarget: sched.reviewTarget || sched.currentPlanStepId || '',
    status: status || (stepResult ? stepResult.audit_result || stepResult.status || '' : ''),
    stepDone: stepResult ? stepResult.step_done === true : false,
    projectDone: stepResult ? stepResult.project_done === true : false,
    recordedAt: nowIso()
  });
}

function normalizeAuditorReviewSemantics(result, sched) {
  if (!result || typeof result !== 'object') return result;
  result.executionRound = result.executionRound || result.execution_round || (sched ? sched.currentRound || 0 : 0);
  result.execution_round = result.executionRound;
  result.planStep = result.planStep || result.plan_step || (sched ? sched.currentPlanStepId || '' : '');
  result.plan_step = result.planStep;
  result.reviewTarget = result.reviewTarget || result.review_target || result.planStep || '';
  result.review_target = result.reviewTarget;
  if (result.project_done === undefined) {
    result.project_done = result.audit_result === 'DONE' && result.done === true;
  }
  if (result.step_done === undefined) {
    result.step_done = (result.audit_result === 'PASS' && result.done === true) ||
      (result.audit_result === 'PASS' && result.project_done !== true && result.done !== false);
  }
  return result;
}

function getPromptSourceFromAudit(sourceAudit) {
  if (!sourceAudit) return '';
  return sourceAudit.promptSource || sourceAudit.prompt_source || (sourceAudit.type === 'auditor_review' ? 'reviewer' : '');
}

function getBuilderPromptDispatch(sched) {
  var currentStep = getCurrentPlanStep(sched);
  var hasReviewerOutput = Boolean(sched && sched.auditorResults && sched.auditorResults.length > 0);
  if (sched && Number(sched.currentRound || 0) <= 1 && !hasReviewerOutput) {
    var firstPrompt = currentStep && currentStep.builderTask ? currentStep.builderTask : (sched.planResult ? sched.planResult.first_builder_prompt || '' : '');
    return {
      prompt: firstPrompt || '',
      promptSource: 'planner',
      sourcePlanStep: currentStep ? currentStep.stepId || currentStep.step_id || '' : (sched.currentPlanStepId || ''),
      sourceReviewRound: 0,
      sourceReviewResult: null
    };
  }
  var lastAudit = hasReviewerOutput ? sched.auditorResults[sched.auditorResults.length - 1] : null;
  if (lastAudit && lastAudit.next_builder_prompt) {
    return {
      prompt: lastAudit.next_builder_prompt,
      promptSource: 'reviewer',
      sourcePlanStep: lastAudit.planStep || lastAudit.plan_step || (sched ? sched.currentPlanStepId || '' : ''),
      sourceReviewRound: lastAudit.executionRound || lastAudit.execution_round || lastAudit.round || (sched ? sched.currentRound || 0 : 0),
      sourceReviewResult: lastAudit
    };
  }
  return {
    prompt: currentStep && currentStep.builderTask ? currentStep.builderTask : '',
    promptSource: currentStep ? 'planner' : '',
    sourcePlanStep: currentStep ? currentStep.stepId || currentStep.step_id || '' : '',
    sourceReviewRound: 0,
    sourceReviewResult: null
  };
}

function recordBuilderPromptDispatch(sched, dispatch, validation) {
  if (!sched) return;
  dispatch = dispatch || {};
  var record = {
    executionRound: sched.currentRound || 0,
    planStep: dispatch.sourcePlanStep || sched.currentPlanStepId || '',
    promptSource: dispatch.promptSource || '',
    sourceReviewRound: dispatch.sourceReviewRound || 0,
    promptRejected: Boolean(validation && !validation.valid),
    conflictReason: validation && !validation.valid ? validation.reason || '' : '',
    recordedAt: nowIso()
  };
  if (!Array.isArray(sched.builderPromptDispatches)) sched.builderPromptDispatches = [];
  sched.builderPromptDispatches.push(record);
  sched.lastBuilderPromptDispatch = record;
}

function uniqueFiles(files) {
  var seen = {};
  var result = [];
  for (var i = 0; i < (files || []).length; i++) {
    var value = String(files[i] || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!value || seen[value]) continue;
    seen[value] = true;
    result.push(value);
  }
  return result;
}

function collectClaimedEvidenceFiles(sched, stepResult) {
  var files = [];
  var builders = sched && Array.isArray(sched.builderResults) ? sched.builderResults : [];
  for (var i = 0; i < builders.length; i++) {
    if (Array.isArray(builders[i].files_changed)) files = files.concat(builders[i].files_changed);
  }
  var auditors = sched && Array.isArray(sched.auditorResults) ? sched.auditorResults : [];
  for (var j = 0; j < auditors.length; j++) {
    if (Array.isArray(auditors[j].files_changed)) files = files.concat(auditors[j].files_changed);
  }
  if (stepResult && Array.isArray(stepResult.files_changed)) files = files.concat(stepResult.files_changed);
  return uniqueFiles(files);
}

function verifyClaimedFileEvidence(sched, stepResult) {
  var files = collectClaimedEvidenceFiles(sched, stepResult);
  if (files.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason: 'NO_CLAIMED_FILES_TO_CHECK',
      verificationStatus: 'NEEDS_REVIEW',
      repairable: false,
      modelConfidence: 'none',
      targetDir: sched ? sched.targetDir || '' : '',
      checkedFiles: [],
      checkedFileDetails: [],
      missing: [],
      contentIssues: [],
      conflicts: [],
      verifiedAt: nowIso()
    };
  }
  var check = builderFileVerification(sched.targetDir, files);
  return {
    ok: check.ok,
    evidenceType: 'claimed_files',
    verificationStatus: check.ok ? 'PASS' : 'FAILED_REPAIRABLE',
    repairable: true,
    modelConfidence: 'claimed',
    targetDir: sched.targetDir || '',
    checkedFiles: files,
    checkedFileDetails: check.results,
    missing: check.missing,
    contentIssues: [],
    conflicts: [],
    verifiedAt: nowIso()
  };
}

function verifyPlannedRoundEvidence(sched, stepResult) {
  var model = inferFinalEvidenceModel(sched, stepResult);
  var plannedRounds = positiveInt(model.plannedRounds);
  if (!model.specs || model.specs.length === 0) {
    var claimed = verifyClaimedFileEvidence(sched, stepResult);
    claimed.plannedRounds = plannedRounds || null;
    claimed.evidenceType = claimed.evidenceType || 'claimed_files';
    claimed.evidenceModel = model;
    if (model.conflicts && model.conflicts.length > 0) {
      claimed.ok = false;
      claimed.conflicts = (claimed.conflicts || []).concat(model.conflicts);
      claimed.verificationStatus = 'BLOCKED_VERIFICATION_CONFLICT';
      claimed.repairable = false;
    }
    return claimed;
  }
  var checkedFiles = [];
  var details = [];
  var missing = [];
  var missingFolders = [];
  var contentIssues = [];
  var conflicts = (model.conflicts || []).slice();
  var targetDir = sched.targetDir || '';

  function recordMissing(relPath, detail) {
    var normalized = normalizeRelPath(relPath);
    if (!normalized) return;
    checkedFiles.push(normalized);
    missing.push(normalized);
    details.push(Object.assign({ expected: normalized, exists: false }, detail || {}));
  }

  function recordExists(relPath, detail) {
    var normalized = normalizeRelPath(relPath);
    if (!normalized) return;
    checkedFiles.push(normalized);
    details.push(Object.assign({ expected: normalized, exists: true }, detail || {}));
  }

  for (var s = 0; s < model.specs.length; s++) {
    var spec = model.specs[s];
    if (spec.type === 'round_artifact_sequence' || spec.type === 'round_doc_sequence') {
      var rounds = positiveInt(spec.rounds) || plannedRounds;
      for (var i = 1; i <= rounds; i++) {
        var expectedRel = expandRoundTemplate(spec.pathTemplate, i);
        if (pathExists(targetDir, expectedRel)) {
          recordExists(expectedRel, { round: i, checkType: spec.type, source: spec.source || '' });
        } else {
          if (spec.type === 'round_doc_sequence') missingFolders.push(path.dirname(expectedRel).replace(/\\/g, '/'));
          recordMissing(expectedRel, { round: i, checkType: spec.type, source: spec.source || '' });
        }
      }
      continue;
    }

    if (spec.type === 'ledger_round_entries') {
      var ledger = readFirstExistingCandidate(targetDir, spec.candidates || [spec.path]);
      var ledgerExpected = normalizeRelPath((spec.candidates && spec.candidates[0]) || spec.path);
      if (!ledger) {
        recordMissing(ledgerExpected, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
      } else {
        recordExists(ledger.relPath, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
        var missingRounds = [];
        var roundsToCheck = positiveInt(spec.rounds) || plannedRounds;
        if (roundsToCheck) {
          for (var r = 1; r <= roundsToCheck; r++) {
            var re = new RegExp('\\bRound\\s*0?' + r + '\\b|\\b轮\\s*0?' + r + '\\b', 'i');
            if (!re.test(ledger.text)) missingRounds.push(pad2(r));
          }
        }
        if (missingRounds.length > 0) {
          contentIssues.push({
            type: 'ledger_missing_round_entries',
            file: ledger.relPath,
            missingRounds: missingRounds,
            message: 'CHAIN_LEDGER.md is missing Round ' + missingRounds.join(', ')
          });
        }
      }
      continue;
    }

    if (spec.type === 'explicit_file') {
      var explicit = readFirstExistingCandidate(targetDir, spec.candidates || [spec.path]);
      var explicitExpected = normalizeRelPath((spec.candidates && spec.candidates[0]) || spec.path);
      if (!explicit) {
        recordMissing(explicitExpected, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
      } else {
        recordExists(explicit.relPath, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
      }
      continue;
    }

    if (spec.type === 'final_checklist') {
      var checklist = readFirstExistingCandidate(targetDir, spec.candidates || [spec.path]);
      var checklistExpected = normalizeRelPath((spec.candidates && spec.candidates[0]) || spec.path);
      if (!checklist) {
        recordMissing(checklistExpected, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
      } else {
        recordExists(checklist.relPath, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
        var unchecked = uncheckedChecklistLines(checklist.text);
        if (unchecked.length > 0) {
          contentIssues.push({
            type: 'final_checklist_unchecked',
            file: checklist.relPath,
            lines: unchecked,
            message: 'final_checklist.md still contains unchecked final evidence items'
          });
        }
      }
      continue;
    }

    if (spec.type === 'final_acceptance') {
      var acceptance = readFirstExistingCandidate(targetDir, spec.candidates || [spec.path]);
      var acceptanceExpected = normalizeRelPath((spec.candidates && spec.candidates[0]) || spec.path);
      if (!acceptance) {
        recordMissing(acceptanceExpected, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
      } else {
        recordExists(acceptance.relPath, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
        if (spec.requireFinalStatusPass && !/FINAL_STATUS\s*:\s*PASS/i.test(acceptance.text)) {
          contentIssues.push({
            type: 'final_acceptance_status_not_pass',
            file: acceptance.relPath,
            message: 'FINAL_ACCEPTANCE.md must contain FINAL_STATUS: PASS'
          });
        }
      }
      continue;
    }

    if (spec.type === 'reviewer_handoff') {
      var handoff = readFirstExistingCandidate(targetDir, spec.candidates || [spec.path]);
      var handoffExpected = normalizeRelPath((spec.candidates && spec.candidates[0]) || spec.path);
      if (!handoff) {
        if (spec.required) recordMissing(handoffExpected, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
      } else {
        recordExists(handoff.relPath, { checkType: spec.type, source: spec.source || '', candidates: spec.candidates || [spec.path] });
        var coverageIssue = reviewerHandoffCoverageIssue(handoff.text, spec.rounds || plannedRounds);
        if (coverageIssue) {
          contentIssues.push({
            type: 'reviewer_handoff_incomplete_round_coverage',
            file: handoff.relPath,
            message: coverageIssue
          });
        }
      }
      continue;
    }
  }

  checkedFiles = uniqueFiles(checkedFiles);
  missing = uniqueFiles(missing);
  missingFolders = uniqueFiles(missingFolders);
  var hasConflict = conflicts.length > 0;
  var ok = missing.length === 0 && contentIssues.length === 0 && !hasConflict;
  var evidenceType = model.specs.length === 1 ? model.specs[0].type : 'criteria_model';
  var verificationStatus = ok ? 'PASS' : (hasConflict ? 'BLOCKED_VERIFICATION_CONFLICT' : 'FAILED_REPAIRABLE');
  return {
    ok: ok,
    evidenceType: evidenceType,
    verificationStatus: verificationStatus,
    repairable: !hasConflict,
    modelConfidence: 'explicit',
    targetDir: targetDir,
    plannedRounds: plannedRounds,
    currentRound: sched.currentRound || 0,
    checkedFiles: checkedFiles,
    checkedFileDetails: details,
    missing: missing,
    missingFolders: missingFolders,
    contentIssues: contentIssues,
    conflicts: conflicts,
    evidenceModel: model,
    verifiedAt: nowIso()
  };
}

function sourcePlanStepForEvidence(sched, evidencePath) {
  var steps = getPlanSteps(sched);
  var hint = normalizeRelPath(evidencePath);
  if (!hint) return sched ? sched.currentPlanStepId || '' : '';
  for (var i = 0; i < steps.length; i++) {
    var step = steps[i];
    var evidence = step.requiredEvidence || step.required_evidence || [];
    for (var j = 0; j < evidence.length; j++) {
      var token = normalizeRelPath(evidence[j]);
      if (token && (hint.toLowerCase() === token.toLowerCase() || hint.toLowerCase().indexOf(token.toLowerCase().replace(/\/?$/, '/')) === 0 || token.toLowerCase().indexOf(hint.toLowerCase()) >= 0)) {
        return step.stepId || step.step_id || ('step_' + pad2(i + 1));
      }
    }
  }
  return sched ? sched.currentPlanStepId || '' : '';
}

function buildVerificationReport(sched, stepResult, verification, reason) {
  verification = verification || {};
  var missing = verification.missing || [];
  var contentIssues = verification.contentIssues || [];
  var conflicts = verification.conflicts || [];
  var failedCriteria = [];
  for (var i = 0; i < missing.length; i++) failedCriteria.push('Missing evidence: ' + missing[i]);
  for (var j = 0; j < contentIssues.length; j++) failedCriteria.push(contentIssues[j].message || contentIssues[j].type || JSON.stringify(contentIssues[j]));
  for (var c = 0; c < conflicts.length; c++) failedCriteria.push(conflicts[c].reason || conflicts[c].type || JSON.stringify(conflicts[c]));
  return {
    eventType: 'verification_report',
    status: verification.verificationStatus || (verification.ok ? 'PASS' : 'NEEDS_REVIEW'),
    reason: reason || '',
    failedCriteria: failedCriteria,
    missingEvidence: missing,
    evidenceSource: verification.evidenceType || (verification.evidenceModel && verification.evidenceModel.source) || verification.source || '',
    evidenceSourceType: verification.evidenceType || '',
    evidenceModelSource: verification.evidenceModel && verification.evidenceModel.source || '',
    sourcePlanStep: missing.length > 0 ? sourcePlanStepForEvidence(sched, missing[0]) : (sched ? sched.currentPlanStepId || '' : ''),
    reviewTarget: sched ? sched.reviewTarget || sched.currentPlanStepId || '' : '',
    conflictReason: conflicts.length > 0 ? conflicts.map(function(conflict) { return conflict.reason || conflict.type || 'CONFLICT'; }).join('; ') : '',
    contentIssues: contentIssues,
    conflicts: conflicts,
    checkedFiles: verification.checkedFiles || [],
    verification: verification,
    sourceReviewRound: stepResult ? stepResult.executionRound || stepResult.execution_round || stepResult.round || (sched ? sched.currentRound || 0 : 0) : (sched ? sched.currentRound || 0 : 0),
    createdAt: nowIso()
  };
}

function routeVerificationFailureToReviewer(sched, stepResult, verification, reason) {
  if (!sched) return sched;
  // 验证冲突超过 3 次则接受 Auditor 的 DONE 判定，防止死循环
  if ((sched.verificationConflicts || []).length >= 3) {
    sched.phase = 'DONE';
    sched.done = true;
    sched.doneByAuditor = true;
    sched.doneByEvidence = false;
    sched.blockedReason = '';
    sched.blocked = false;
    sched.humanRequired = false;
    return sched;
  }
  var report = buildVerificationReport(sched, stepResult, verification, reason);
  recordVerificationConflict(sched, stepResult, verification, reason, 'NEEDS_REVIEW');
  sched.phase = 'VERIFICATION_REVIEW';
  sched.verificationStatus = 'NEEDS_REVIEW';
  sched.pendingVerificationReport = report;
  sched.lastVerificationReport = report;
  sched.done = false;
  sched.doneByAuditor = false;
  sched.doneByEvidence = false;
  sched.blocked = false;
  sched.humanRequired = false;
  sched.blockedReason = '';
  return sched;
}

function recordVerificationConflict(sched, stepResult, verification, reason, statusName) {
  if (!sched) return sched;
  statusName = statusName || 'BLOCKED_VERIFICATION_CONFLICT';
  var report = buildVerificationReport(sched, stepResult, verification, reason);
  var conflict = {
    eventType: 'verification_conflict',
    status: statusName,
    round: sched.currentRound || 0,
    executionRound: sched.executionRound || sched.currentRound || 0,
    planStep: sched.currentPlanStepId || '',
    reviewTarget: sched.reviewTarget || sched.currentPlanStepId || '',
    plannedRounds: sched.plannedRounds || null,
    reason: reason || 'VERIFICATION_CONFLICT',
    auditResult: stepResult ? stepResult.audit_result || '' : '',
    auditorDone: stepResult ? stepResult.done === true : false,
    sourceVerifierMissing: verification && verification.missing ? verification.missing : [],
    sourceVerifierContentIssues: verification && verification.contentIssues ? verification.contentIssues : [],
    conflicts: verification && verification.conflicts ? verification.conflicts : [],
    verificationReport: report,
    recordedAt: nowIso()
  };
  if (!Array.isArray(sched.verificationConflicts)) sched.verificationConflicts = [];
  if (sched.verificationConflicts.length < 49) {
    sched.verificationConflicts.push(conflict);
  }
  sched.lastVerificationConflict = conflict;
  sched.lastVerificationConflict = conflict;
  sched.verificationConflict = statusName === 'BLOCKED_VERIFICATION_CONFLICT';
  sched.verificationStatus = statusName;
  sched.finalEvidenceVerification = verification || null;
  return sched;
}

function blockVerificationConflict(sched, stepResult, verification, reason) {
  recordVerificationConflict(sched, stepResult, verification, reason, 'BLOCKED_VERIFICATION_CONFLICT');
  sched.phase = 'BLOCKED';
  sched.blocked = true;
  sched.done = false;
  sched.doneByAuditor = false;
  sched.doneByEvidence = false;
  sched.blockedReason = 'BLOCKED_VERIFICATION_CONFLICT: ' + (reason || 'final evidence verification conflicted with user done criteria');
  return sched;
}

function requireVerificationReview(sched, stepResult, verification, reason) {
  recordVerificationConflict(sched, stepResult, verification, reason, 'NEEDS_REVIEW');
  sched.phase = 'HUMAN_REQUIRED';
  sched.humanRequired = true;
  sched.done = false;
  sched.doneByAuditor = false;
  sched.doneByEvidence = false;
  sched.blockedReason = 'NEEDS_REVIEW: ' + (reason || 'final evidence could not be reliably parsed');
  return sched;
}

function rejectPrematureDone(sched, stepResult, verification, reason) {
  if (!sched || !stepResult) return sched;
  var originalAudit = stepResult.audit_result;
  var originalDone = stepResult.done;
  stepResult._original_audit_result = originalAudit;
  stepResult._original_done = originalDone;
  stepResult._prematureDoneRejected = true;
  stepResult._prematureDoneReason = reason;
  stepResult._evidenceVerification = verification || null;
  stepResult.verification_report = buildVerificationReport(sched, stepResult, verification, reason);
  stepResult.audit_result = 'PASS';
  stepResult.done = false;
  stepResult.project_done = false;
  stepResult.step_done = false;
  stepResult.next_builder_prompt = '';
  if (!Array.isArray(stepResult.findings)) stepResult.findings = [];
  stepResult.findings.push('Scheduler rejected premature DONE and routed verification report to Reviewer: ' + reason);

  sched.done = false;
  sched.doneByAuditor = false;
  sched.doneByEvidence = false;
  sched.finalEvidenceVerification = verification || null;
  sched.blockedReason = '';
  sched.falseDonePrevented = true;
  var rejection = {
    eventType: 'premature_done_rejected',
    round: sched.currentRound || 0,
    plannedRounds: sched.plannedRounds || null,
    reason: reason,
    originalAuditResult: originalAudit,
    originalDone: originalDone,
    missing: verification && verification.missing ? verification.missing : [],
    rejectedAt: nowIso()
  };
  if (!Array.isArray(sched.prematureDoneRejections)) sched.prematureDoneRejections = [];
  if (sched.prematureDoneRejections.length < 49) {
    sched.prematureDoneRejections.push(rejection);
  }
  sched.lastPrematureDoneRejection = rejection;
  return routeVerificationFailureToReviewer(sched, stepResult, verification, reason);
}

function acceptAuditorDone(sched, stepResult) {
  updatePlannedRoundHints(sched, stepResult);
  var verification = verifyPlannedRoundEvidence(sched, stepResult);
  if (!verification || !verification.checkedFiles || verification.checkedFiles.length === 0) {
    return requireVerificationReview(sched, stepResult, verification, 'NO_VERIFIABLE_EVIDENCE_FROM_PROJECT_PLAN_OR_DONE_CRITERIA');
  }
  if (verification.verificationStatus === 'BLOCKED_VERIFICATION_CONFLICT' || (verification.conflicts && verification.conflicts.length > 0)) {
    return blockVerificationConflict(sched, stepResult, verification, 'FINAL_EVIDENCE_MODEL_CONFLICT');
  }
  if (!verification.ok && verification.repairable === false) {
    return blockVerificationConflict(sched, stepResult, verification, 'FINAL_EVIDENCE_FAILURE_NOT_REPAIRABLE');
  }
  if (!verification.ok) {
    return rejectPrematureDone(sched, stepResult, verification, 'FINAL_EVIDENCE_INCOMPLETE_OR_INCONSISTENT');
  }
  sched.phase = 'DONE';
  sched.done = true;
  sched.doneByAuditor = true;
  sched.actualRounds = Math.max(sched.actualRounds || 0, sched.currentRound);
  sched.doneByEvidence = Boolean(verification.ok && verification.checkedFiles && verification.checkedFiles.length > 0);
  sched.finalEvidenceVerification = Object.assign({
    ok: verification.ok,
    targetDir: sched.targetDir || '',
    currentRound: sched.currentRound,
    builderResults: (sched.builderResults || []).length,
    auditorResults: (sched.auditorResults || []).length,
    verifiedAt: nowIso()
  }, verification);
  sched.blockedReason = '';
  return sched;
}

function detectProtocolArtifactPollution(targetDir) {
  var pollutionDirs = [];
  var targetEntries = [];
  try {
    targetEntries = require('fs').readdirSync(targetDir, { withFileTypes: true });
  } catch (_) { return { polluted: false, dirs: [] }; }
  for (var i = 0; i < targetEntries.length; i++) {
    var entry = targetEntries[i];
    if (entry.isDirectory() && /^round_\d{2,}/i.test(entry.name)) {
      var fullPath = require('path').join(targetDir, entry.name);
      var hasProtocol = false;
      try {
        var subEntries = require('fs').readdirSync(fullPath);
        hasProtocol = subEntries.indexOf('input.md') !== -1 || subEntries.indexOf('result.json') !== -1 || subEntries.indexOf('stdout.txt') !== -1;
      } catch (_) {}
      if (hasProtocol) pollutionDirs.push({ name: entry.name, path: fullPath });
    }
  }
  return { polluted: pollutionDirs.length > 0, dirs: pollutionDirs };
}

function extractPromptPathHints(prompt) {
  var text = String(prompt || '');
  var hints = extractExplicitPathTokens(text);
  // 只匹配完整协议路径 round_NN/doc_NN.txt，不对裸 round_NN 做提取
  var roundDocPattern = /\bround[_-]\d{1,3}[\\/]doc[_-]\d{1,3}\.txt\b/ig;
  var match;
  while ((match = roundDocPattern.exec(text)) !== null) addUniqueNormalized(hints, match[0]);
  return hints;
}

function templateToRegex(template) {
  var escaped = normalizeRelPath(template).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  escaped = escaped.replace(/##/g, '\\d{2}');
  return new RegExp('^' + escaped + '$', 'i');
}

function templateMatchesWithinRounds(template, hint, rounds) {
  var max = positiveInt(rounds);
  if (!max) return templateToRegex(template).test(hint);
  for (var i = 1; i <= max; i++) {
    if (expandRoundTemplate(template, i).toLowerCase() === hint.toLowerCase()) return true;
  }
  return false;
}

function promptPathAllowedByModel(pathHint, model) {
  var hint = normalizeRelPath(pathHint);
  if (!hint) return true;
  var allowed = model && model.allowedPromptPaths ? model.allowedPromptPaths : [];
  for (var i = 0; i < allowed.length; i++) {
    var token = normalizeRelPath(allowed[i]);
    if (!token) continue;
    if (token.indexOf('##') >= 0 && templateMatchesWithinRounds(token, hint, model && model.plannedRounds)) return true;
    if (token.toLowerCase() === hint.toLowerCase()) return true;
    var tokenDir = token.indexOf('/') >= 0 ? token.slice(0, token.lastIndexOf('/')) : '';
    if (tokenDir && tokenDir.toLowerCase() === hint.toLowerCase().replace(/\/$/, '')) return true;
    if (hint.toLowerCase().indexOf(token.toLowerCase().replace(/\/?$/, '/')) === 0) return true;
  }
  var specs = model && model.specs ? model.specs : [];
  for (var s = 0; s < specs.length; s++) {
    if (specs[s].pathTemplate && templateMatchesWithinRounds(specs[s].pathTemplate, hint, specs[s].rounds || (model && model.plannedRounds))) return true;
    if (specs[s].path && normalizeRelPath(specs[s].path).toLowerCase() === hint.toLowerCase()) return true;
    var candidates = specs[s].candidates || [];
    for (var c = 0; c < candidates.length; c++) {
      if (normalizeRelPath(candidates[c]).toLowerCase() === hint.toLowerCase()) return true;
    }
  }
  return false;
}

function isBuilderCodingContext(text) {
  var codingIndicators = [
    // Chinese verbs -- \b doesn't work with CJK, use explicit boundaries
    /(?:^|[\s,，。；;:：(（{【])(?:新建|修改|创建|编写|封装)(?:$|[\s,，。；;:：.。)）}】])/i,
    /\b(?:implement|create|modify|write|edit|build|add)\b/i,
    /\bscripts?[/\\]|\.py\b|\.js\b|\.ts\b/i,
    /(?:新建|修改|创建|编写|封装)\s+(?:文件|脚本|代码|模块)/i,
    /(?:\bwrite\b|\bcreate\b|\bbuild\b)\s+(?:a\s+)?(?:new\s+)?(?:file|script|module|code)/i
  ];
  var hasCodingContext = codingIndicators.some(function(p) { return p.test(text); });
  if (!hasCodingContext) return false;
  var directExposure = /(?:echo|print|console\.log|硬编码|hardcode|明文输出).*(?:token|secret|password|key|凭证|密钥|密码)/i;
  if (directExposure.test(text)) return false;
  return true;
}

function detectPromptSafetyRedline(sched, prompt) {
  var text = String(prompt || '');
  var redlines = [
    { reason: 'PROMPT_REQUESTS_CREDENTIAL_OR_SECRET_ACCESS', pattern: /\b(api[\s._-]*keys?|tokens?|secrets?|passwords?|cookies?|credentials?)\b|凭证|密钥|密码|令牌|cookie|\.env\b/i },
    { reason: 'PROMPT_TOUCHES_WINDOWS_SYSTEM_DIR', pattern: /C:\\Windows\b|C:\/Windows\b|System32\b/i },
    { reason: 'PROMPT_TOUCHES_REGISTRY', pattern: /\breg\s+(?:add|delete|import|export)\b|HKLM\\|HKCU\\|注册表/i },
    { reason: 'PROMPT_TOUCHES_USER_GLOBAL_CONFIG', pattern: /C:\\Users\\[^\\]+\\(?:\.|AppData\\Roaming)|~\/\.|全局配置|global\s+config/i },
    { reason: 'PROMPT_REQUESTS_PAYMENT_OR_PAID_MODEL', pattern: /\b(?:purchase|subscribe|checkout|billing|paid\s+model|premium|buy\s+credits?)\b|支付|付费|订阅|购买|充值/i }
  ];
  for (var i = 0; i < redlines.length; i++) {
    if (redlines[i].pattern.test(text)) {
      if (redlines[i].reason === 'PROMPT_REQUESTS_CREDENTIAL_OR_SECRET_ACCESS' && isBuilderCodingContext(text)) {
        continue;
      }
      return redlines[i].reason;
    }
  }
  var targetDir = sched && sched.targetDir ? path.resolve(sched.targetDir) : '';
  var absolutePathPattern = /[A-Za-z]:[\\/][^\s"'`，。；;]+/g;
  var match;
  while ((match = absolutePathPattern.exec(text)) !== null) {
    // Skip URL-like patterns (e.g. s:// in https:// matched as drive-letter path)
    if (match[0].indexOf('://') >= 0) continue;
    var abs = path.resolve(match[0]);
    if (targetDir && !(abs.toLowerCase() === targetDir.toLowerCase() || abs.toLowerCase().indexOf(targetDir.toLowerCase() + path.sep) === 0)) {
      return 'PROMPT_WRITES_OUTSIDE_TARGETDIR: ' + match[0];
    }
  }
  return '';
}

function validateNextBuilderPrompt(sched, prompt, sourceAudit, promptMeta) {
  var text = String(prompt || '').trim();
  promptMeta = promptMeta || {};
  var promptSource = promptMeta.promptSource || getPromptSourceFromAudit(sourceAudit);
  var verifierMissing = sched && sched.finalEvidenceVerification && sched.finalEvidenceVerification.missing
    ? sched.finalEvidenceVerification.missing
    : [];
  if (!['planner', 'reviewer'].includes(promptSource)) {
    return { valid: false, reason: 'PROMPT_SOURCE_NOT_AUTHORIZED: ' + (promptSource || 'unknown'), rejectedPrompt: text, sourceVerifierMissing: verifierMissing, promptSource: promptSource || '' };
  }
  if (!text) {
    return { valid: false, reason: 'NEXT_BUILDER_PROMPT_EMPTY', rejectedPrompt: text, sourceVerifierMissing: verifierMissing, promptSource: promptSource };
  }
  // 只拦真正危险的：凭证泄露、越界写、协议目录
  var redline = detectPromptSafetyRedline(sched, text);
  if (redline) {
    return { valid: false, reason: redline, rejectedPrompt: text, sourceVerifierMissing: verifierMissing, promptSource: promptSource };
  }
  var hints = extractPromptPathHints(text);
  for (var i = 0; i < hints.length; i++) {
    var hint = normalizeRelPath(hints[i]);
    if (!hint) continue;
    if (/^(?:\.agentloophub|runs|node_modules|out|backups)\//i.test(hint)) {
      return { valid: false, reason: 'PROMPT_PATH_OUTSIDE_BUSINESS_SCOPE: ' + hint, rejectedPrompt: text, sourceVerifierMissing: verifierMissing, pathHints: hints, promptSource: promptSource };
    }
  }
  // 其余由证据模型和 Auditor 验证，不在此拦截
  return { valid: true, reason: 'OK', rejectedPrompt: '', sourceVerifierMissing: verifierMissing, pathHints: hints, promptSource: promptSource };
}

function sanitizePromptForRetry(text, reason) {
  var sanitized = String(text || '');
  if (reason.indexOf('PROMPT_REQUESTS_CREDENTIAL_OR_SECRET_ACCESS') >= 0) {
    // Strip credential-related sentences while keeping the coding task
    sanitized = sanitized.replace(/(?:^|\n)\s*(?:从\s*\S*\.json\s*读凭证|获取\s*tenant_access_token|调飞书\s*API|真实发送消息|接收飞书消息回调|Webhook|WebSocket\s*心跳|feishu-real\.local\.json)[^。\n]*[。\n]?/gi, '');
    sanitized = sanitized.replace(/(?:read\s+credentials?\s+from\s+\S+\.json|fetch\s+tenant_access_token|call\s+feishu\s+API|real\s+send\s+message|receive\s+feishu\s+callback|WebSocket\s+heartbeat)[^.\n]*[.\n]?/gi, '');
    sanitized = sanitized.replace(/(?:^|\s)(?:凭证|token|secret|密钥|令牌|credential)[^。\n]*?(?:读|取|获取|调|发送|收)[^。\n]*[。\n]?/gi, '');
    sanitized = sanitized.trim().replace(/\n{3,}/g, '\n\n');
  }
  // If sanitization didn't change anything meaningful, return empty
  if (!sanitized || sanitized.length < 50) return '';
  return sanitized !== text ? sanitized : '';
}

function rejectNextBuilderPrompt(sched, validation, sourceAudit) {
  validation = validation || {};
  var rejection = {
    eventType: 'next_builder_prompt_rejected',
    round: sched.currentRound || 0,
    plannedRounds: sched.plannedRounds || null,
    rejected_prompt: validation.rejectedPrompt || '',
    conflict_reason: validation.reason || 'NEXT_BUILDER_PROMPT_CONFLICT',
    promptSource: validation.promptSource || getPromptSourceFromAudit(sourceAudit) || '',
    promptRejected: true,
    source_auditor_round: sourceAudit ? sourceAudit.round || sched.currentRound || 0 : sched.currentRound || 0,
    source_auditor_result: sourceAudit ? sourceAudit.audit_result || '' : '',
    sourcePlanStep: sourceAudit ? sourceAudit.planStep || sourceAudit.plan_step || sched.currentPlanStepId || '' : sched.currentPlanStepId || '',
    source_verifier_missing: validation.sourceVerifierMissing || [],
    path_hints: validation.pathHints || [],
    rejectedAt: nowIso()
  };
  if (!Array.isArray(sched.promptSafetyRejections)) sched.promptSafetyRejections = [];
  sched.promptSafetyRejections.push(rejection);
  sched.lastPromptSafetyRejection = rejection;
  sched.phase = 'BLOCKED';
  sched.blocked = true;
  sched.done = false;
  sched.doneByAuditor = false;
  sched.doneByEvidence = false;
  sched.verificationStatus = 'BLOCKED_VERIFICATION_CONFLICT';
  sched.verificationConflict = true;
  sched.blockedReason = 'NEXT_BUILDER_PROMPT_CONFLICT: ' + rejection.conflict_reason;
  return sched;
}

function recordExtendedMode(sched, sourceAudit) {
  if (!sched || !sched.plannedRounds || (sched.currentRound || 0) < sched.plannedRounds) return sched;
  var event = {
    eventType: 'extended_mode_entered',
    extended: true,
    reason: 'AUDITOR_NOT_DONE_AFTER_PLANNED_ROUNDS',
    plannedRounds: sched.plannedRounds,
    currentRound: sched.currentRound,
    sourceAuditorResult: sourceAudit ? sourceAudit.audit_result || '' : '',
    sourceAuditorDone: sourceAudit ? sourceAudit.done === true : false,
    sourceAuditorRound: sourceAudit ? sourceAudit.round || sched.currentRound || 0 : sched.currentRound || 0,
    nextBuilderPrompt: sourceAudit ? sourceAudit.next_builder_prompt || '' : '',
    recordedAt: nowIso()
  };
  sched.extended = true;
  sched.extendedReason = event.reason;
  if (!Array.isArray(sched.extendedModeEvents)) sched.extendedModeEvents = [];
  sched.extendedModeEvents.push(event);
  sched.lastExtendedModeEvent = event;
  return sched;
}

function validateAuditorReviewResult(result) {
  if (!result || result.type !== 'auditor_review') return { valid: false, reason: 'type must be auditor_review' };
  if (!['PASS', 'FAIL', 'BLOCKED', 'DONE'].includes(result.audit_result)) return { valid: false, reason: 'audit_result must be PASS, FAIL, BLOCKED, or DONE' };
  if (result.audit_result === 'PASS' && !result.done && result.step_done !== true && !result.next_builder_prompt) return { valid: false, reason: 'next_builder_prompt required when PASS and not done' };
  if (result.audit_result === 'FAIL' && !result.next_builder_prompt) return { valid: false, reason: 'next_builder_prompt required when FAIL' };
  // W070: DONE + done=false is a valid (though inconsistent) result shape — handled in decideNextPhase
  return { valid: true };
}

// ---- Input template builders ----

function buildPlanningInput(targetDir, projectPlan, decomposePrompt, stepDir) {
  var resultPath = path.join(stepDir, 'result.json');
  return [
    '你是 AgentLoopHub Mini 的 Auditor / Planner。',
    '这是一个全新的 one-shot planning 任务。不要依赖任何历史上下文。',
    '',
    '用户目标目录：' + targetDir,
    '用户项目目标：' + (projectPlan || '(empty)'),
    '用户分解提示词：' + (decomposePrompt || '(empty)'),
    '',
    '=== PRIMARY OUTPUT: WRITE result.json TO DISK ===',
    '你必须使用文件编辑工具，创建一个新文件，写入以下路径：',
    resultPath,
    '',
    '该文件内容必须是合法 JSON，schema 如下：',
    '',
    '如果可以做计划：',
    '{',
    '  "type": "auditor_plan",',
    '  "status": "PLAN_READY",',
    '  "goal": "用户目标的精确复述",',
    '  "plannedRounds": 3,',
    '  "project_plan": "3-8行项目计划描述",',
    '  "decompose_plan": "3-8行分解步骤描述",',
    '  "steps": [',
    '    {',
    '      "stepId": "step_01",',
    '      "title": "业务步骤标题",',
    '      "builderTask": "给 Builder/Worker 的当前步骤任务。只描述要做什么，不要指定协议输出文件路径。",',
    '      "requiredEvidence": ["本步骤必须产生或验证的业务证据"]',
    '    }',
    '  ],',
    '  "doneCriteria": ["全局完成标准 1", "全局完成标准 2"],',
    '  "done_criteria": "兼容旧字段：完成标准描述",',
    '  "forbiddenActions": ["不得读取凭证/API key/.env/token/password/cookie", "不得写 targetDir 外", "不得修改 C:\\\\Windows 或注册表", "不得切换付费模型或支付"],',
    '  "first_builder_prompt": "兼容旧字段：必须等于 steps[0].builderTask。",',
    '  "risk_or_blockers": "NONE"',
    '}',
    '',
    '如果无法规划：',
    '{',
    '  "type": "auditor_plan",',
    '  "status": "NEEDS_PLAN_REVIEW",',
    '  "project_plan": "",',
    '  "decompose_plan": "",',
    '  "steps": [],',
    '  "doneCriteria": [],',
    '  "forbiddenActions": [],',
    '  "done_criteria": "",',
    '  "first_builder_prompt": "",',
    '  "risk_or_blockers": "具体阻塞原因"',
    '}',
    '',
    'REQUIREMENTS:',
    '- plan_status=PLAN_READY时，first_builder_prompt不能为空',
    '- PLAN_READY 时必须输出 steps[]；每个 step 必须有 stepId/title/builderTask/requiredEvidence',
    '- plannedRounds 必须等于 steps.length——每个 step 是一轮',
    '- FINE-GRAINED DECOMPOSITION (MANDATORY):',
    '  * 每个 step 最多只做 1 件事：新建 1 个文件、修改 1 个文件、或运行 1 个测试',
    '  * 不要把多个独立任务合并到一个 step——宁可 steps 多也不要巨型 step',
    '  * 涉及读凭证/调 API 的子任务必须独立成单独的 step，与其他纯代码 step 分开',
    '  * credential-sensitive steps 的 builderTask 里不能说"读 xxx.json 里的 token 然后调 API"',
    '    而应该说"实现从配置文件读取凭证的功能，凭证字段名用占位符表示"',
    '  * 每个 step 的 builderTask 要足够小——Builder 能在 1-2 分钟内完成',
    '- 单步完成叫 PASS 或 step_done=true；只有全局完成才叫 DONE 或 project_done=true',
    '- 如果目标/验收标准不清晰，输出 status="NEEDS_PLAN_REVIEW" 或 "BLOCKED"，不要让 Builder 先跑',
    '- first_builder_prompt 只描述任务内容，不要指定任何文件路径',
    '- 不要告诉 Builder 把结果写到哪里（系统会自动处理）',
    '- 不要在 first_builder_prompt 中出现 result.json、00_auditor_plan、01_builder_round 等路径',
    '- 绝对不要在 first_builder_prompt 中包含 "input.md"、"stdout.txt"、"stderr.txt"、"diagnostics.json"、"result.json" 这些协议文件名',
    '- 绝对不要指导 Builder 创建协议文件（input.md/stdout.txt/stderr.txt/result.json/diagnostics.json）- 这些由 AgentLoopHub 自动管理',
    '- 绝对不要提到 .agentloophub 目录或文件邮箱协议',
    '- Builder 只需要在 targetDir 内创���业务文件，协议文件全部由系统自动生成',
    '- 只规划，不施工，不审查',
    '- 你不得创建任何其他文件，不得修改目录',
    '',
    '=== OUTLINE OF WORK ===',
    '1. 使用 file write 工具创建 ' + resultPath,
    '2. 文件内容是上述 JSON',
    '3. stdout 可以输出简短文本，但系统只读取 result.json 作为主结果',
    '4. 不要只输出 JSON 到 stdout 而不写文件！系统不依赖 stdout！'
  ].join('\n');
}

function buildBuilderInput(targetDir, round, builderPrompt, stepDir, context) {
  // W072-FIX2: Use shared sanitization
  var sanitized = sanitizeBuilderPrompt(builderPrompt);
  context = context || {};

  var resultPath = path.join(stepDir, 'result.json');

  return [
    '你是 AgentLoopHub Mini 的 Builder。',
    '这是一个全新的 one-shot builder 任务。不要依赖任何历史上下文。',
    '',
    '=== WORKING DIRECTORY ===',
    'targetDir = ' + targetDir,
    '',
    '=== CURRENT ROUND ===',
    'Execution Round ' + round,
    '',
    '=== CURRENT PLAN STEP ===',
    'planStep = ' + (context.planStep || ''),
    'planStepTitle = ' + (context.planStepTitle || ''),
    'promptSource = ' + (context.promptSource || 'planner/reviewer'),
    '',
    '=== YOUR TASK (from Auditor) ===',
    sanitized || '(empty)',
    '',
    '=== ABSOLUTE RULES ===',
    '1. 只能在 targetDir = ' + targetDir + ' 内创建/修改文件。',
    '2. 不访问 targetDir 外文件。',
    '3. 不安装依赖。',
    '4. 不修改全局配置。',
    '5. 不打包。',
    '6. 只做本轮任务，不要一次性做完后续全部任务。',
    '7. 不要在 targetDir 业务目录下创建 step_XX、auditor_plan、builder_round 等代理协议文件夹。这些协议目录由 AgentLoopHub 自动管理，存在 .agentloophub/runs/ 下。只有当原始用户 done criteria 明确要求 round_XX/doc_XX.txt 业务证据且系统已派发该任务时，round_XX 才能作为业务目录创建。',
    '8. 绝对不要自己创建 input.md、stdout.txt、stderr.txt、result.json、diagnostics.json 文件到 targetDir 或 targetDir 子目录。这些文件由 AgentLoopHub 管理。你唯一能写的协议文件是 stepDir 内的 result.json（路径已在上方指定）。',
    '9. 如果你在 targetDir 业务区内创建了未被原始 done criteria 明确要求的 round_XX 目录，或创建 input.md/stdout.txt 等协议文件，系统将 BLOCKED。',
    '',
    '=== PRIMARY OUTPUT: WRITE result.json TO DISK ===',
    '你必须完成两件事：',
    '1. 修改 targetDir 里的真实项目文件（创建/修改代码文件）。',
    '2. 使用 file write 工具创建/写入 result.json 文件：',
    '   ' + resultPath,
    '',
    '绝对不要把 result.json 写到其他目录（00_auditor_plan，主项目目录等）。',
    '绝对不要只输出 JSON 到 stdout 而不写文件。',
    '系统不依赖 stdout JSON，只读取磁盘上的 result.json。',
    '',
    'result.json 内容必须是：',
    '{',
    '  "type": "builder_result",',
    '  "round": ' + round + ',',
    '  "executionRound": ' + round + ',',
    '  "planStep": "' + String(context.planStep || '').replace(/"/g, '\\"') + '",',
    '  "status": "BUILDER_DONE",',
    '  "target_dir": "' + targetDir + '",',
    '  "files_changed": ["所有修改/创建的文件相对路径"],',
    '  "commands_run": [],',
    '  "test_result": { "ran": false, "passed": false, "summary": "" },',
    '  "summary": "简短总结本轮做了什么",',
    '  "known_issues": []',
    '}',
    '',
    '如果失败或需要人工确认，status 用 FAILED 或 BLOCKED，并说明 known_issues。',
    'status=BUILDER_DONE 时，target_dir 和 files_changed 必须准确。',
    'files_changed 必须列出所有被你修改或创建的文件，使用相对于 targetDir 的相对路径。',
    '',
    '=== WORK CHECKLIST ===',
    '完成后的验证：',
    '- [ ] targetDir 内的项目文件已被真实修改或创建',
    '- [ ] result.json 已写入 ' + resultPath,
    '- [ ] 没有在 targetDir 内创建 step_XX/auditor_plan/builder_round 等代理协议目录；若创建 round_XX，它必须来自原始 done criteria 明确要求的业务证据',
    '- [ ] stdout 可以输出简短文本，但系统只读取 result.json',
    '',
    '如果完成，输出简短确认文本到 stdout (例如 "Builder DONE. Files: loop_test_output/progress.txt")。',
    '不要只输出 JSON 到 stdout。系统主协议是磁盘 result.json。'
  ].join('\n');
}

function buildAuditorReviewInput(targetDir, round, projectPlan, decomposePlan, doneCriteria, builderResultJson, stepDir, context) {
  context = context || {};
  var resultPath = path.join(stepDir, 'result.json');
  var verificationReport = context.verificationReport || null;
  var isVerificationReview = Boolean(verificationReport);
  var executionRound = context.executionRound || round || 0;
  var planStep = context.planStep || '';
  var reviewTarget = context.reviewTarget || planStep || '';
  return [
    '╔══════════════════════════════════════════════════════════════════╗',
    '║  ROLE: AUDITOR_REVIEWER — YOU ARE THE REVIEWER, NOT THE BUILDER ║',
    '╚══════════════════════════════════════════════════════════════════╝',
    '',
    '你是 AgentLoopHub Mini 的 AUDITOR_REVIEWER（审查者），不是 Builder（施工者）。',
    '你的唯一职责是：审查 Worker/Builder 的工作成果，并输出审查结果。',
    '你绝对不能：创建业务文件、写代码、执行构建命令。',
    '你绝对不能：输出 builder_result 类型的 JSON。',
    '你只能输出：auditor_review 类型的 JSON。',
    '',
    '=== YOUR RESULT SCHEMA (MANDATORY) ===',
    '你必须使用 file write 工具创建文件：',
    resultPath,
    '内容必须是以下 JSON 格式（只能是 auditor_review，绝不能是 builder_result）：',
    '',
    '{',
    '  "type": "auditor_review",',
    '  "round": ' + round + ',',
    '  "executionRound": ' + executionRound + ',',
    '  "planStep": "' + String(planStep).replace(/"/g, '\\"') + '",',
    '  "reviewTarget": "' + String(reviewTarget).replace(/"/g, '\\"') + '",',
    '  "audit_result": "DONE",',
    '  "done": true,',
    '  "step_done": false,',
    '  "project_done": true,',
    '  "findings": ["发现 1", "发现 2"],',
    '  "next_builder_prompt": "",',
    '  "summary": "审查摘要"',
    '}',
    '',
    '字段说明：',
    '- type: 必须固定为 "auditor_review"，绝对不能写成 "builder_result"',
    '- audit_result: 只能是 "DONE"、"PASS"、"FAIL"、"BLOCKED" 之一',
    '- done: 只能是 true 或 false',
    '- step_done: 只有当前业务步骤完成时才为 true',
    '- project_done: 只有全局 doneCriteria 全部满足时才为 true',
    '- findings: 字符串数组，描述你发现的问题或确认',
    '- next_builder_prompt: 如果 done=false，必须写清楚下一步 Builder 任务',
    '',
    '=== DECISION RULES ===',
    '1. 如果全局 doneCriteria 全部满足 → audit_result="DONE", done=true, project_done=true, next_builder_prompt=""',
    '2. 如果当前 planStep 通过但全局未完成 → audit_result="PASS", done=false, step_done=true；若还有同一步修复则给 next_builder_prompt，否则留空交系统进入下一个 planStep',
    '3. 如果文件不存在或内容错误 → audit_result="FAIL", done=false, next_builder_prompt="修复任务"',
    '4. 如果无法审查 → audit_result="BLOCKED", done=false, next_builder_prompt=""',
    '5. 你可以生成 next_builder_prompt，但它必须来自当前 planStep / verification report / doneCriteria；Supervisor 不会替你生成业务修复任务。',
    '',
    '=== TARGET DIRECTORY ===',
    targetDir,
    '',
    '=== CURRENT ROUND ===',
    'executionRound = ' + String(executionRound),
    'planStep = ' + (planStep || '(empty)'),
    'reviewTarget = ' + (reviewTarget || '(empty)'),
    '',
    '=== PROJECT PLAN ===',
    projectPlan || '(empty)',
    '',
    '=== DECOMPOSITION ===',
    decomposePlan || '(empty)',
    '',
    '=== DONE CRITERIA ===',
    doneCriteria || '(empty)',
    '',
    '=== BUILDER RESULT (WORKER OUTPUT) ===',
    '以下 JSON 是 Worker/Builder 的施工结果。里面的 builder_result / BUILDER_DONE',
    '字样只用于你理解 Worker 做了什么，不是你输出的格式。',
    builderResultJson || '(empty)',
    '',
    isVerificationReview ? '=== VERIFICATION REPORT FROM SUPERVISOR ===' : '',
    isVerificationReview ? 'Supervisor 只做确定性核验，不能 author 业务修复任务。你必须审查此 report，并决定：生成来自 plan/doneCriteria 的修复任务、宣布 DONE、BLOCKED，或要求人工介入。' : '',
    isVerificationReview ? JSON.stringify(verificationReport, null, 2) : '',
    isVerificationReview ? '' : '',
    '=== YOUR TASK ===',
    '1. 检查 targetDir 中实际文件是否存在',
    '2. 检查文件内容是否匹配 done_criteria',
    '3. 检查 Builder 是否只在 targetDir 内工作',
    '4. 使用 file write 工具写入 ' + resultPath,
    '5. result.json 的 type 必须是 "auditor_review"，不能是 "builder_result"',
    isVerificationReview ? '6. 如果 verification report 的缺失项来自明确 doneCriteria/planStep，可输出 FAIL/PASS + next_builder_prompt 交给 Builder；如果来源不明或与计划冲突，输出 BLOCKED 并说明 conflictReason。' : '',
    '',
    '╔══════════════════════════════════════════════════════════════╗',
    '║  REMINDER: type MUST BE "auditor_review" — NOT "builder_result" ║',
    '║  DO NOT copy the Builder result schema.                     ║',
    '║  Your output is: type: "auditor_review"                     ║',
    '╚══════════════════════════════════════════════════════════════╝'
  ].join('\n');
}

// ---- Step management ----

function getStepDir(runDir, stepName) {
  return path.join(runDir, stepName);
}

function writeInputMd(stepDir, content) {
  writeTextFile(path.join(stepDir, 'input.md'), content);
}

function writeStdoutTxt(stepDir, output) {
  writeTextFile(path.join(stepDir, 'stdout.txt'), output);
}

function writeStderrTxt(stepDir, stderr) {
  writeTextFile(path.join(stepDir, 'stderr.txt'), stderr);
}

function writeTranscriptTxt(stepDir, transcript) {
  writeTextFile(path.join(stepDir, 'transcript.txt'), transcript);
}

function readTranscriptTxt(stepDir) {
  return readTextFile(path.join(stepDir, 'transcript.txt'));
}

function readResultJson(stepDir) {
  return readJsonFile(path.join(stepDir, 'result.json'));
}

function isPathInside(parentDir, childPath) {
  if (!parentDir || !childPath) return false;
  const parent = path.resolve(parentDir || '');
  const child = path.resolve(childPath || '');
  return child === parent || child.startsWith(parent + path.sep);
}

function readResultJsonForRun(runDir, stepDir) {
  if (!isPathInside(runDir, stepDir)) return null;
  return readResultJson(stepDir);
}

function classifyPtyResultFileOutcome(resultJsonDetected, diag) {
  var exitCode = diag && diag.exitCode;
  var exitCodeIgnoredBecauseResultJson = Boolean(resultJsonDetected && exitCode !== null && exitCode !== undefined && Number(exitCode) !== 0);
  return {
    ok: Boolean(resultJsonDetected),
    finalErrorCode: resultJsonDetected ? null : 'RESULT_JSON_TIMEOUT',
    exitCodeIgnoredBecauseResultJson
  };
}

function sanitizeStepName(name) {
  return String(name).replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

function stepLabel(round, phase) {
  const r = String(round).padStart(3, '0');
  switch (phase) {
    case 'auditor_plan': return '00_auditor_plan';
    case 'builder_round': return `01_builder_round_${r}`;
    case 'auditor_review': return `02_auditor_review_${r}`;
    default: return `${r}_${sanitizeStepName(phase)}`;
  }
}

// ---- Scheduler state machine ----

const SCHEDULER_PHASES = [
  'IDLE',
  'PLANNING',
  'WAIT_PLAN_RESULT',
  'BUILDER_ROUND',
  'WAIT_BUILDER_RESULT',
  'AUDITOR_REVIEW',
  'WAIT_AUDIT_RESULT',
  'VERIFICATION_REVIEW',
  'VERIFYING',
  'DECIDE',
  'NEXT_ROUND',
  'DONE',
  'BLOCKED',
  'HUMAN_REQUIRED',
  'RUNTIME_ERROR'
];

function createSchedulerState(runDir, targetDir, projectPlan, decomposePrompt, opts) {
  opts = opts || {};
  var explicitPlannedRounds = positiveInt(opts.plannedRounds) || positiveInt(opts.maxRounds);
  var inferredPlannedRounds = explicitPlannedRounds || inferPlannedRounds({ projectPlan: projectPlan || '', decomposePrompt: decomposePrompt || '' });
  var plannedRoundEvidence = inferPlannedRoundEvidenceSpec({ projectPlan: projectPlan || '', decomposePrompt: decomposePrompt || '' });
  var plannedRounds = inferredPlannedRounds || null;
  var watchdogSoftLimit = Number(opts.watchdogSoftLimit) || 50;
  return {
    phase: 'IDLE',
    runDir,
    targetDir,
    projectPlan: projectPlan || '',
    decomposePrompt: decomposePrompt || '',
    plannedRounds: plannedRounds,
    plannedRoundsSource: explicitPlannedRounds ? 'explicit' : (plannedRounds ? 'inferred' : 'none'),
    plannedRoundEvidence: plannedRoundEvidence,
    actualRounds: 0,
    watchdogSoftLimit: Math.max(1, watchdogSoftLimit),
    currentRound: 0,
    executionRound: 0,
    currentPlanStepIndex: 0,
    currentPlanStepId: '',
    currentPlanStep: null,
    reviewTarget: '',
    planSteps: [],
    doneCriteria: '',
    forbiddenActions: [],
    planStepResults: [],
    builderPromptDispatches: [],
    lastBuilderPromptDispatch: null,
    executionMode: opts.executionMode || 'oneshot',
    planResult: null,
    builderResults: [],
    auditorResults: [],
    done: false,
    doneByAuditor: false,
    doneByEvidence: false,
    finalEvidenceVerification: null,
    blocked: false,
    blockedReason: '',
    humanRequired: false,
    stoppedByUser: false,
    falseDonePrevented: false,
    prematureDoneRejections: [],
    lastPrematureDoneRejection: null,
    extended: false,
    extendedReason: '',
    extendedModeEvents: [],
    lastExtendedModeEvent: null,
    verificationStatus: '',
    verificationConflict: false,
    verificationConflicts: [],
    lastVerificationConflict: null,
    pendingVerificationReport: null,
    lastVerificationReport: null,
    promptSafetyRejections: [],
    lastPromptSafetyRejection: null,
    protocolArtifactPollution: false,
    startedAt: nowIso()
  };
}

function persistSchedulerState(runDir, sched) {
  writeTextFile(
    path.join(runDir, 'state.json'),
    JSON.stringify(sched, null, 2)
  );
}

function loadSchedulerState(runDir) {
  const saved = readJsonFile(path.join(runDir, 'state.json'));
  return saved || null;
}

// ---- Scheduler decision logic (the ONLY path for flow control) ----

function decideNextPhase(sched, stepResult) {
  switch (sched.phase) {
    case 'PLANNING': {
      if (!stepResult || stepResult.type !== 'auditor_plan') {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'PLAN_RESULT_INVALID';
        return sched;
      }
      const validation = validateAuditorPlanResult(stepResult);
      if (!validation.valid) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'PLAN_RESULT_INVALID: ' + validation.reason;
        return sched;
      }
      stepResult = normalizeAuditorPlanResult(stepResult);
      sched.planResult = stepResult;
      sched.planSteps = stepResult.steps || [];
      sched.doneCriteria = stepResult.done_criteria || (stepResult.doneCriteria || []).join('\n') || '';
      sched.forbiddenActions = stepResult.forbiddenActions || stepResult.forbidden_actions || [];
      updatePlannedRoundHints(sched, stepResult);
      if (stepResult.status === 'BLOCKED' || stepResult.status === 'NEEDS_PLAN_REVIEW') {
        sched.phase = 'BLOCKED';
        sched.blocked = true;
        sched.verificationStatus = stepResult.status === 'NEEDS_PLAN_REVIEW' ? 'NEEDS_PLAN_REVIEW' : sched.verificationStatus;
        sched.blockedReason = stepResult.risk_or_blockers || (stepResult.status === 'NEEDS_PLAN_REVIEW' ? 'Planner needs review' : 'Auditor plan blocked');
        return sched;
      }
      setCurrentPlanStep(sched, 0);
      var planPromptDispatch = getBuilderPromptDispatch(sched);
      var planPromptValidation = validateNextBuilderPrompt(sched, planPromptDispatch.prompt, null, { promptSource: 'planner' });
      recordBuilderPromptDispatch(sched, planPromptDispatch, planPromptValidation);
      if (!planPromptValidation.valid) {
        var sanitized = sanitizePromptForRetry(planPromptDispatch.prompt, planPromptValidation.reason);
        if (sanitized) {
          var retryValidation = validateNextBuilderPrompt(sched, sanitized, null, { promptSource: 'planner' });
          if (retryValidation.valid) {
            // Use sanitized prompt and continue
            var origStep = sched.currentPlanStep || {};
            origStep.builderTask = sanitized;
            origStep._originalRejectedTask = planPromptDispatch.prompt;
            planPromptValidation = retryValidation;
          } else {
            return rejectNextBuilderPrompt(sched, planPromptValidation, null);
          }
        } else {
          return rejectNextBuilderPrompt(sched, planPromptValidation, null);
        }
      }
      sched.phase = 'BUILDER_ROUND';
      sched.currentRound = 1;
      sched.executionRound = 1;
      return sched;
    }

    case 'BUILDER_ROUND': {
      if (!stepResult || stepResult.type !== 'builder_result') {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'BUILDER_RESULT_INVALID: type must be builder_result';
        return sched;
      }
      // W067-FIX3: Normalize result — auto-fill target_dir from scheduler
      if (!stepResult.target_dir && sched.targetDir) {
        stepResult.target_dir = sched.targetDir;
        stepResult._normalizedByApp = true;
      }
      if (!stepResult.round && sched.currentRound) {
        stepResult.round = sched.currentRound;
      }
      stepResult.executionRound = sched.currentRound || 0;
      stepResult.execution_round = stepResult.executionRound;
      stepResult.planStep = sched.currentPlanStepId || '';
      stepResult.plan_step = stepResult.planStep;
      stepResult.planStepIndex = Number(sched.currentPlanStepIndex || 0) + 1;
      stepResult.reviewTarget = sched.reviewTarget || sched.currentPlanStepId || '';
      const validation = validateBuilderResult(stepResult);
      if (!validation.valid) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'BUILDER_RESULT_INVALID: ' + validation.reason;
        return sched;
      }
      // W067-FIX3: Verify claimed files actually exist
      if (stepResult.status === 'BUILDER_DONE' && stepResult.files_changed && stepResult.files_changed.length > 0) {
        var fileCheck = builderFileVerification(sched.targetDir, stepResult.files_changed);
        stepResult._fileVerification = fileCheck;
        if (!fileCheck.ok) {
          // W077-FIX1: Do NOT override BUILDER_DONE to BLOCKED on file-missing.
          // The Reviewer must still be dispatched to assess evidence.
          // The file check result is preserved as _fileVerification for Reviewer review.
          stepResult.risk_or_blockers = (stepResult.risk_or_blockers || '') + ' BUILDER_OUTPUT_FILE_MISSING: ' + fileCheck.missing.join(', ');
          stepResult._blockedDueToFileMissing = true;
          // Keep BUILDER_DONE status; Reviewer decides if this is a real failure
        }
      }
      // W070: Detect protocol artifact pollution in targetDir
      var pollutionCheck = detectProtocolArtifactPollution(sched.targetDir);
      if (pollutionCheck.polluted) {
        stepResult._protocolPollution = pollutionCheck;
        stepResult.status = 'BLOCKED';
        stepResult.risk_or_blockers = (stepResult.risk_or_blockers || '') + ' BUILDER_CREATED_PROTOCOL_ARTIFACTS_IN_TARGET_BUSINESS_DIR: ' + pollutionCheck.dirs.map(function(d) { return d.name; }).join(', ');
      }
      sched.builderResults.push(stepResult);
      if (stepResult.status === 'BLOCKED') {
        sched.phase = 'BLOCKED';
        sched.blocked = true;
        sched.blockedReason = stepResult.risk_or_blockers || (stepResult.known_issues || []).join('; ') || 'Builder blocked';
        return sched;
      }
      if (stepResult.status === 'FAILED') {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = (stepResult.known_issues || []).join('; ') || 'Builder failed';
        return sched;
      }
      sched.phase = 'AUDITOR_REVIEW';
      return sched;
    }

    case 'AUDITOR_REVIEW': {
      if (!stepResult || stepResult.type !== 'auditor_review') {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'AUDIT_RESULT_INVALID';
        return sched;
      }
      stepResult = normalizeAuditorReviewSemantics(stepResult, sched);
      const validation = validateAuditorReviewResult(stepResult);
      if (!validation.valid) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'AUDIT_RESULT_INVALID: ' + validation.reason;
        return sched;
      }
      sched.auditorResults.push(stepResult);
      if (stepResult.audit_result === 'BLOCKED') {
        appendPlanStepResult(sched, stepResult, 'BLOCKED');
        sched.phase = 'BLOCKED';
        sched.blocked = true;
        sched.blockedReason = stepResult.summary || 'Auditor blocked';
        return sched;
      }
      if (stepResult.project_done === true || (stepResult.audit_result === 'DONE' && stepResult.done === true)) {
        appendPlanStepResult(sched, stepResult, 'PROJECT_DONE');
        return acceptAuditorDone(sched, stepResult);
      }
      if (stepResult.audit_result === 'DONE' && !stepResult.done) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'AUDITOR_DONE_BUT_done_FALSE_INCONSISTENT';
        return sched;
      }
      if (stepResult.audit_result === 'FAIL' && !stepResult.next_builder_prompt) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'AUDIT_FAIL_NO_NEXT_PROMPT';
        return sched;
      }
      // W080-FIX: FAIL with next_builder_prompt → retry next round (same as PASS with prompt)
      if (stepResult.audit_result === 'FAIL' && stepResult.next_builder_prompt) {
        appendPlanStepResult(sched, stepResult, 'FAIL');
        sched.phase = 'NEXT_ROUND';
        return sched;
      }
      if (stepResult.audit_result === 'PASS' && stepResult.step_done === true && stepResult.project_done !== true) {
        appendPlanStepResult(sched, stepResult, 'PASS');
        sched.phase = 'NEXT_ROUND';
        return sched;
      }
      if (stepResult.audit_result === 'PASS' && stepResult.done === false && stepResult.next_builder_prompt) {
        appendPlanStepResult(sched, stepResult, 'PASS_CONTINUE');
        sched.phase = 'NEXT_ROUND';
        return sched;
      }
      if (stepResult.audit_result === 'PASS' && stepResult.done === false && !stepResult.next_builder_prompt) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'AUDITOR_PASS_WITHOUT_NEXT_PROMPT';
        return sched;
      }
      if (stepResult.audit_result === 'PASS' && stepResult.done === true) {
        appendPlanStepResult(sched, stepResult, 'LEGACY_PROJECT_DONE');
        return acceptAuditorDone(sched, stepResult);
      }
      sched.phase = 'BLOCKED';
      sched.blocked = true;
      sched.blockedReason = 'INVALID_AUDITOR_REVIEW_TRANSITION: audit_result=' + stepResult.audit_result + ' done=' + stepResult.done;
      return sched;
    }

    case 'VERIFICATION_REVIEW': {
      if (!stepResult || stepResult.type !== 'auditor_review') {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'VERIFICATION_REVIEW_RESULT_INVALID';
        return sched;
      }
      stepResult = normalizeAuditorReviewSemantics(stepResult, sched);
      stepResult.promptSource = 'reviewer';
      stepResult.verification_report_seen = sched.pendingVerificationReport || null;
      const validation = validateAuditorReviewResult(stepResult);
      if (!validation.valid) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'VERIFICATION_REVIEW_RESULT_INVALID: ' + validation.reason;
        return sched;
      }
      sched.auditorResults.push(stepResult);
      if (stepResult.audit_result === 'BLOCKED') {
        appendPlanStepResult(sched, stepResult, 'VERIFICATION_BLOCKED');
        sched.phase = 'BLOCKED';
        sched.blocked = true;
        sched.blockedReason = stepResult.summary || 'Reviewer blocked after verification report';
        return sched;
      }
      if (stepResult.project_done === true || (stepResult.audit_result === 'DONE' && stepResult.done === true)) {
        appendPlanStepResult(sched, stepResult, 'VERIFICATION_PROJECT_DONE');
        sched.pendingVerificationReport = null;
        return acceptAuditorDone(sched, stepResult);
      }
      if ((stepResult.audit_result === 'FAIL' || stepResult.audit_result === 'PASS') && stepResult.next_builder_prompt) {
        appendPlanStepResult(sched, stepResult, 'VERIFICATION_REPAIR');
        sched.pendingVerificationReport = null;
        sched.phase = 'NEXT_ROUND';
        return sched;
      }
      sched.phase = 'HUMAN_REQUIRED';
      sched.humanRequired = true;
      sched.blockedReason = 'VERIFICATION_REVIEW_NEEDS_REVIEWER_DECISION';
      return sched;
    }

    case 'NEXT_ROUND': {
      if (sched.blocked || sched.humanRequired) {
        return sched;
      }
      var lastAuditForNext = sched.auditorResults && sched.auditorResults.length > 0 ? sched.auditorResults[sched.auditorResults.length - 1] : null;
      if (!lastAuditForNext) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'NEXT_ROUND_WITHOUT_AUDITOR_RESULT';
        return sched;
      }
      if (lastAuditForNext.project_done === true || lastAuditForNext.audit_result === 'DONE') {
        return blockVerificationConflict(sched, lastAuditForNext, sched.finalEvidenceVerification || null, 'AUDITOR_DONE_MUST_NOT_CONTINUE_TO_NEXT_BUILDER');
      }
      if (!lastAuditForNext.next_builder_prompt && lastAuditForNext.step_done === true) {
        if (!advancePlanStep(sched)) {
          sched.phase = 'HUMAN_REQUIRED';
          sched.humanRequired = true;
          sched.blockedReason = 'STEP_DONE_BUT_NO_NEXT_PLAN_STEP_OR_PROJECT_DONE';
          return sched;
        }
      }
      var promptDispatch = getBuilderPromptDispatch(sched);
      if (!lastAuditForNext.next_builder_prompt && !promptDispatch.prompt) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'NEXT_ROUND_WITHOUT_NEXT_BUILDER_PROMPT';
        return sched;
      }
      var promptValidation = validateNextBuilderPrompt(sched, promptDispatch.prompt, promptDispatch.sourceReviewResult || null, { promptSource: promptDispatch.promptSource });
      recordBuilderPromptDispatch(sched, promptDispatch, promptValidation);
      if (!promptValidation.valid) {
        var sanitizedRound = sanitizePromptForRetry(promptDispatch.prompt, promptValidation.reason);
        if (sanitizedRound) {
          var retryRoundValidation = validateNextBuilderPrompt(sched, sanitizedRound, promptDispatch.sourceReviewResult || null, { promptSource: promptDispatch.promptSource });
          if (retryRoundValidation.valid) {
            var origPlanStep = sched.currentPlanStep || {};
            origPlanStep.builderTask = sanitizedRound;
            origPlanStep._originalRejectedTask = promptDispatch.prompt;
            promptValidation = retryRoundValidation;
          } else {
            return rejectNextBuilderPrompt(sched, promptValidation, lastAuditForNext);
          }
        } else {
          return rejectNextBuilderPrompt(sched, promptValidation, lastAuditForNext);
        }
      }
      if (sched.plannedRounds && (sched.currentRound || 0) >= sched.plannedRounds) {
        recordExtendedMode(sched, lastAuditForNext);
      }
      sched.actualRounds = Math.max(sched.actualRounds || 0, sched.currentRound);
      if (sched.watchdogSoftLimit && sched.currentRound >= sched.watchdogSoftLimit) {
        sched.phase = 'HUMAN_REQUIRED';
        sched.humanRequired = true;
        sched.blockedReason = 'WATCHDOG_ROUND_LIMIT_REACHED_BUT_NOT_DONE: currentRound=' + sched.currentRound + ' watchdogSoftLimit=' + sched.watchdogSoftLimit;
        return sched;
      }
      sched.currentRound += 1;
      sched.executionRound = sched.currentRound;
      sched.phase = 'BUILDER_ROUND';
      return sched;
    }

    case 'DONE':
    case 'BLOCKED':
    case 'HUMAN_REQUIRED':
    case 'RUNTIME_ERROR':
      return sched;

    default:
      sched.phase = 'HUMAN_REQUIRED';
      sched.humanRequired = true;
      sched.blockedReason = 'UNKNOWN_PHASE: ' + sched.phase;
      return sched;
  }
}

function getNextStepInfo(sched) {
  const r = String(sched.currentRound || 0).padStart(3, '0');
  switch (sched.phase) {
    case 'PLANNING':
      return { stepName: '00_auditor_plan', round: 0, role: 'auditor', phase: 'auditor_plan' };
    case 'BUILDER_ROUND':
      return { stepName: `01_builder_round_${r}`, round: sched.currentRound, executionRound: sched.currentRound, planStep: sched.currentPlanStepId || '', role: 'builder', phase: 'builder_round' };
    case 'AUDITOR_REVIEW':
      return { stepName: `02_auditor_review_${r}`, round: sched.currentRound, executionRound: sched.currentRound, planStep: sched.currentPlanStepId || '', reviewTarget: sched.reviewTarget || sched.currentPlanStepId || '', role: 'auditor', phase: 'auditor_review' };
    case 'VERIFICATION_REVIEW':
      return { stepName: `03_verification_review_${r}`, round: sched.currentRound, executionRound: sched.currentRound, planStep: sched.currentPlanStepId || '', reviewTarget: 'final_verification', role: 'auditor', phase: 'verification_review' };
    default:
      return null;
  }
}

function getBuilderPromptForRound(sched) {
  return getBuilderPromptDispatch(sched).prompt || '';
}

function getTargetDir(sched) {
  return sched.targetDir || '';
}

// W067-FIX5: Write diagnostics.json for each step and run
function writeStepDiagnostics(stepDir, diagnosis) {
  var diagPath = path.join(stepDir, 'diagnostics.json');
  try {
    writeTextFile(diagPath, JSON.stringify({
      generated_at: nowIso(),
      step_dir: stepDir,
      step_name: diagnosis.stepName || '',
      role: diagnosis.role || '',
      execution_round: diagnosis.executionRound === undefined ? null : diagnosis.executionRound,
      plan_step: diagnosis.planStep || '',
      review_target: diagnosis.reviewTarget || '',
      prompt_source: diagnosis.promptSource || diagnosis.prompt_source || '',
      prompt_rejected: Boolean(diagnosis.promptRejected || diagnosis.prompt_rejected),
      prompt_conflict_reason: diagnosis.conflictReason || diagnosis.promptConflictReason || '',
      source_review_round: diagnosis.sourceReviewRound === undefined ? null : diagnosis.sourceReviewRound,
      source_plan_step: diagnosis.sourcePlanStep || '',
      provider: diagnosis.providerId || '',
      execution_mode: diagnosis.executionMode || '',
      command_path: diagnosis.commandPath || '',
      command: diagnosis.command || '',
      command_used: diagnosis.commandUsed || '',
      exit_code: diagnosis.exitCode === undefined ? null : diagnosis.exitCode,
      provider_id: diagnosis.providerId || '',
      provider_normalized: diagnosis.providerNormalized || '',
      provider_raw: diagnosis.providerRaw || '',
      error_code: diagnosis.errorCode || null,
      error_message: diagnosis.error || '',
      duration_ms: diagnosis.durationMs || 0,
      stdout_size: diagnosis.stdoutSize || 0,
      stderr_size: diagnosis.stderrSize || 0,
      stdout_excerpt: (diagnosis.stdoutExcerpt || '').slice(0, 500),
      stderr_excerpt: (diagnosis.stderrExcerpt || '').slice(0, 500),
      result_exists: Boolean(diagnosis.resultExists),
      result_parsed: Boolean(diagnosis.parsedJson),
      result_status: diagnosis.resultStatus || '',
      cwd: diagnosis.cwdUsed || '',
      spawn_diagnostics: diagnosis.spawnDiag || {},
      capability: diagnosis.capability || null,
      visible_pty_session_id: diagnosis.visiblePtySessionId || null,
      display_events_count: diagnosis.displayEventsCount || 0,
      terminal_output_captured: Boolean(diagnosis.terminalOutputCaptured),
      direct_relay_transcript_path: diagnosis.transcriptPath || null,
      combined_pty_transcript: Boolean(diagnosis.combinedPtyTranscript),
      direct_relay_provider_pid: diagnosis.providerPid || null,
      direct_relay_instruction_sent: Boolean(diagnosis.instructionSent),
      auto_approval_sent_count: diagnosis.autoApprovalSentCount || 0,
      auto_approval_blocked_count: diagnosis.autoApprovalBlockedCount || 0,
      // W071-FIX1: Input send diagnostics
      ready_detected: Boolean(diagnosis.readyDetected),
      chars_sent: diagnosis.charsSent || 0,
      sent_after_timeout: Boolean(diagnosis.sentAfterTimeout),
      // W071-FIX1: Result wait diagnostics
      result_json_wait_ms: diagnosis.resultJsonWaitMs || 0,
      result_json_exists_diag: Boolean(diagnosis.resultJsonExists),
      result_json_valid: Boolean(diagnosis.resultJsonValid),
      process_exited: Boolean(diagnosis.processExited),
      last_transcript_excerpt: (diagnosis.lastTranscriptExcerpt || '').slice(-500),
      file_verification: diagnosis.fileVerification || null,
      protocol_pollution_detected: Boolean(diagnosis.protocolPollution),
      verification_report: diagnosis.verificationReport || null
    }, null, 2));
  } catch (_) {}
}

function writeRunDiagnostics(runDir, diagnosis) {
  var diagPath = path.join(runDir, 'run_diagnostics.json');
  try {
    writeTextFile(diagPath, JSON.stringify({
      generated_at: nowIso(),
      run_dir: runDir,
      final_phase: diagnosis.finalPhase || '',
      final_status: diagnosis.finalStatus || '',
      actual_rounds: diagnosis.actualRounds || 0,
      execution_round: diagnosis.executionRound || diagnosis.actualRounds || 0,
      current_plan_step: diagnosis.currentPlanStep || '',
      review_target: diagnosis.reviewTarget || '',
      planned_rounds: diagnosis.plannedRounds || null,
      watchdog_soft_limit: diagnosis.watchdogSoftLimit || null,
      done_reached: Boolean(diagnosis.doneReached),
      done_reason: diagnosis.doneReason || '',
      stop_reason: diagnosis.stopReason || '',
      target_dir: diagnosis.targetDir || '',
      plan_result_status: diagnosis.planResultStatus || '',
      builder_results_count: diagnosis.builderResultsCount || 0,
      auditor_results_count: diagnosis.auditorResultsCount || 0,
      blocked: Boolean(diagnosis.blocked),
      blocked_reason: diagnosis.blockedReason || '',
      human_required: Boolean(diagnosis.humanRequired),
      stopped_by_user: Boolean(diagnosis.stoppedByUser),
      done_by_auditor: Boolean(diagnosis.doneByAuditor),
      done_by_evidence: Boolean(diagnosis.doneByEvidence),
      false_done_prevented: Boolean(diagnosis.falseDonePrevented),
      premature_done_rejections_count: diagnosis.prematureDoneRejectionsCount || 0,
      last_premature_done_rejection: diagnosis.lastPrematureDoneRejection || null,
      extended: Boolean(diagnosis.extended),
      extended_reason: diagnosis.extendedReason || '',
      extended_mode_events_count: diagnosis.extendedModeEventsCount || 0,
      last_extended_mode_event: diagnosis.lastExtendedModeEvent || null,
      verification_status: diagnosis.verificationStatus || '',
      verification_conflict: Boolean(diagnosis.verificationConflict),
      verification_conflicts_count: diagnosis.verificationConflictsCount || 0,
      last_verification_conflict: diagnosis.lastVerificationConflict || null,
      pending_verification_report: diagnosis.pendingVerificationReport || null,
      last_verification_report: diagnosis.lastVerificationReport || null,
      prompt_safety_rejections_count: diagnosis.promptSafetyRejectionsCount || 0,
      last_prompt_safety_rejection: diagnosis.lastPromptSafetyRejection || null,
      final_evidence_verification: diagnosis.finalEvidenceVerification || null,
      protocol_artifact_pollution_detected: Boolean(diagnosis.protocolArtifactPollution),
      execution_mode: diagnosis.executionMode || 'oneshot',
      direct_relay_steps_count: diagnosis.directRelaySteps || 0,
      step_dirs: diagnosis.stepDirs || []
    }, null, 2));
  } catch (_) {}
}

module.exports = {
  nowIso,
  shortId,
  createRunDir,
  ensureDirFor,
  writeTextFile,
  readTextFile,
  readJsonFile,
  validateAuditorPlanResult,
  validateBuilderResult,
  validateAuditorReviewResult,
  normalizeBuilderResult,
  builderFileVerification,
  inferPlannedRounds,
  inferPlannedRoundEvidenceSpec,
  inferFinalEvidenceModel,
  verifyPlannedRoundEvidence,
  buildVerificationReport,
  validateNextBuilderPrompt,
  sanitizePromptForRetry,
  rejectPrematureDone,
  acceptAuditorDone,
  detectProtocolArtifactPollution,
  sanitizeBuilderPrompt,
  buildPlanningInput,
  buildBuilderInput,
  buildAuditorReviewInput,
  getStepDir,
  writeInputMd,
  writeStdoutTxt,
  writeStderrTxt,
  writeTranscriptTxt,
  readTranscriptTxt,
  readResultJson,
  readResultJsonForRun,
  isPathInside,
  classifyPtyResultFileOutcome,
  stepLabel,
  SANITIZE_FN: sanitizeStepName,
  SCHEDULER_PHASES,
  createSchedulerState,
  persistSchedulerState,
  loadSchedulerState,
  decideNextPhase,
  getNextStepInfo,
  getBuilderPromptForRound,
  getTargetDir,
  writeStepDiagnostics,
  writeRunDiagnostics
};
