# AgentLoopHub Mini Provider Registry and Gate Dry-Run

Window: AGENTLOOP-MINI-W017
Stage: AGENTLOOP-MINI-P6-S017
Stage name: REAL-CLI-PROVIDER-REGISTRY-AND-GATE-DRY-RUN
Date: 2026-05-19

## Stage Goal

Set up the provider registry schema, provider gate dry-run logic, audit recording, and UI integration for all future real CLI providers. No real CLI was spawned. No real credentials were accessed. All checks are dry-run only.

## Provider Registry

`src/providerRegistry.js` defines 8 providers:

| ID | Label | Type | isMock | isRealLike | isCustom | GateReq | AllowedWhenDisabled |
| --- | --- | --- | --- | --- | --- | --- | --- |
| mock-builder | Mock Builder | mock | true | false | false | false | true |
| mock-auditor | Mock Auditor | mock | true | false | false | false | true |
| opencode | OpenCode | real-cli | false | true | false | true | false |
| codex | Codex | real-cli | false | true | false | true | false |
| claude | Claude | real-cli | false | true | false | true | false |
| gemini | Gemini | real-cli | false | true | false | true | false |
| goose | Goose | real-cli | false | true | false | true | false |
| custom | Custom | custom | false | true | true | true | false |

All providers have `spawnAllowed=false` and `dryRunOnly=true`.

## Provider Gate Dry-Run

`src/loop/providerGate.js` extended with:
- `dryRunSingleProvider(providerId, role, context)` - Evaluates one provider/role
- `dryRunAllProviders(context)` - Evaluates all providers in both roles
- `dryRunSummary(context)` - Full dry-run with summary stats
- `buildGateDryRunAuditEvent(result)` - Builds audit event from result

Key invariants enforced:
- Mock providers: `allowed=true`, `actuallySpawned=false`
- Real-like providers with `real_cli_integration_enabled=false`: `allowed=false`, `wouldSpawn=false`, `actuallySpawned=false`
- Custom provider: always `blocked=true` regardless of permission state
- `full_permission_state_only` does NOT bypass any gate decision

No binary detection (no `where.exe`, no `--version` commands) is performed.

## IPC Channels

- `provider:registry` - Returns registry summary and validation
- `provider:gateDryRun` - Returns dry-run results, writes audit to workspace/logs

## Audit

Dry-run audit events are written to `workspace/logs/provider_gate_dry_run_<timestamp>.json`.
Each event records: providerId, role, allowed/blocked, reason, wouldSpawn, actuallySpawned.
No secrets, tokens, cookies, API keys, or global config content is recorded.

## UI Integration

- **Settings** > "Provider Registry" section: shows registry summary (total, valid, mock/real-like/custom counts, per-provider details)
- **Preview** > "Provider Gate Dry-Run" section: shows full dry-run results with per-provider/per-role status

## Tests

- `npm run provider:registry:smoke` - Validates registry schema, all required fields, provider counts
- `npm run provider:gate:dry-run:smoke` - CDP test validating all gate decisions via IPC

## Files Created

- `src/providerRegistry.js` - Provider registry data module
- `scripts/provider_registry_smoke.js` - Registry schema validation test
- `scripts/provider_gate_dry_run_smoke.js` - Gate dry-run CDP test
- `docs/provider-registry-w017.md` - This document

## Files Modified

- `src/loop/providerGate.js` - Extended with dry-run functions, updated real-like set to include gemini/goose
- `electron/main.js` - Added provider:registry and provider:gateDryRun IPC handlers
- `electron/preload.js` - Exposed provider IPC channels
- `src/index.html` - Added provider registry section to Settings, gate dry-run section to Preview
- `src/renderer.js` - Added registry display and dry-run refresh logic
- `src/style.css` - Added settings-info-text style
- `scripts/release_readiness_check.js` - Added 20+ new checks
- `package.json` - Added provider:registry:smoke and provider:gate:dry-run:smoke scripts
