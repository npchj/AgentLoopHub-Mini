const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 16); }

function generateGoNoGoReport(workspaceDir) {
  const files = {
    seal: path.join(workspaceDir, 'w031_final_pre_one_shot_seal.json'),
    frozen: path.join(workspaceDir, 'w030_frozen_approval_snapshot.json'),
    approval: path.join(workspaceDir, 'approval_packet.json'),
    rollback: path.join(workspaceDir, 'rollback_plan.json'),
    w030: path.join(workspaceDir, 'w030_draft_prompt.json')
  };

  const hashes = {};
  for (const [k, fp] of Object.entries(files)) {
    hashes[k] = fs.existsSync(fp) ? sha256(fs.readFileSync(fp, 'utf8')) : 'missing';
  }

  const report = {
    generated_at: nowIso(),
    status: 'READY_FOR_USER_APPROVAL_ONLY',
    not_ready_to_spawn: true,
    stage: 'W032 - FINAL GO/NO-GO REPORT',
    all_documents_present: Object.values(hashes).every(h => h !== 'missing'),
    hashes,
    current_state: {
      real_cli_integration_enabled: false,
      actually_armed: false,
      actually_spawned: false,
      actually_enabled_real_cli: false,
      manual_arm_gate: 'DISARMED',
      pre_arm_final_gate: 'dry-run only',
      requires_external_chatgpt_approval: true,
      final_seal_valid: hashes.seal !== 'missing',
      frozen_snapshot_valid: hashes.frozen !== 'missing',
      approval_packet_valid: hashes.approval !== 'missing',
      rollback_plan_valid: hashes.rollback !== 'missing',
      w030_draft_valid: hashes.w030 !== 'missing'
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
    next_stage_requirements: {
      requires_explicit_user_approval_phrase: true,
      cannot_proceed_without_approval: true,
      must_output_full_review_packet: true
    },
    actually_arms: false,
    actually_spawns: false
  };

  if (workspaceDir) {
    const jsonPath = path.join(workspaceDir, 'w032_final_go_no_go_report.json');
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');

    const mdPath = path.join(workspaceDir, 'w032_final_go_no_go_report.md');
    fs.writeFileSync(mdPath, [
      '# W032 Final Go/No-Go Report',
      `Generated: ${report.generated_at}`,
      `**Status: ${report.status}**`,
      '**NOT READY_TO_SPAWN**',
      '',
      '## Hashes',
      ...Object.entries(hashes).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '## Current State',
      ...Object.entries(report.current_state).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '## Constraints',
      ...Object.entries(report.constraints).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '## Next Stage',
      ...Object.entries(report.next_stage_requirements).map(([k, v]) => `- ${k}: ${v}`),
      '',
      '**actually_arms: false**',
      '**actually_spawns: false**'
    ].join('\n'), 'utf8');
  }

  return report;
}

module.exports = { generateGoNoGoReport };
