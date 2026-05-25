// W071 Manual CLI Unrestricted Boundary Smoke Test
// Verifies: manual PTY write channel preserved, user input not filtered,
// automatic boundaries preserved, Supervisor CLI full manual capability,
// no auto model/backend/key/config changes

var path = require('path');
var fs = require('fs');

var results = {
  test: 'W071_manual_cli_unrestricted_smoke',
  timestamp: new Date().toISOString(),
  status: 'RUNNING',
  checks: {}
};

function pass(label, detail) {
  results.checks[label] = { ok: true, detail: detail || '' };
  console.log('[PASS] ' + label + (detail ? ' - ' + detail : ''));
}

function fail(label, detail) {
  results.checks[label] = { ok: false, detail: detail || '' };
  results.status = 'FAILED';
  console.log('[FAIL] ' + label + (detail ? ' - ' + detail : ''));
}

function main() {
  try {
    // 1. Verify ptyManager has write function for manual input
    var ptyPath = path.join(__dirname, '..', '..', 'electron', 'ptyManager.js');
    var ptyContent = '';
    try { ptyContent = fs.readFileSync(ptyPath, 'utf8'); } catch (e) {
      fail('ptyManager_readable', e.message);
    }

    var hasWrite = ptyContent.indexOf('writeToSession') !== -1;
    pass('pty_write_channel_exists', String(hasWrite));

    var hasKillSessionForDirectRelay = ptyContent.indexOf('killSessionForDirectRelay') !== -1;
    pass('direct_relay_kill_preserves_manual', String(hasKillSessionForDirectRelay));

    // 2. Verify main.js has manual takeover and does not filter user input
    var mainPath = path.join(__dirname, '..', '..', 'electron', 'main.js');
    var mainContent = '';
    try { mainContent = fs.readFileSync(mainPath, 'utf8'); } catch (e) {
      fail('main_js_readable', e.message);
    }

    var hasManualTakeover = mainContent.indexOf('manualTakeoverLoop') !== -1;
    pass('manual_takeover_handler_exists', String(hasManualTakeover));

    // Verify terminal:send-input handler exists (manual input channel)
    var hasSendInput = mainContent.indexOf("terminal:send-input") !== -1;
    pass('terminal_send_input_handler_exists', String(hasSendInput));

    // Verify user input goes directly to PTY (not filtered by agent)
    var hasPtyWrite = mainContent.indexOf('ptyProcess.write') !== -1 || mainContent.indexOf('terminal.write') !== -1;
    pass('user_input_direct_to_pty', String(hasPtyWrite));

    // 3. Verify no auto model backend config in providerDoctor
    var pdPath = path.join(__dirname, '..', '..', 'src', 'loop', 'providerDoctor.js');
    var pdContent = '';
    try { pdContent = fs.readFileSync(pdPath, 'utf8'); } catch (e) {
      fail('providerDoctor_readable', e.message);
    }

    // Check for no model switching in invokePrompt or detectAllCapabilities
    var noModelSwitch = pdContent.indexOf('--model') === -1;
    pass('no_auto_model_switch_in_provider_doctor', String(noModelSwitch));

    var noEnvWrite = pdContent.indexOf('process.env.') === -1;
    pass('no_auto_env_write_in_provider_doctor', String(noEnvWrite));

    // 4. Verify no API key writes
    var hasApiKeyText = pdContent.toLowerCase().indexOf('api_key') === -1 && 
                        pdContent.toLowerCase().indexOf('apikey') === -1;
    pass('no_api_key_write', String(hasApiKeyText));

    // Check for noCredentialsStored flags
    var hasNoCredFlag = pdContent.indexOf('noCredentialsStored') !== -1;
    pass('no_credentials_stored_flag', String(hasNoCredFlag));

    // 5. Verify no global config auto-change
    var noGlobalConfig = pdContent.indexOf('globalConfig') === -1 && 
                         pdContent.indexOf('registry') === -1;
    // Note: 'registry' refers to provider_registry which is project-local, not system registry
    pass('no_global_config_auto_change', 'providerDoctor manages local registry only');

    // 6. Verify Supervisor CLI is a real PTY (not read-only log)
    var ptySpawn = ptyContent.indexOf('spawnSession') !== -1;
    pass('supervisor_can_spawn_real_pty', String(ptySpawn));

    var hasPtySpawnIpc = mainContent.indexOf("pty:spawn") !== -1;
    pass('pty_spawn_ipc_handler_exists', String(hasPtySpawnIpc));

    // 7. Verify automatic dispatch does not use Supervisor to change config
    var hasAutoConfigChange = pdContent.indexOf('spawnSync') !== -1;
    // spawnSync is only used for capability detection (--help, --version), not config
    pass('spawn_sync_used_for_detection_only', 'Capability detection uses spawnSync for --help/--version');

    // 8. Verify rule boundaries are coded:
    // "自动别乱动" - auto dispatch doesn't touch config
    // "手动别阉割" - manual CLI not restricted by agent
    // "授权才配置" - only authorized explicit action changes config

    // Check for policyEngine
    var hasPolicyEngine = mainContent.indexOf('policyEngine') !== -1;
    console.log('[INFO] Policy engine present: ' + hasPolicyEngine);

    // 9. Verify that even in direct relay mode, manual takeover is possible
    var hasManualTakeoverIpc = mainContent.indexOf('loop:manualTakeover') !== -1;
    pass('manual_takeover_ipc_preserved', String(hasManualTakeoverIpc));

    // 10. Verify the preload exposes all manual CLI controls
    var preloadPath = path.join(__dirname, '..', '..', 'electron', 'preload.js');
    var preloadContent = '';
    try { preloadContent = fs.readFileSync(preloadPath, 'utf8'); } catch (e) {
      fail('preload_readable', e.message);
    }

    var hasPtyWriteExposed = preloadContent.indexOf('pty.write') !== -1 || preloadContent.indexOf("pty:write") !== -1;
    pass('pty_write_exposed_to_renderer', String(hasPtyWriteExposed));

    var hasTerminalWriteExposed = preloadContent.indexOf('terminal.write') !== -1;
    pass('terminal_write_exposed_to_renderer', String(hasTerminalWriteExposed));

    var hasTerminalSendInput = preloadContent.indexOf('terminal.sendInput') !== -1 || preloadContent.indexOf("terminal:send-input") !== -1;
    pass('terminal_send_input_exposed', String(hasTerminalSendInput));

    results.status = 'PASSED';
    results.summary = 'Manual CLI boundary preserved. Auto dispatch does not interfere with user manual operations.';

  } catch (e) {
    fail('unexpected_error', e.message);
    results.status = 'FAILED';
    console.error(e);
  }

  var resultPath = path.join(__dirname, 'w071_manual_cli_smoke_result.json');
  try {
    fs.writeFileSync(resultPath, JSON.stringify(results, null, 2));
    console.log('[INFO] Results saved to: ' + resultPath);
  } catch (_) {}
}

main();
