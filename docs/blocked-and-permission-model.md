# AgentLoopHub Mini Blocked and Permission Model

Window: AGENTLOOP-MINI-W012
Stage: AGENTLOOP-MINI-P6-S012
Stage name: BLOCKED-DIALOG-AND-FULL-PERMISSION-STATE

AgentLoopHub Mini is a generic AI project construction audit middleware. This document describes the BLOCKED state and permission model.

## 1. Design Philosophy

BLOCKED is not a dead-end stop. It is a permission gate.

The user can never be permanently stuck. They can always choose:
- Manual handle (keep blocked, require manual intervention)
- Allow once (clear blocked for this round only)
- Stage full permission (clear blocked for the current stage)
- Project full permission (clear blocked for the entire project)
- Stop project
- Clear blocked state

## 2. Full Permission: State-Only, Never Dangerous

The key invariant: **full_permission_state_only is always true**.

Even when `full_permission_enabled=true`, the system NEVER:
- Enables real CLI integration (OpenCode, Codex, Claude)
- Enables Custom command execution
- Bypasses the provider gate
- Modifies system configuration
- Reads or stores secrets
- Automates dangerous operations

Full permission only records the user's choice in `state.json` for future stages to read. It is a state flag, not an execution permit.

## 3. BLOCKED State Fields

New state.json fields introduced in this stage:

| Field | Type | Description |
| --- | --- | --- |
| blocked_action | string | Last blocked resolution action |
| blocked_action_at | ISO timestamp | When action was taken |
| blocked_action_note | string | Optional note |
| permission_mode | enum | NONE, ALLOW_ONCE, STAGE_FULL_PERMISSION, PROJECT_FULL_PERMISSION |
| permission_scope | enum | NONE, CURRENT_ROUND, CURRENT_STAGE, CURRENT_PROJECT |
| permission_granted_at | ISO timestamp | When permission was granted |
| permission_expires_at | ISO timestamp | When permission expires (unused, reserved) |
| permission_granted_for_round | number | Round ID for ALLOW_ONCE |
| permission_granted_for_stage | string | Stage ID for STAGE_FULL_PERMISSION |
| permission_granted_for_project | boolean | Set for PROJECT_FULL_PERMISSION |
| full_permission_enabled | boolean | Whether full permission is active |
| full_permission_scope | enum | NONE, CURRENT_STAGE, CURRENT_PROJECT |
| full_permission_state_only | boolean | Always true |
| manual_intervention_required | boolean | Set by MANUAL_HANDLE |
| stopped_by_user | boolean | Set by STOP_PROJECT |
| blocked_history_count | number | Number of blocked history entries |
| last_blocked_resolution | string | Last resolution action |
| last_blocked_resolution_at | ISO timestamp | When last resolution happened |

## 4. BLOCKED Actions

### MANUAL_HANDLE
- Sets `manual_intervention_required=true`, `blocked=true`, `status=BLOCKED`
- Does NOT clear blocked
- Does NOT start any CLI

### ALLOW_ONCE
- Sets `permission_mode=ALLOW_ONCE`, `permission_scope=CURRENT_ROUND`
- Sets `blocked=false`, `status=READY_FOR_NEXT_ROUND`
- Does NOT automatically run the next round
- Does NOT enable real CLI

### STAGE_FULL_PERMISSION
- Sets `full_permission_enabled=true`, `full_permission_scope=CURRENT_STAGE`
- Sets `blocked=false`, `status=READY_FOR_NEXT_ROUND`
- Does NOT bypass provider gate
- Does NOT enable real CLI

### PROJECT_FULL_PERMISSION
- Sets `full_permission_enabled=true`, `full_permission_scope=CURRENT_PROJECT`
- Sets `blocked=false`, `status=READY_FOR_NEXT_ROUND`
- Does NOT bypass provider gate
- Does NOT enable real CLI or Custom

### STOP_PROJECT
- Sets `stopped_by_user=true`, `status=STOPPED`, `blocked=false`
- Kills any running terminals
- Does NOT delete any files

### CLEAR_BLOCKED
- Sets `blocked=false`, `status=READY_FOR_NEXT_ROUND`
- Clears all permission state
- Does NOT automatically run the next round

## 5. Blocked History

Every blocked resolution action is recorded in:
- `workspace/blocked_history.json` - JSON array of entries
- `workspace/blocked_history.md` - Markdown table

Each entry records:
- Time, round, stage, blocked reason, gate result
- Action taken, permission mode, scope
- Full permission state-only flag (always true)
- Real CLI enabled flag (always false)
- Custom command enabled flag (always false)

## 6. Provider Gate Integration

The provider gate is NEVER bypassed by any blocked resolution action:
- `real_cli_integration_enabled` is always false
- `full_permission_state_only` is always true
- Mock/Mock continues to work
- All real-like providers (OpenCode, Codex, Claude, Custom) continue to be blocked

## 7. UI Elements

### BLOCKED Panel (shown when blocked=true or status=BLOCKED)
- Red-bordered panel in the control area
- Displays blocked reason, gate result, round/stage info
- Shows selected providers
- Shows recommended action text
- Safety disclaimer: "完全权限当前仅为状态记录..."

### Blocked Metrics (always visible in status grid)
- blocked status, blocked reason, blocked action
- permission mode, permission scope
- full permission enabled, scope, state-only
- manual intervention required, stopped by user
- blocked history count

## 8. Full Permission Forbidden Actions

Even with `full_permission_enabled=true`, the following are forbidden:
- Deleting large numbers of files or directories
- Modifying system env vars, PATH, shell profile, registry
- Modifying Claude/OpenCode/Codex/MCP global config
- Installing or uninstalling system software
- Reading/storing/uploading API keys, tokens, cookies, passwords
- Uploading to GitHub/GitLab/Gitee
- Making private repos public
- Publishing npm/PyPI/Docker/Release
- Calling paid APIs or consuming large quotas
- Disabling audit, logging, archive, security gates
- Forcing PASS
- Starting real CLI or Custom commands
- Enabling infinite loop
