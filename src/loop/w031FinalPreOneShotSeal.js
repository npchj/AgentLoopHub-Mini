const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16); }

function generateFinalSeal(workspaceDir) {
  const approvalJson = path.join(workspaceDir, 'approval_packet.json');
  const rollbackJson = path.join(workspaceDir, 'rollback_plan.json');
  const w030Json = path.join(workspaceDir, 'w030_draft_prompt.json');
  const frozenJson = path.join(workspaceDir, 'w030_frozen_approval_snapshot.json');

  const hashes = {
    approval_packet: fs.existsSync(approvalJson) ? sha256(fs.readFileSync(approvalJson, 'utf8')) : 'missing',
    rollback_plan: fs.existsSync(rollbackJson) ? sha256(fs.readFileSync(rollbackJson, 'utf8')) : 'missing',
    w030_draft: fs.existsSync(w030Json) ? sha256(fs.readFileSync(w030Json, 'utf8')) : 'missing',
    frozen_snapshot: fs.existsSync(frozenJson) ? sha256(fs.readFileSync(frozenJson, 'utf8')) : 'missing'
  };

  const seal = {
    sealed_at: nowIso(),
    stage: 'W031 - FINAL SEAL - AWAITING EXTERNAL USER APPROVAL FOR W032 ONE-SHOT',
    hashes,
    current_state: {
      real_cli_integration_enabled: false,
      actually_armed: false,
      actually_spawned: false,
      actually_enabled_real_cli: false,
      manual_arm_gate: 'DISARMED',
      pre_arm_final_gate: 'dry-run only',
      requires_external_chatgpt_approval: true,
      next_stage_may_be_real_one_shot_only_after_user_explicit_approval: true
    },
    constraints: {
      one_provider_only: true,
      one_role_only: true,
      one_round_only: true,
      ttl_required: true,
      custom_forbidden: true,
      infinite_loop_forbidden: true,
      where_exe_not_used: true,
      provider_version_not_used: true,
      real_cli_config_not_read: true,
      credentials_not_read: true,
      full_permission_cannot_substitute_approval: true
    },
    actually_arms: false,
    actually_spawns: false
  };

  if (workspaceDir) {
    const jsonPath = path.join(workspaceDir, 'w031_final_pre_one_shot_seal.json');
    fs.writeFileSync(jsonPath, JSON.stringify(seal, null, 2), 'utf8');

    const mdPath = path.join(workspaceDir, 'w031_final_pre_one_shot_seal.md');
    fs.writeFileSync(mdPath, [
      '# W031 Final Pre-One-Shot Readiness Seal',
      `Sealed: ${seal.sealed_at}`,
      '**FINAL SEAL - DO NOT EXECUTE REAL CLI WITHOUT EXPLICIT USER APPROVAL**',
      '',
      '## Hashes',
      `- Approval Packet: ${hashes.approval_packet}`,
      `- Rollback Plan: ${hashes.rollback_plan}`,
      `- W030 Draft: ${hashes.w030_draft}`,
      `- Frozen Snapshot: ${hashes.frozen_snapshot}`,
      '',
      '## Current State',
      ...Object.entries(seal.current_state).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '## Constraints',
      ...Object.entries(seal.constraints).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '**actually_arms: false**',
      '**actually_spawns: false**'
    ].join('\n'), 'utf8');
  }

  return seal;
}

module.exports = { generateFinalSeal };
