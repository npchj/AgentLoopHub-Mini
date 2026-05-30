const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('agentLoopHub', {
  terminal: {
    start: (role, command) => ipcRenderer.invoke('terminal:start', role, command),
    stop: (role) => ipcRenderer.invoke('terminal:stop', role),
    write: (role, input) => ipcRenderer.invoke('terminal:write', role, input),
    sendInput: (role, text) => ipcRenderer.invoke('terminal:send-input', role, text),
    clear: (role) => ipcRenderer.invoke('terminal:clear', role),
    clearAll: () => ipcRenderer.invoke('terminal:clear-all'),
    getStatus: (role) => ipcRenderer.invoke('terminal:get-status', role),
    resetProject: () => ipcRenderer.invoke('terminal:reset-project'),
    onData: (callback) => {
      const listener = (_event, role, data) => callback(role, data);
      ipcRenderer.on('terminal:data', listener);
      return () => ipcRenderer.removeListener('terminal:data', listener);
    }
  },
  pty: {
    spawn: (role) => ipcRenderer.invoke('pty:spawn', role),
    kill: (role) => ipcRenderer.invoke('pty:kill', role),
    write: (role, data) => ipcRenderer.invoke('pty:write', role, data),
    resize: (role, cols, rows) => ipcRenderer.invoke('pty:resize', role, cols, rows),
    restart: (role) => ipcRenderer.invoke('pty:restart', role),
    getAll: () => ipcRenderer.invoke('pty:getAll'),
    detectCli: (providerId) => ipcRenderer.invoke('pty:detectCli', providerId),
    sendPrompt: (role, promptText, options) => ipcRenderer.invoke('pty:sendPrompt', role, promptText, options),
    waitOutput: (role, matcher, timeoutMs) => ipcRenderer.invoke('pty:waitOutput', role, matcher, timeoutMs),
    getOutputBuffer: (role) => ipcRenderer.invoke('pty:getOutputBuffer', role),
    resetOutputBuffer: (role) => ipcRenderer.invoke('pty:resetOutputBuffer', role),
    watchdogCheck: (role) => ipcRenderer.invoke('pty:watchdogCheck', role),
    watchdogRecover: (role, promptText) => ipcRenderer.invoke('pty:watchdogRecover', role, promptText),
    watchdogState: (role) => ipcRenderer.invoke('pty:watchdogState', role),
    watchdogReset: (role) => ipcRenderer.invoke('pty:watchdogReset', role),
    onData: (callback) => {
      const listener = (_event, role, data) => callback(role, data);
      ipcRenderer.on('pty:data', listener);
      return () => ipcRenderer.removeListener('pty:data', listener);
    },
    onExit: (callback) => {
      const listener = (_event, role, info) => callback(role, info);
      ipcRenderer.on('pty:exit', listener);
      return () => ipcRenderer.removeListener('pty:exit', listener);
    }
  },
  state: {
    read: () => ipcRenderer.invoke('state:read'),
    write: (nextState) => ipcRenderer.invoke('state:write', nextState)
  },
  loop: {
    start: (options) => ipcRenderer.invoke('loop:start', options),
    runOneRound: (options) => ipcRenderer.invoke('loop:runOneRound', options),
    pause: (options) => ipcRenderer.invoke('loop:pause', options),
    resume: (options) => ipcRenderer.invoke('loop:resume', options),
    stop: (options) => ipcRenderer.invoke('loop:stop', options),
    manualTakeover: (options) => ipcRenderer.invoke('loop:manualTakeover', options)
  },
  workspace: {
    readFile: (filePath) => ipcRenderer.invoke('workspace:readFile', filePath),
    writeFile: (filePath, content) => ipcRenderer.invoke('workspace:writeFile', filePath, content),
    getReviewStatus: () => ipcRenderer.invoke('workspace:getReviewStatus'),
    markNextPromptReviewed: () => ipcRenderer.invoke('workspace:markNextPromptReviewed'),
    clearNextPromptReviewed: () => ipcRenderer.invoke('workspace:clearNextPromptReviewed')
  },
  archive: {
    backfillIndex: () => ipcRenderer.invoke('archive:backfillIndex')
  },
  providerGate: {
    evaluate: (options) => ipcRenderer.invoke('providerGate:evaluate', options)
  },
  blocked: {
    getState: () => ipcRenderer.invoke('blocked:getState'),
    resolveAction: (action, note) => ipcRenderer.invoke('blocked:resolveAction', action, note),
    getHistory: () => ipcRenderer.invoke('blocked:getHistory')
  },
  provider: {
    registry: () => ipcRenderer.invoke('provider:registry'),
    gateDryRun: (context) => ipcRenderer.invoke('provider:gateDryRun', context)
  },
  providers: {
    list: () => ipcRenderer.invoke('providers:list'),
    refresh: () => ipcRenderer.invoke('providers:refresh'),
    capabilities: () => ipcRenderer.invoke('providers:capabilities'),
    getRegistry: () => ipcRenderer.invoke('providers:get-registry')
  },
  session: {
    lifecycleState: () => ipcRenderer.invoke('session:lifecycle:state'),
    inputContract: () => ipcRenderer.invoke('session:inputContract')
  },
  realCli: {
    armState: (params) => ipcRenderer.invoke('realCli:arm:state', params),
    arm: (params) => ipcRenderer.invoke('realCli:arm:create', params),
    revoke: (params) => ipcRenderer.invoke('realCli:arm:revoke', params),
    contracts: () => ipcRenderer.invoke('realCli:contract:all'),
    preflightDryRun: () => ipcRenderer.invoke('realCli:preflight:dryRun')
  },
  manualApproval: {
    ceremonyState: () => ipcRenderer.invoke('manual-approval:ceremony:state'),
    simulate: (params) => ipcRenderer.invoke('manual-approval:simulate', params)
  },
  preArm: {
    gateEvaluate: (params) => ipcRenderer.invoke('pre-arm:gate:evaluate', params),
    readiness: () => ipcRenderer.invoke('pre-arm:readiness')
  },
  oneShot: {
    state: () => ipcRenderer.invoke('one-shot:state')
  },
  providerStatus: {
    opencode: () => ipcRenderer.invoke('provider:opencode:status')
  },
  providerSelfCheck: {
    resolveAll: () => ipcRenderer.invoke('provider:resolve:all'),
    launchStrategy: (provider) => ipcRenderer.invoke('provider:launch:strategy', { provider })
  },
  projectDir: {
    select: () => ipcRenderer.invoke('dialog:selectProjectDir')
  },
  w050: {
    approval: {
      create: (providedHash) => ipcRenderer.invoke('w050:approval:create', providedHash),
      validate: () => ipcRenderer.invoke('w050:approval:validate'),
      state: () => ipcRenderer.invoke('w050:approval:state')
    },
    oneRound: {
      run: () => ipcRenderer.invoke('w050:oneRound:run')
    },
    process: {
      state: () => ipcRenderer.invoke('w050:process:state'),
      stop: () => ipcRenderer.invoke('w050:process:stop')
    }
  },
  providerDoctor: {
    discover: (providerName) => ipcRenderer.invoke('providerDoctor:discover', providerName),
    discoverAll: () => ipcRenderer.invoke('providerDoctor:discoverAll'),
    registry: {
      read: () => ipcRenderer.invoke('providerDoctor:registry:read'),
      write: (registry) => ipcRenderer.invoke('providerDoctor:registry:write', registry),
      clearProvider: (providerName) => ipcRenderer.invoke('providerDoctor:registry:clearProvider', providerName)
    },
    initSession: (providerName) => ipcRenderer.invoke('providerDoctor:initSession', providerName),
    verifyReadiness: (providerName) => ipcRenderer.invoke('providerDoctor:verifyReadiness', providerName)
  },
  policyEngine: {
    state: () => ipcRenderer.invoke('policyEngine:state'),
    evaluate: (actionId, context) => ipcRenderer.invoke('policyEngine:evaluate', actionId, context)
  },
  w051: {
    checkpoint: {
      read: () => ipcRenderer.invoke('w051:checkpoint:read'),
      write: (cp) => ipcRenderer.invoke('w051:checkpoint:write', cp),
      markCompleted: (role, sentinel, evidence) => ipcRenderer.invoke('w051:checkpoint:markCompleted', role, sentinel, evidence)
    },
    supervisor: {
      decide: () => ipcRenderer.invoke('w051:supervisor:decide')
    }
  },
  role: {
    connect: (role, options) => ipcRenderer.invoke('role:connect', role, options),
    disconnect: (role) => ipcRenderer.invoke('role:disconnect', role),
    getStatus: (role) => ipcRenderer.invoke('role:get-status', role)
  },
  supervisor: {
    setMonitorInterval: (minutes) => ipcRenderer.invoke('supervisor:set-monitor-interval', minutes),
    getMonitorInterval: () => ipcRenderer.invoke('supervisor:get-monitor-interval'),
    // W081: Supervisor-as-Agent mode
    init: (options) => ipcRenderer.invoke('supervisor:init', options),
    startRun: (options) => ipcRenderer.invoke('supervisor:start-run', options),
    stopRun: (reason) => ipcRenderer.invoke('supervisor:stop-run', reason),
    dispatchWorker: (options) => ipcRenderer.invoke('supervisor:dispatch-worker', options),
    dispatchReviewer: (options) => ipcRenderer.invoke('supervisor:dispatch-reviewer', options),
    writeDecision: (decision) => ipcRenderer.invoke('supervisor:write-decision', decision),
    requestHandoff: (reason) => ipcRenderer.invoke('supervisor:request-handoff', reason),
    acknowledgeTakeover: (ack) => ipcRenderer.invoke('supervisor:acknowledge-takeover', ack),
    getState: () => ipcRenderer.invoke('supervisor:get-state'),
    getMode: () => ipcRenderer.invoke('supervisor:get-mode'),
    setMode: (mode) => ipcRenderer.invoke('supervisor:set-mode', mode),
    // Cleanup
    cleanupPreview: (options) => ipcRenderer.invoke('cleanup:preview', options),
    cleanupApply: (options) => ipcRenderer.invoke('cleanup:apply', options),
    cleanupGetManifest: () => ipcRenderer.invoke('cleanup:get-manifest')
  },
  logs: {
    list: () => ipcRenderer.invoke('logs:list'),
    openDir: () => ipcRenderer.invoke('logs:open-dir')
  },
  uiEvents: {
    log: (entry) => ipcRenderer.invoke('uiEvents:log', entry),
    getAll: (filter) => ipcRenderer.invoke('uiEvents:getAll', filter),
    getCounts: () => ipcRenderer.invoke('uiEvents:getCounts'),
    clear: () => ipcRenderer.invoke('uiEvents:clear')
  },
  slot: {
    onStatus: (callback) => {
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('slot:status', listener);
      return () => ipcRenderer.removeListener('slot:status', listener);
    }
  },
  renderer: {
    logInit: (entry) => ipcRenderer.invoke('renderer:log-init', entry)
  },
  // W081: Generic event listener for main->renderer events
  on: (channel, callback) => {
    const listener = (_event, ...args) => callback(...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  }
});
