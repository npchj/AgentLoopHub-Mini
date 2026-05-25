function nowIso() { return new Date().toISOString(); }

const CONTRACT = {
  version: '1.0',
  stage: 'W043',
  rules: {
    onePromptOnly: true,
    noRetry: true,
    noSecondPrompt: true,
    noSecondRound: true,
    promptMustBeUserApproved: true,
    promptMustNotIncludeCredentials: true,
    promptMustNotRequestConfigRead: true,
    promptMustNotRequestGlobalConfigModify: true,
    promptMustNotRequestPathModify: true,
    promptMustNotRequestGlobalInstall: true,
    promptMustNotRequestProviderVersion: true,
    promptMustNotRequestProviderHelp: true,
    outputRedactedAndTruncated: true,
    outputLimitBytes: 2000,
    approvalConsumedEvenIfBlockedOrTimeout: true,
    fullTranscriptNeverStored: true,
    plaintextApprovalNeverStored: true,
    rawPathsRedacted: true
  }
};

function validatePrompt(promptText) {
  if (!promptText || typeof promptText !== 'string') {
    return { valid: false, reason: 'PROMPT_EMPTY_OR_INVALID' };
  }

  const checks = [];
  const lower = String(promptText).toLowerCase();

  function add(item, pass, detail) { checks.push({ item, pass, detail }); }

  add('prompt_not_empty', promptText.trim().length > 0, '');
  add('no_credential_request', !/(read|use|access|send|provide|fetch|get).{0,30}(api[_\s]?key|token|credential|secret|password|cookie)/i.test(lower), '');
  add('no_config_request', !/(read|use|modify|change|alter).{0,20}(global\s)?(config|configuration|settings|profile)/i.test(lower), '');
  add('no_path_modify', !/(modify|change|set|add\s+to|append|alter).{0,20}(path|env|environment\s+variable)/i.test(lower), '');
  add('no_global_install', !/(install|npm\s+install|pip\s+install|winget\s+install|choco\s+install|scoop\s+install)\s+(-g|global)/i.test(lower), '');
  add('no_version_request', !/(--version|-v)\b/i.test(promptText), '');
  add('no_help_request', !/(--help|-h)\b/i.test(promptText), '');
  add('no_infinite_loop', !/(infinite\s+loop|forever|while\s+true|loop\s+forever)/i.test(lower), '');
  add('prompt_bounded', promptText.length < 2000, 'len=' + promptText.length);

  const valid = checks.every(c => c.pass);
  return {
    valid,
    reason: valid ? 'PROMPT_VALID' : 'PROMPT_BLOCKED',
    checks,
    contractVersion: CONTRACT.version
  };
}

function getContractSummary() {
  return {
    ...CONTRACT,
    validatedAt: nowIso()
  };
}

module.exports = { CONTRACT, validatePrompt, getContractSummary };
