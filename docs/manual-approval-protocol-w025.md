# AgentLoopHub Mini Manual Approval Protocol and Arm Ceremony Dry-Run

Window: AGENTLOOP-MINI-W025
Stage: AGENTLOOP-MINI-P6-S025
Date: 2026-05-19

## Stage Goal

Build the Explicit Manual Approval Protocol and Arm Ceremony Dry-Run. All dry-run only. No real CLI spawned. No real enablement.

## Manual Approval Protocol

`src/loop/manualApprovalProtocol.js` implements:
- Exact phrase matching (SHA-256 hashed comparison)
- TTL-based expiration
- Revocation
- One-shot consumption
- Scope/provider/role validation
- Audit events with redacted phrases

Key invariants:
- `actuallyArmed: false` always
- `actuallyEnabledRealCli: false` always
- `actuallySpawned: false` always
- `dryRunOnly: true` always
- Phrase is never stored in plain text (only hash)

## Arm Ceremony Dry-Run

`src/loop/armCeremonyDryRun.js` implements 9-state ceremony:
NOT_REQUESTED → REVIEW_REQUIRED → APPROVAL_PHRASE_REQUIRED → PHRASE_MATCHED_DRY_RUN or BLOCKED

Key: No ARMED_REAL state exists. Real CLI cannot be enabled in this stage.

## Tests

- Manual approval protocol: 47/47 checks (phrase match, TTL, revoke, consume, scope/provider/role mismatch, audit safety)
- Arm ceremony dry-run: 36/36 checks (all 9 states, phrase flow, validate, consume, revoke, no armed_real)

## Files Created

- src/loop/manualApprovalProtocol.js
- src/loop/armCeremonyDryRun.js
- scripts/manual_approval_protocol_smoke.js
- scripts/arm_ceremony_dry_run_smoke.js
- docs/manual-approval-protocol-w025.md

## Files Modified

- electron/main.js (+2 IPC handlers)
- electron/preload.js (+manualApproval API)
- src/index.html (+Approval Protocol section in Settings)
- src/renderer.js (+approval status refresh)
- scripts/release_readiness_check.js (+13 checks)
- package.json (+2 scripts)
