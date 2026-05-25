var fs = require('fs');
var path = require('path');
var providerDoctor = require('./providerDoctor');

function nowIso() { return new Date().toISOString(); }

function discoverAllCli(workspaceDir) {
  var registry = providerDoctor.discoverAllProviders(workspaceDir || path.join(process.cwd(), 'workspace'));
  var results = {};
  Object.keys(registry.providers || {}).forEach(function(name) {
    var p = registry.providers[name];
    results[name] = {
      name: p.providerId || name,
      displayName: p.displayName || name,
      found: Boolean(p.commandPath || p.providerId === 'mock'),
      resolvedPath: p.commandPath || '',
      version: p.version || '',
      launchable: Boolean(p.commandPath),
      commandKind: p.commandKind || '',
      automationMode: name === 'opencode' ? 'tui_prompt' : (p.supportsPromptMode ? 'real_prompt_invocation' : 'none'),
      status: p.status,
      supportsPromptMode: Boolean(p.supportsPromptMode),
      manualSessionCopyRequired: false,
      perRoundHumanApprovalRequired: false,
      noGlobalPathModified: true,
      noInstallAttempted: true,
      noCredentialsStored: true,
      checkedAt: p.checkedAt || nowIso()
    };
  });

  return results;
}

function runFirstRunCheck(workspaceDir) {
  var wsDir = workspaceDir || path.join(process.cwd(), 'workspace');
  fs.mkdirSync(wsDir, { recursive: true });

  var providerRegPath = path.join(wsDir, 'provider_registry.json');
  var registryExists = fs.existsSync(providerRegPath);

  var cliResults = discoverAllCli(wsDir);

  var registry = { providers: {}, noCredentialsStored: true, firstRunAt: nowIso(), projectDir: process.cwd() };

  for (var name in cliResults) {
    var r = cliResults[name];
    registry.providers[name] = {
      installed: r.found, resolvedPath: r.resolvedPath,
      version: r.version, launchable: r.launchable,
      automationMode: r.automationMode, status: r.status,
      commandPath: r.resolvedPath,
      providerId: r.name,
      supportsPromptMode: r.supportsPromptMode,
      manualSessionCopyRequired: r.manualSessionCopyRequired,
      perRoundHumanApprovalRequired: r.perRoundHumanApprovalRequired,
      noGlobalPathModified: r.noGlobalPathModified,
      noInstallAttempted: r.noInstallAttempted,
      noCredentialsStored: r.noCredentialsStored,
      checkedAt: r.checkedAt
    };
  }

  providerDoctor.writeRegistry(registry, wsDir);

  var logPath = path.join(wsDir, 'first_run', 'first_run_check.json');
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.writeFileSync(logPath, JSON.stringify({
    firstRunAt: nowIso(), registryExisted: registryExists,
    registryCreated: !registryExists, cliCheckResults: cliResults,
    noGlobalPathModified: true, noInstallAttempted: true,
    noCredentialsStored: true, noAutoModelSwitch: true
  }, null, 2), 'utf8');

  return { registryExists, registryCreated: !registryExists, cliResults, logPath, registryPath: providerRegPath };
}

module.exports = { discoverAllCli, runFirstRunCheck, nowIso };
