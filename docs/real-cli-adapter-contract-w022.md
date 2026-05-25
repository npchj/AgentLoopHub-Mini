# AgentLoopHub Mini Real CLI Adapter Contract and Manual Arm Gate

Window: AGENTLOOP-MINI-W022
Stage: AGENTLOOP-MINI-P6-S022
Date: 2026-05-19

## Stage Goal

Build the Real CLI Adapter Contract, Manual Arm Gate state machine, and Preflight Dry-Run infrastructure. All dry-run only. No real CLI spawned. No credentials accessed.

## Real CLI Adapter Contract

`src/loop/realCliAdapterContract.js` defines contracts for opencode, codex, claude, gemini, goose, and custom (high-risk). Each contract specifies: spawnAllowed=false, dryRunOnly=true, credentialReadAllowed=false, globalConfigReadAllowed=false, pathLookupAllowed=false, versionProbeAllowed=false.

## Manual Arm Gate

`src/loop/manualArmGate.js` implements a 7-state arm gate with default DISARMED:
- DISARMED → all real-like providers blocked
- REVIEW_REQUIRED, BLOCKED_BY_DEFAULT, MANUAL_APPROVAL_REQUIRED, ARMED_DRY_RUN_ONLY, EXPIRED, REVOKED

Key invariants:
- realCliIntegrationEnabled=false
- spawnAllowed=false
- dryRunOnly=true
- Full permission cannot arm
- ALLOW_ONCE cannot arm
- PROJECT_FULL_PERMISSION cannot arm

## Real CLI Preflight

`src/loop/realCliPreflight.js` runs 17 dry-run checks per provider/role:
- Mock passes preflight as mock
- All real-like + custom blocked
- wouldSpawn=false, actuallySpawned=false
- No credential/config/PATH/version access
- Audit written to workspace/logs/real_cli_preflight_*.json

## Files Created

- src/loop/realCliAdapterContract.js
- src/loop/manualArmGate.js
- src/loop/realCliPreflight.js
- scripts/real_cli_adapter_contract_smoke.js
- scripts/real_cli_manual_arm_smoke.js
- scripts/real_cli_preflight_dry_run_smoke.js
- docs/real-cli-adapter-contract-w022.md

## Files Modified

- electron/main.js (+3 IPC handlers)
- electron/preload.js (+realCli API)
- src/index.html (+Settings real CLI status, +Preview preflight)
- src/renderer.js (+real CLI status refresh, +preflight refresh)
- scripts/release_readiness_check.js (+17 checks)
- package.json (+3 scripts)
