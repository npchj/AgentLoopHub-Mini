const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

function generateRollbackPlan(workspaceDir) {
  const plan = {
    generated_at: nowIso(),
    stage: 'W029 - PREPARATION ONLY - NO REAL CLI SPAWN',
    current_state: {
      real_cli_integration_enabled: false,
      manual_arm_gate: 'DISARMED',
      spawn_allowed: false,
      actually_spawned: false
    },
    rollback_actions: [
      { step: 1, action: 'revoke_approval', description: 'Revoke any active manual approval.', implemented: true, dry_run_only: true },
      { step: 2, action: 'expire_approval', description: 'Force-expire approval if TTL not yet reached.', implemented: true, dry_run_only: true },
      { step: 3, action: 'consume_approval', description: 'Mark approval as consumed to prevent reuse.', implemented: true, dry_run_only: true },
      { step: 4, action: 'reset_manual_arm_gate', description: 'Set Manual Arm Gate back to DISARMED.', implemented: true, dry_run_only: true },
      { step: 5, action: 'set_real_cli_integration_enabled_false', description: 'Ensure real_cli_integration_enabled is false.', implemented: true, dry_run_only: true },
      { step: 6, action: 'set_spawn_allowed_false', description: 'Ensure spawnAllowed is false.', implemented: true, dry_run_only: true },
      { step: 7, action: 'kill_active_cli_process', description: 'Kill any active real CLI process (future stage only).', implemented: false, dry_run_only: true, note: 'Cannot kill in this stage - no real CLI is spawned.' },
      { step: 8, action: 'destroy_builder_session', description: 'Destroy current Builder session.', implemented: true, dry_run_only: true },
      { step: 9, action: 'destroy_auditor_session', description: 'Destroy current Auditor session.', implemented: true, dry_run_only: true },
      { step: 10, action: 'write_audit_event', description: 'Write rollback audit event.', implemented: true, dry_run_only: true },
      { step: 11, action: 'mark_round_blocked_or_stopped', description: 'Mark current round as BLOCKED or STOPPED.', implemented: true, dry_run_only: true },
      { step: 12, action: 'preserve_logs_for_review', description: 'Preserve all logs and audit trail.', implemented: true, dry_run_only: true },
      { step: 13, action: 'verify_no_active_real_cli_pid', description: 'Verify no real CLI PID is active.', implemented: true, dry_run_only: true },
      { step: 14, action: 'verify_next_round_requires_fresh_approval', description: 'Ensure next round requires new explicit approval.', implemented: true, dry_run_only: true },
      { step: 15, action: 'do_not_delete_audit_or_history', description: 'Audit trail and history must be preserved.', implemented: true, dry_run_only: true },
      { step: 16, action: 'do_not_modify_global_cli_config', description: 'Never modify global CLI config.', implemented: true, dry_run_only: true },
      { step: 17, action: 'do_not_modify_path_or_registry', description: 'Never modify PATH or registry.', implemented: true, dry_run_only: true },
      { step: 18, action: 'do_not_touch_credentials', description: 'Never read or modify credentials.', implemented: true, dry_run_only: true },
      { step: 19, action: 'restore_ui_to_disabled_dry_run_only', description: 'Restore UI to disabled/dry-run only state.', implemented: true, dry_run_only: true }
    ],
    kills_real_process_this_stage: false,
    spawns_real_cli_this_stage: false,
    audit_written: false
  };

  if (workspaceDir) {
    const logDir = path.join(workspaceDir, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const jsonPath = path.join(workspaceDir, 'rollback_plan.json');
    fs.writeFileSync(jsonPath, JSON.stringify(plan, null, 2), 'utf8');

    const mdPath = path.join(workspaceDir, 'rollback_plan.md');
    const rows = [
      '# Real CLI Rollback / Kill-Switch Plan',
      `Generated: ${plan.generated_at}`,
      '**WARNING: W029 is preparation only. No real CLI is spawned, no process is killed.**',
      '',
      '| Step | Action | Description | Implemented | Dry-Run Only |',
      '| --- | --- | --- | --- | --- |'
    ];
    for (const a of plan.rollback_actions) {
      rows.push(`| ${a.step} | ${a.action} | ${a.description} | ${a.implemented} | ${a.dry_run_only} |`);
    }
    fs.writeFileSync(mdPath, rows.join('\n'), 'utf8');
    plan.audit_written = true;
  }

  return plan;
}

module.exports = { generateRollbackPlan };
