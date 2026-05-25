const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16); }

function generateFrozenSnapshot(workspaceDir) {
  const approvalJson = path.join(workspaceDir, 'approval_packet.json');
  const rollbackJson = path.join(workspaceDir, 'rollback_plan.json');
  const w030Json = path.join(workspaceDir, 'w030_draft_prompt.json');

  const approvalHash = fs.existsSync(approvalJson)
    ? sha256(fs.readFileSync(approvalJson, 'utf8'))
    : 'missing';
  const rollbackHash = fs.existsSync(rollbackJson)
    ? sha256(fs.readFileSync(rollbackJson, 'utf8'))
    : 'missing';
  const w030Hash = fs.existsSync(w030Json)
    ? sha256(fs.readFileSync(w030Json, 'utf8'))
    : 'missing';

  const snapshot = {
    frozen_at: nowIso(),
    stage: 'W030 - FROZEN - AWAITING EXTERNAL USER APPROVAL',
    approval_packet_hash: approvalHash,
    rollback_plan_hash: rollbackHash,
    w030_draft_hash: w030Hash,
    current_state: {
      real_cli_integration_enabled: false,
      manual_arm_gate: 'DISARMED',
      pre_arm_final_gate: 'dry-run only',
      actually_armed: false,
      actually_spawned: false,
      actually_enabled_real_cli: false,
      no_real_cli_spawn: true,
      no_credential_config_read: true,
      no_where_exe: true,
      no_provider_version: true,
      requires_external_chatgpt_approval: true
    },
    next_stage_requirements: {
      cannot_proceed_without_user_explicit_approval_phrase: true,
      approval_scope_one_provider: true,
      approval_scope_one_role: true,
      approval_scope_one_round: true,
      approval_scope_ttl_required: true,
      custom_forbidden: true,
      infinite_loop_forbidden: true,
      full_permission_cannot_substitute_approval: true,
      allow_once_cannot_substitute_approval: true,
      project_full_permission_cannot_substitute_approval: true
    },
    actually_arms: false,
    actually_spawns: false
  };

  if (workspaceDir) {
    const jsonPath = path.join(workspaceDir, 'w030_frozen_approval_snapshot.json');
    fs.writeFileSync(jsonPath, JSON.stringify(snapshot, null, 2), 'utf8');

    const mdPath = path.join(workspaceDir, 'w030_frozen_approval_snapshot.md');
    const rows = [
      '# W030 Frozen Approval Snapshot',
      `Frozen: ${snapshot.frozen_at}`,
      '**AWAITING EXTERNAL USER APPROVAL - NOT FOR EXECUTION**',
      '',
      '## Hashes',
      `- Approval Packet: ${snapshot.approval_packet_hash}`,
      `- Rollback Plan: ${snapshot.rollback_plan_hash}`,
      `- W030 Draft: ${snapshot.w030_draft_hash}`,
      '',
      '## Current State',
      ...Object.entries(snapshot.current_state).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '## Next Stage Requirements',
      ...Object.entries(snapshot.next_stage_requirements).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '**actually_arms: false**',
      '**actually_spawns: false**',
      '**Do NOT execute real CLI until external ChatGPT review layer user explicitly approves.**'
    ].join('\n');
    fs.writeFileSync(mdPath, rows, 'utf8');
  }

  return snapshot;
}

module.exports = { generateFrozenSnapshot };
