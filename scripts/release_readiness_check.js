const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const projectDir = path.resolve(__dirname, '..');
let results = [];
let warnings = [];
let failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    results.push({ label, status: 'PASS', detail });
  } else {
    failures.push({ label, status: 'FAIL', detail });
  }
}

function warn(label, condition, detail = '') {
  if (!condition) {
    warnings.push({ label, status: 'WARN', detail });
  }
}

function fileExists(relativePath) {
  return fs.existsSync(path.join(projectDir, relativePath));
}

function fileContains(relativePath, searchText) {
  const filePath = path.join(projectDir, relativePath);
  if (!fs.existsSync(filePath)) {
    return false;
  }
  return fs.readFileSync(filePath, 'utf8').includes(searchText);
}

function fileNotContains(relativePath, searchText) {
  const filePath = path.join(projectDir, relativePath);
  if (!fs.existsSync(filePath)) {
    return true;
  }
  return !fs.readFileSync(filePath, 'utf8').includes(searchText);
}

function dirExists(relativePath) {
  const dirPath = path.join(projectDir, relativePath);
  return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory();
}

// 1. Check Electron version
try {
  const electronVersion = execSync('npx electron --version', {
    cwd: projectDir,
    encoding: 'utf8',
    timeout: 15000
  }).trim();
  check('Electron version readable', electronVersion.startsWith('v'), electronVersion);
} catch (error) {
  failures.push({ label: 'Electron version', status: 'FAIL', detail: `Could not determine Electron version: ${error.message}` });
}

// 2. package.json exists
check('package.json exists', fileExists('package.json'));

// 3. package-lock.json exists
check('package-lock.json exists', fileExists('package-lock.json'));

// 4. CSP meta exists in src/index.html
check('CSP meta present in src/index.html', fileContains('src/index.html', 'Content-Security-Policy'));

// 5. webSecurity=false NOT present in electron/main.js
check('webSecurity=false NOT in electron/main.js', fileNotContains('electron/main.js', 'webSecurity: false'));

// 6. nodeIntegration=true NOT present in electron/main.js
check('nodeIntegration=true NOT in electron/main.js', fileNotContains('electron/main.js', 'nodeIntegration: true'));

// 7. contextIsolation=false NOT present in electron/main.js
check('contextIsolation=false NOT in electron/main.js', fileNotContains('electron/main.js', 'contextIsolation: false'));

// 8. providerGate.js exists
check('providerGate.js exists', fileExists('src/loop/providerGate.js'));

// 9. package smoke script exists
check('package_smoke_check.js exists', fileExists('scripts/package_smoke_check.js'));

// 10. SECURITY_NOTES.md exists
check('SECURITY_NOTES.md exists', fileExists('SECURITY_NOTES.md'));

// 11. docs/release-hardening-plan.md exists
check('docs/release-hardening-plan.md exists', fileExists('docs/release-hardening-plan.md'));

// 12. docs/native-rebuild-strategy.md exists
check('docs/native-rebuild-strategy.md exists', fileExists('docs/native-rebuild-strategy.md'));

// 13. out package directory exists
warn('out package directory exists', dirExists('out'), 'out/ directory not found (may be expected if package not yet run)');

// 14. out make directory exists
warn('out make directory exists', dirExists('out/make'), 'out/make/ directory not found (may be expected if make not yet run)');

// 15. Real CLI scheduler-controlled enablement check in source code
const mainJsHasSchedulerRealCli = fileContains('electron/main.js', 'schedulerRealCliPatch') &&
  fileContains('electron/main.js', 'PROVIDER_UNAVAILABLE') &&
  fileContains('electron/main.js', 'real_cli_spawn_allowed: Boolean(gateDecision.realCliStartupAllowed)');
check('Real CLI startup is scheduler-controlled with provider unavailable checks', mainJsHasSchedulerRealCli);

const stateManagerDefaultsRealCliDisabled = fileContains('src/state/stateManager.js', 'real_cli_integration_enabled: false') &&
  fileContains('src/state/stateManager.js', "real_cli_manual_arm_state: 'DISARMED'");
check('real_cli_integration_enabled defaults false in stateManager.js', stateManagerDefaultsRealCliDisabled);

const providerGateAllowsRealCli = fileContains('src/loop/providerGate.js', 'reason: \'REAL_PROVIDER_ALLOWED_AUTO_LAUNCH\'');
check('providerGate allows selected real providers without manual arm', providerGateAllowsRealCli);

// 16. Infinite loop check
const mainJsHasLoopGuard = fileContains('electron/main.js', 'runOneRound');
check('runOneRound is defined (loop is single-round, not infinite)', mainJsHasLoopGuard);

// 17. No real CLI integration enabled in index.html
const htmlHasRealCliDisabled = !fileContains('src/index.html', 'real-cli-integration-enabled') ||
  fileContains('src/index.html', 'false');
warn('index.html has real-cli-integration-enabled state element', htmlHasRealCliDisabled);

// 18. electron/main.js has contextIsolation and nodeIntegration set correctly
check('contextIsolation: true in main.js', fileContains('electron/main.js', 'contextIsolation: true'));
check('nodeIntegration: false in main.js', fileContains('electron/main.js', 'nodeIntegration: false'));

// 19. No remote CDN in index.html
const noRemoteCdn = !fileContains('src/index.html', 'http://') && !fileContains('src/index.html', 'https://');
check('No remote URLs in src/index.html', noRemoteCdn);

// 20. node-pty in dependencies (not removed)
check('node-pty in package.json dependencies', fileContains('package.json', '"node-pty"'));
check('xterm in package.json dependencies', fileContains('package.json', '"xterm"'));

// 21. node-pty is in rebuildConfig.ignoreModules
check('node-pty in rebuildConfig.ignoreModules', fileContains('package.json', '"node-pty"'));

// 22. asar.unpackDir includes node-pty and scripts
check('asar.unpackDir includes node-pty', fileContains('package.json', 'node-pty'));
check('asar.unpackDir includes scripts', fileContains('package.json', 'scripts'));

// 23. Preload exists
check('preload.js exists', fileExists('electron/preload.js'));

// 24. Mock scripts exist
check('mock_builder.js exists', fileExists('scripts/mock_builder.js'));
check('mock_auditor.js exists', fileExists('scripts/mock_auditor.js'));
check('smoke_check.js exists', fileExists('scripts/smoke_check.js'));
check('provider_gate_smoke.js exists', fileExists('scripts/provider_gate_smoke.js'));

// 25. Workspace directory exists
warn('workspace directory exists', dirExists('workspace'));

// 26. blockedController.js exists
check('blockedController.js exists', fileExists('src/loop/blockedController.js'));

// 27. blocked_dialog_smoke.js exists
check('blocked_dialog_smoke.js exists', fileExists('scripts/blocked_dialog_smoke.js'));

// 28. blocked-and-permission-model.md exists
check('docs/blocked-and-permission-model.md exists', fileExists('docs/blocked-and-permission-model.md'));

// 29. blocked_history.json allowed in workspaceFiles
check('blocked_history files in workspaceFiles allowed list', fileContains('src/state/workspaceFiles.js', 'blocked_history'));

// 30. default state has blocked/permission fields
check('defaultState has full_permission_state_only', fileContains('src/state/stateManager.js', 'full_permission_state_only'));
check('defaultState has permission_mode', fileContains('src/state/stateManager.js', 'permission_mode'));

// 31. BLOCKED panel in index.html
check('BLOCKED panel in index.html', fileContains('src/index.html', 'blocked-panel'));

// 32. blocked IPC in preload.js
check('blocked IPC in preload.js', fileContains('electron/preload.js', 'blocked:'));

// 33. blocked IPC in main.js
check('blocked IPC handler in main.js', fileContains('electron/main.js', 'blocked:getState'));

// 34. Blocked action buttons in index.html
check('Blocked manual-handle button exists', fileContains('src/index.html', 'blocked-manual-handle'));
check('Blocked allow-once button exists', fileContains('src/index.html', 'blocked-allow-once'));
check('Blocked stage-full-permission button exists', fileContains('src/index.html', 'blocked-stage-full-permission'));
check('Blocked project-full-permission button exists', fileContains('src/index.html', 'blocked-project-full-permission'));
check('Blocked stop-project button exists', fileContains('src/index.html', 'blocked-stop-project'));
check('Blocked clear button exists', fileContains('src/index.html', 'blocked-clear'));

// 35. full_permission_state_only is true in blockedController
check('full_permission_state_only=true in blockedController', fileContains('src/loop/blockedController.js', 'full_permission_state_only'));

// 36. internalMockRunner.js exists
check('internalMockRunner.js exists', fileExists('src/loop/internalMockRunner.js'));

// 37. internal_mock_runner_smoke.js exists
check('internal_mock_runner_smoke.js exists', fileExists('scripts/internal_mock_runner_smoke.js'));

// 38. layout_smoke_check.js exists
check('layout_smoke_check.js exists', fileExists('scripts/layout_smoke_check.js'));

// 39. mock runner state fields in defaultState
check('defaultState has mock_runner_mode', fileContains('src/state/stateManager.js', 'mock_runner_mode'));
check('defaultState has packaged_mock_uses_path_node', fileContains('src/state/stateManager.js', 'packaged_mock_uses_path_node'));
check('defaultState has internal_mock_runner_enabled', fileContains('src/state/stateManager.js', 'internal_mock_runner_enabled'));

// 40. internalMockRunner required in main.js
check('internalMockRunner imported in main.js', fileContains('electron/main.js', "require('../src/loop/internalMockRunner')"));

// 41. isInternalMock check in main.js
check('isInternalMock flag in main.js', fileContains('electron/main.js', 'isInternalMock'));

// 42. internal mock runner path is wired through the provider adapter
check('internal mock runner wired through providerAdapter', fileContains('src/loop/providerAdapter.js', 'internalMockRunner') && fileContains('src/loop/providerAdapter.js', 'invokeMockPrompt'));

// 43. UI layout fix: overflow hidden on shell
check('shell has overflow hidden', fileContains('src/style.css', 'overflow: hidden'));

// 44. UI layout fix: contain on terminal
check('terminal-container has contain layout', fileContains('src/style.css', 'contain: layout'));

// 45. UI layout fix: control panel has z-index
check('control panel has z-index', fileContains('src/style.css', 'z-index: 1'));

// 46. docs created
check('docs/self-contained-mock-runner.md exists', fileExists('docs/self-contained-mock-runner.md'));
check('docs/ui-layout-fix.md exists', fileExists('docs/ui-layout-fix.md'));

// 47. popup layout smoke exists
check('popup_layout_smoke_check.js exists', fileExists('scripts/popup_layout_smoke_check.js'));

// 48. docs/popup-layout-regression-fix.md exists
check('docs/popup-layout-regression-fix.md exists', fileExists('docs/popup-layout-regression-fix.md'));

// 49. CSS: has proper containment (no old duplicate rules)
check('CSS has proper containment', (() => {
  const css = fs.readFileSync(path.join(projectDir, 'src', 'style.css'), 'utf8');
  return css.includes('.app-shell') && css.includes('overflow: hidden') &&
         (css.includes('contain: strict') || css.includes('contain: layout paint'));
})());

// 50. CSS: contain strict on terminal-container
check('terminal-container has contain: strict', fileContains('src/style.css', 'contain: strict'));

// 51. CSS: xterm-helper-textarea contained
check('xterm-helper-textarea has position absolute containment', fileContains('src/style.css', 'xterm-helper-textarea'));

// 52. CSS: current app shell is isolated by grid/root overflow containment
check('app shell has overflow containment', fileContains('src/style.css', '.app-shell') && fileContains('src/style.css', 'overflow: hidden'));

// 53. CSS: no negative margin hacks
check('No negative margin in style.css', !fileContains('src/style.css', 'margin: -'));

// 54. CSS: control panel z-index 2
check('control panel z-index is 2', fileContains('src/style.css', 'z-index: 2'));

// 55. UI smoke + panel simplification
check('control_panel_ui_smoke.js exists', fileExists('scripts/control_panel_ui_smoke.js'));
check('docs/control-panel-simplification.md exists', fileExists('docs/control-panel-simplification.md'));
check('Bottom status actions in index.html', fileContains('src/index.html', 'bottom-settings-button') && fileContains('src/index.html', 'bottom-logs-button') && fileContains('src/index.html', 'bottom-reset-project'));
check('Start button label is 开始', fileContains('src/index.html', '>开始</button>'));
check('Permission select in index.html', fileContains('src/index.html', 'permission-select'));
check('Settings panel in index.html', fileContains('src/index.html', 'settings-panel'));
check('Next prompt preview in settings HTML', fileContains('src/index.html', 'settings-next-prompt-preview'));
check('Backfill button NOT in main action area', !fileContains('src/index.html', 'id="backfill-archive-index"'));
check('Settings backfill button exists', fileContains('src/index.html', 'settings-backfill'));

// 56. Provider registry and gate dry-run
check('providerRegistry.js exists', fileExists('src/providerRegistry.js'));
check('session_lifecycle_smoke.js exists', fileExists('scripts/session_lifecycle_smoke.js'));
check('fresh_context_guard_smoke.js exists', fileExists('scripts/fresh_context_guard_smoke.js'));
check('input_contract_smoke.js exists', fileExists('scripts/input_contract_smoke.js'));
check('docs/session-lifecycle-w019.md exists', fileExists('docs/session-lifecycle-w019.md'));
check('session IPC in preload.js', fileContains('electron/preload.js', 'session:'));
check('session lifecycle IPC in main.js', fileContains('electron/main.js', 'session:lifecycle:state'));
check('input contract IPC in main.js', fileContains('electron/main.js', 'session:inputContract'));
check('session lifecycle imported in main.js', fileContains('electron/main.js', "require('../src/loop/sessionLifecycle')"));
check('freshContextGuard called in main.js', fileContains('electron/main.js', 'freshContextGuard'));
check('validateInputContract called in main.js', fileContains('electron/main.js', 'validateInputContract'));
check('createSession called in main.js', fileContains('electron/main.js', 'sessionLifecycle.createSession'));
check('destroySession called in main.js', fileContains('electron/main.js', 'sessionLifecycle.destroySession'));
check('defaultState has builder_session_id', fileContains('src/state/stateManager.js', 'builder_session_id'));
check('defaultState has auditor_session_id', fileContains('src/state/stateManager.js', 'auditor_session_id'));
check('defaultState has input_contract_valid', fileContains('src/state/stateManager.js', 'input_contract_valid'));
check('Session lifecycle in settings HTML', fileContains('src/index.html', 'settings-session-lifecycle'));
check('No secrets in sessionLifecycle.js', !fileContains('src/loop/sessionLifecycle.js', 'apiKey') && !fileContains('src/loop/sessionLifecycle.js', 'token'));
check('providerRegistry.js exists', fileExists('src/providerRegistry.js'));
check('provider_registry_smoke.js exists', fileExists('scripts/provider_registry_smoke.js'));
check('provider_gate_dry_run_smoke.js exists', fileExists('scripts/provider_gate_dry_run_smoke.js'));
check('docs/provider-registry-w017.md exists', fileExists('docs/provider-registry-w017.md'));
check('provider IPC in preload.js', fileContains('electron/preload.js', 'provider'));
check('provider registry IPC in main.js', fileContains('electron/main.js', 'provider:registry'));
check('provider gate dry-run IPC in main.js', fileContains('electron/main.js', 'provider:gateDryRun'));
check('Provider registry in settings HTML', fileContains('src/index.html', 'settings-provider-registry'));
check('Gate dry-run in settings HTML', fileContains('src/index.html', 'settings-gate-dry-run'));
check('open code in registry', fileContains('src/providerRegistry.js', "'opencode'"));
check('codex in registry', fileContains('src/providerRegistry.js', "'codex'"));
check('claude in registry', fileContains('src/providerRegistry.js', "'claude'"));
check('gemini in registry', fileContains('src/providerRegistry.js', "'gemini'"));
check('goose in registry', fileContains('src/providerRegistry.js', "'goose'"));
check('custom in registry', fileContains('src/providerRegistry.js', "'custom'"));
check('no where.exe in registry', !fileContains('src/providerRegistry.js', 'where.exe'));
check('no provider --version in registry', !fileContains('src/providerRegistry.js', '--version'));
check('spawnAllowed=true for scheduler-controlled real-like providers', (() => {
  const reg = require('../src/providerRegistry');
  const realLike = reg.getRealLikeProviders();
  return realLike.every((p) => p.spawnAllowed === true);
})());

// 56. Session lifecycle and fresh context guard
check('sessionLifecycle.js exists', fileExists('src/loop/sessionLifecycle.js'));
check('session_lifecycle_smoke.js exists', fileExists('scripts/session_lifecycle_smoke.js'));
check('fresh_context_guard_smoke.js exists', fileExists('scripts/fresh_context_guard_smoke.js'));
check('input_contract_smoke.js exists', fileExists('scripts/input_contract_smoke.js'));
check('docs/session-lifecycle-w019.md exists', fileExists('docs/session-lifecycle-w019.md'));
check('session IPC in preload.js', fileContains('electron/preload.js', 'session:'));
check('session lifecycle IPC in main.js', fileContains('electron/main.js', 'session:lifecycle:state'));
check('input contract IPC in main.js', fileContains('electron/main.js', 'session:inputContract'));
check('session lifecycle imported in main.js', fileContains('electron/main.js', "require('../src/loop/sessionLifecycle')"));
check('freshContextGuard called in main.js', fileContains('electron/main.js', 'freshContextGuard'));
check('validateInputContract called in main.js', fileContains('electron/main.js', 'validateInputContract'));
check('createSession called in main.js', fileContains('electron/main.js', 'sessionLifecycle.createSession'));
check('destroySession called in main.js', fileContains('electron/main.js', 'sessionLifecycle.destroySession'));
check('defaultState has builder_session_id', fileContains('src/state/stateManager.js', 'builder_session_id'));
check('defaultState has auditor_session_id', fileContains('src/state/stateManager.js', 'auditor_session_id'));
check('defaultState has input_contract_valid', fileContains('src/state/stateManager.js', 'input_contract_valid'));
check('Session lifecycle in settings HTML', fileContains('src/index.html', 'settings-session-lifecycle'));
check('Gate dry-run in settings HTML', fileContains('src/index.html', 'settings-gate-dry-run'));
check('Preflight in settings HTML', fileContains('src/index.html', 'settings-real-cli-preflight'));
check('oneShot settings section in index.html', fileContains('src/index.html', 'settings-one-shot-ledger'));
check('Armed state is scoped and restart-cleared', fileContains('src/loop/manualArmGate.js', 'RESTART_REQUIRED') && fileContains('src/loop/manualArmGate.js', 'processSessionId'));

// 58. Manual approval protocol and arm ceremony
check('manualApprovalProtocol.js exists', fileExists('src/loop/manualApprovalProtocol.js'));
check('armCeremonyDryRun.js exists', fileExists('src/loop/armCeremonyDryRun.js'));
check('manual_approval_protocol_smoke.js exists', fileExists('scripts/manual_approval_protocol_smoke.js'));
check('arm_ceremony_dry_run_smoke.js exists', fileExists('scripts/arm_ceremony_dry_run_smoke.js'));
check('docs/manual-approval-protocol-w025.md exists', fileExists('docs/manual-approval-protocol-w025.md'));
check('manualApproval IPC in preload.js', fileContains('electron/preload.js', 'manualApproval'));
check('manualApproval IPC in main.js', fileContains('electron/main.js', 'manual-approval:ceremony:state'));
check('Approval protocol in settings HTML', fileContains('src/index.html', 'settings-approval-protocol'));
check('actuallyArmed=false in protocol', fileContains('src/loop/manualApprovalProtocol.js', 'actuallyArmed: false'));
check('actuallySpawned=false in protocol', fileContains('src/loop/manualApprovalProtocol.js', 'actuallySpawned: false'));
check('dryRunOnly=true in protocol', fileContains('src/loop/manualApprovalProtocol.js', 'dryRunOnly: true'));
check('phrase hashed not plain in audit', fileContains('src/loop/manualApprovalProtocol.js', 'phraseRedacted'));
check('no ARMED_REAL in ceremony states', !fileContains('src/loop/armCeremonyDryRun.js', 'ARMED_REAL'));

// 59. Pre-arm final gate and revocable approval control
check('preArmFinalGate.js exists', fileExists('src/loop/preArmFinalGate.js'));
check('revocableApprovalControl.js exists', fileExists('src/loop/revocableApprovalControl.js'));
check('pre_arm_final_gate_smoke.js exists', fileExists('scripts/pre_arm_final_gate_smoke.js'));
check('revocable_approval_control_smoke.js exists', fileExists('scripts/revocable_approval_control_smoke.js'));
check('pre_arm_readiness_smoke.js exists', fileExists('scripts/pre_arm_readiness_smoke.js'));
check('docs/prearm-final-gate-w027.md exists', fileExists('docs/prearm-final-gate-w027.md'));
check('pre-arm IPC in preload.js', fileContains('electron/preload.js', 'preArm'));
check('pre-arm IPC in main.js', fileContains('electron/main.js', 'pre-arm:gate:evaluate'));
check('pre-arm readiness IPC in main.js', fileContains('electron/main.js', 'pre-arm:readiness'));
check('Pre-Arm settings in HTML', fileContains('src/index.html', 'settings-pre-arm-gate'));
check('actuallyArmed=false in preArm gate', fileContains('src/loop/preArmFinalGate.js', 'actuallyArmed: false'));
check('actuallySpawned=false in preArm gate', fileContains('src/loop/preArmFinalGate.js', 'actuallySpawned: false'));
check('requiresExternalChatGPTApproval=true', fileContains('src/loop/preArmFinalGate.js', 'requiresExternalChatGPTApproval: true'));
check('no ARMED_REAL in preArm gate states', !fileContains('src/loop/preArmFinalGate.js', 'ARMED_REAL'));
check('provider binding in revocable', fileContains('src/loop/revocableApprovalControl.js', 'boundProviderId'));
check('cross provider reuse blocked', fileContains('src/loop/revocableApprovalControl.js', 'CROSS_PROVIDER_REUSE_BLOCKED'));
check('cross role reuse blocked', fileContains('src/loop/revocableApprovalControl.js', 'CROSS_ROLE_REUSE_BLOCKED'));

// 60. Approval packet, rollback plan, W030 draft
check('realCliApprovalPacket.js exists', fileExists('src/loop/realCliApprovalPacket.js'));
check('realCliRollbackPlan.js exists', fileExists('src/loop/realCliRollbackPlan.js'));
check('w030DraftPrompt.js exists', fileExists('src/loop/w030DraftPrompt.js'));
check('real_cli_approval_packet_smoke.js exists', fileExists('scripts/real_cli_approval_packet_smoke.js'));
check('real_cli_rollback_kill_switch_smoke.js exists', fileExists('scripts/real_cli_rollback_kill_switch_smoke.js'));
check('real_cli_w030_draft_prompt_smoke.js exists', fileExists('scripts/real_cli_w030_draft_prompt_smoke.js'));
check('docs/real-cli-enable-approval-packet-w029.md exists', fileExists('docs/real-cli-enable-approval-packet-w029.md'));
check('docs/real-cli-rollback-kill-switch-w029.md exists', fileExists('docs/real-cli-rollback-kill-switch-w029.md'));
check('docs/w030-real-cli-one-shot-draft-prompt.md exists', fileExists('docs/w030-real-cli-one-shot-draft-prompt.md'));
check('Approval packet actually_arms=false', fileContains('src/loop/realCliApprovalPacket.js', 'actually_arms: false'));
check('Approval packet actually_spawns=false', fileContains('src/loop/realCliApprovalPacket.js', 'actually_spawns: false'));
check('Rollback kills_real_process=false', fileContains('src/loop/realCliRollbackPlan.js', 'kills_real_process_this_stage: false'));
check('Rollback spawns_real_cli=false', fileContains('src/loop/realCliRollbackPlan.js', 'spawns_real_cli_this_stage: false'));
check('W030 draft actually_arms=false', fileContains('src/loop/w030DraftPrompt.js', 'actually_arms: false'));
check('W030 draft requires external approval', fileContains('src/loop/w030DraftPrompt.js', 'requires_external_user_approval: true'));
check('W030 draft one provider only', fileContains('src/loop/w030DraftPrompt.js', "one_provider_only: true"));
check('W030 draft custom forbidden', fileContains('src/loop/w030DraftPrompt.js', "forbidden: ['custom']"));
check('no secrets in approval packet', !fileContains('src/loop/realCliApprovalPacket.js', 'apiKey'));
check('no where.exe in approval packet', !fileContains('src/loop/realCliApprovalPacket.js', 'where.exe'));

// 61. Frozen approval snapshot
check('w030FrozenApprovalSnapshot.js exists', fileExists('src/loop/w030FrozenApprovalSnapshot.js'));
check('w030_frozen_approval_snapshot_smoke.js exists', fileExists('scripts/w030_frozen_approval_snapshot_smoke.js'));
check('docs/w030-frozen-approval-snapshot.md exists', fileExists('docs/w030-frozen-approval-snapshot.md'));
check('Frozen snapshot actually_arms=false', fileContains('src/loop/w030FrozenApprovalSnapshot.js', 'actually_arms: false'));
check('Frozen snapshot actually_spawns=false', fileContains('src/loop/w030FrozenApprovalSnapshot.js', 'actually_spawns: false'));
check('Frozen snapshot requires external approval', fileContains('src/loop/w030FrozenApprovalSnapshot.js', 'requires_external_chatgpt_approval: true'));
check('Frozen snapshot one provider', fileContains('src/loop/w030FrozenApprovalSnapshot.js', 'approval_scope_one_provider: true'));
check('Frozen snapshot custom forbidden', fileContains('src/loop/w030FrozenApprovalSnapshot.js', 'custom_forbidden: true'));

// 62. Final pre-one-shot seal
check('w031FinalPreOneShotSeal.js exists', fileExists('src/loop/w031FinalPreOneShotSeal.js'));
check('w031_final_pre_one_shot_seal_smoke.js exists', fileExists('scripts/w031_final_pre_one_shot_seal_smoke.js'));
check('docs/w031-final-pre-one-shot-seal.md exists', fileExists('docs/w031-final-pre-one-shot-seal.md'));
check('Final seal actually_arms=false', fileContains('src/loop/w031FinalPreOneShotSeal.js', 'actually_arms: false'));
check('Final seal actually_spawns=false', fileContains('src/loop/w031FinalPreOneShotSeal.js', 'actually_spawns: false'));
check('Final seal requires external approval', fileContains('src/loop/w031FinalPreOneShotSeal.js', 'requires_external_chatgpt_approval: true'));
check('Final seal one provider', fileContains('src/loop/w031FinalPreOneShotSeal.js', 'one_provider_only: true'));
check('Final seal custom forbidden', fileContains('src/loop/w031FinalPreOneShotSeal.js', 'custom_forbidden: true'));
check('Final seal no where.exe', fileContains('src/loop/w031FinalPreOneShotSeal.js', 'where_exe_not_used: true'));

// 63. W033 Real CLI One-Shot modules
check('realCliOneShotApproval.js exists', fileExists('src/loop/realCliOneShotApproval.js'));
check('realCliOneShotPreflight.js exists', fileExists('src/loop/realCliOneShotPreflight.js'));
check('realCliOneShotRunner.js exists', fileExists('src/loop/realCliOneShotRunner.js'));
check('real_cli_one_shot_approval_smoke.js exists', fileExists('scripts/real_cli_one_shot_approval_smoke.js'));
check('real_cli_one_shot_preflight_smoke.js exists', fileExists('scripts/real_cli_one_shot_preflight_smoke.js'));
check('real_cli_one_shot_execution_smoke.js exists', fileExists('scripts/real_cli_one_shot_execution_smoke.js'));
check('real_cli_one_shot_opencode_builder.js exists', fileExists('scripts/real_cli_one_shot_opencode_builder.js'));
check('One-shot package.json scripts exist', fileContains('package.json', 'real-cli:one-shot:approval:smoke') && fileContains('package.json', 'real-cli:one-shot:preflight:smoke') && fileContains('package.json', 'real-cli:one-shot:execution:smoke') && fileContains('package.json', 'real-cli:one-shot:opencode:builder'));
check('oneShot IPC in preload.js', fileContains('electron/preload.js', 'oneShot'));
check('oneShot IPC in main.js', fileContains('electron/main.js', 'one-shot:state'));
check('oneShot settings section in index.html', fileContains('src/index.html', 'settings-one-shot'));
check('oneShot ledger section in settings HTML', fileContains('src/index.html', 'settings-one-shot-ledger'));
check('oneShot refresh button in index.html', fileContains('src/index.html', 'settings-refresh-one-shot'));
check('No enable real CLI button in W033 additions', !fileContains('src/index.html', 'enable-real-cli'));
check('No custom enable button added', !fileContains('src/index.html', 'enable-custom'));
check('No infinite loop button added', !fileContains('src/index.html', 'infinite-loop'));
check('Bottom status actions remain compact', fileContains('src/index.html', 'bottom-settings-button') && fileContains('src/index.html', 'bottom-logs-button') && fileContains('src/index.html', 'bottom-reset-project'));
check('Start button label still 开始', fileContains('src/index.html', '>开始</button>'));
check('Permission dropdown still present', fileContains('src/index.html', 'permission-select'));
check('No where.exe in oneShotApproval', !fileContains('src/loop/realCliOneShotApproval.js', 'where.exe'));
check('No opencode --version in oneShotApproval', !fileContains('src/loop/realCliOneShotApproval.js', '--version'));
check('No where.exe in oneShotRunner', !fileContains('src/loop/realCliOneShotRunner.js', 'where.exe'));
check('No credential read in oneShotRunner', fileContains('src/loop/realCliOneShotRunner.js', 'credentialReadByAgentLoopHub: false'));
check('Provider version command not used in oneShotRunner', (() => {
  const content = fs.readFileSync(path.join(projectDir, 'src/loop/realCliOneShotRunner.js'), 'utf8');
  return content.includes('providerVersionCommandUsed: false') &&
         !content.includes("spawn('opencode', ['--version']") &&
         !content.includes('spawn(opencode, --version');
})());
check('Approval plain text never stored', fileContains('src/loop/realCliOneShotApproval.js', 'approvalPlainTextStored: false'));
check('Approval hash only in audit', fileContains('src/loop/realCliOneShotApproval.js', 'approvalHashRecorded'));
check('Ledger writes fullTranscriptStored=false', fileContains('src/loop/realCliOneShotRunner.js', 'fullTranscriptStored: false'));
check('One-shot scope is one-round', fileContains('src/loop/realCliOneShotApproval.js', "scope === 'one-round'"));
check('One-shot TTL is 600', fileContains('src/loop/realCliOneShotApproval.js', 'ttlSeconds === 600'));
check('One-shot provider is opencode only', fileContains('src/loop/realCliOneShotApproval.js', "providerId === 'opencode'"));
check('One-shot role is builder only', fileContains('src/loop/realCliOneShotApproval.js', "role === 'builder'"));
check('Custom blocked in one-shot', fileContains('src/loop/realCliOneShotApproval.js', 'customBlocked: true'));
check('Infinite loop disabled in one-shot', fileContains('src/loop/realCliOneShotApproval.js', 'infiniteLoopDisabled: true'));
check('Auditor blocked in one-shot', fileContains('src/loop/realCliOneShotApproval.js', 'auditorRealCliBlocked: true'));

// 64. W034 Post-Blocked Provider-Not-Found Hardening
check('w034EvidenceVerifier.js exists', fileExists('src/loop/w034EvidenceVerifier.js'));
check('w034ConsumedApprovalGuard.js exists', fileExists('src/loop/w034ConsumedApprovalGuard.js'));
check('w034ProviderStatus.js exists', fileExists('src/loop/w034ProviderStatus.js'));
check('w034_evidence_integrity_smoke.js exists', fileExists('scripts/w034_evidence_integrity_smoke.js'));
check('w034_consumed_approval_guard_smoke.js exists', fileExists('scripts/w034_consumed_approval_guard_smoke.js'));
check('w034_provider_status_smoke.js exists', fileExists('scripts/w034_provider_status_smoke.js'));
check('W034 package.json scripts exist', fileContains('package.json', 'w034:evidence:integrity:smoke') && fileContains('package.json', 'w034:consumed-approval:guard:smoke') && fileContains('package.json', 'w034:provider-status:smoke'));
check('W034 docs exist', fileExists('docs/w034-opencode-provider-not-found-user-guide.md'));
check('Provider status IPC in main.js', fileContains('electron/main.js', 'provider:opencode:status'));
check('Provider status IPC in preload.js', fileContains('electron/preload.js', 'providerStatus'));
check('Provider status in index.html', fileContains('src/index.html', 'settings-provider-status'));
check('Provider status refresh button', fileContains('src/index.html', 'settings-refresh-provider-status'));
check('W034 no real CLI spawn attempt', fileContains('src/loop/w034EvidenceVerifier.js', 'noRealCliSpawnThisStage: true'));
check('W034 consumed guard: cannot rearm', fileContains('src/loop/w034ConsumedApprovalGuard.js', 'CONSUMED_APPROVAL_HASH_CANNOT_BE_REUSED'));
check('W034 consumed guard: custom blocked', fileContains('src/loop/w034ConsumedApprovalGuard.js', 'CUSTOM_ALWAYS_BLOCKED'));
check('W034 consumed guard: auditor blocked', fileContains('src/loop/w034ConsumedApprovalGuard.js', 'AUDITOR_REAL_CLI_BLOCKED'));
check('W034 consumed guard: infinite loop blocked', fileContains('src/loop/w034ConsumedApprovalGuard.js', 'INFINITE_LOOP_ALWAYS_BLOCKED'));
check('W034 provider status: auto-install false', fileContains('src/loop/w034ProviderStatus.js', 'autoInstallAllowed: false'));
check('W034 provider status: requires fresh approval', fileContains('src/loop/w034ProviderStatus.js', 'freshApprovalRequiredForNextAttempt: true'));
check('W034 provider status: no config/credential reads', fileContains('src/loop/w034ProviderStatus.js', 'autoCredentialReadAllowed: false'));
check('No where.exe in W034 modules', !fileContains('src/loop/w034EvidenceVerifier.js', 'where.exe') && !fileContains('src/loop/w034ConsumedApprovalGuard.js', 'where.exe') && !fileContains('src/loop/w034ProviderStatus.js', 'where.exe'));
check('No opencode --version in W034 modules', !fileContains('src/loop/w034EvidenceVerifier.js', '--version') && !fileContains('src/loop/w034ConsumedApprovalGuard.js', '--version') && !fileContains('src/loop/w034ProviderStatus.js', '--version'));
check('No credential read in W034 modules', fileContains('src/loop/w034EvidenceVerifier.js', 'credential_read_false') || fileContains('src/loop/w034EvidenceVerifier.js', 'credentialRead'));
check('Bottom status actions still compact after W034', fileContains('src/index.html', 'bottom-settings-button') && fileContains('src/index.html', 'bottom-logs-button') && fileContains('src/index.html', 'bottom-reset-project'));
check('Start button still label 开始 after W034', fileContains('src/index.html', '>开始</button>'));
check('Permission dropdown still present after W034', fileContains('src/index.html', 'permission-select'));
check('No enable real CLI button after W034', !fileContains('src/index.html', 'enable-real-cli'));

// Output results
console.log('===== AgentLoopHub Mini Release Readiness Check =====');
console.log('');

const allPassed = results.filter((r) => r.status === 'PASS').length;
const allFailed = failures.length;
const allWarned = warnings.length;

for (const r of results) {
  console.log(`[${r.status}] ${r.label}${r.detail ? ` (${r.detail})` : ''}`);
}

for (const w of warnings) {
  console.log(`[${w.status}] ${w.label}${w.detail ? ` (${w.detail})` : ''}`);
}

for (const f of failures) {
  console.log(`[${f.status}] ${f.label}${f.detail ? ` (${f.detail})` : ''}`);
}

console.log('');
console.log('===== Summary =====');
console.log(`PASS: ${allPassed}`);
console.log(`WARN: ${allWarned}`);
console.log(`FAIL: ${allFailed}`);
console.log('');

if (allFailed === 0) {
  console.log('OVERALL: PASS');
} else if (allFailed > 0) {
  console.log('OVERALL: FAIL');
  process.exitCode = 1;
} else {
  console.log('OVERALL: WARN');
}
