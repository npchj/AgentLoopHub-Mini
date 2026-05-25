const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }

function generateDraftPrompt(workspaceDir) {
  const draft = {
    generated_at: nowIso(),
    stage: 'W029 - DRAFT ONLY - NOT FOR EXECUTION',
    w030_prerequisites: [
      'External ChatGPT review layer user MUST explicitly approve.',
      'One provider only.',
      'One role only.',
      'One round only.',
      'TTL must be set (max 10 minutes recommended).',
      'Custom provider remains FORBIDDEN.',
      'Infinite loop remains FORBIDDEN.',
      'Reading/modifying global CLI config is FORBIDDEN unless explicitly approved.',
      'where.exe / provider --version are FORBIDDEN unless explicitly approved.',
      'Preflight must pass before any spawn.',
      'Fresh session must be created per round.',
      'Full audit must be written.',
      'Approval must be revocable.',
      'Session must be destroyed after round completion.',
      'Full CHATGPT_REVIEW_PACKET must be output.',
      'W030 does NOT default to real execution; requires external approval.'
    ],
    provider_constraints: {
      one_provider_only: true,
      recommended: 'opencode (not executed)',
      allowed: ['opencode', 'codex', 'claude', 'gemini', 'goose'],
      forbidden: ['custom']
    },
    role_constraints: {
      one_role_only: true,
      allowed: ['builder', 'auditor']
    },
    round_constraints: {
      one_round_only: true,
      ttl_required: true,
      ttl_max_minutes: 10
    },
    forbidden_actions: [
      'custom provider spawn',
      'infinite loop',
      'global CLI config read (unless explicitly approved)',
      'global CLI config modify',
      'where.exe for binary detection (unless explicitly approved)',
      'provider --version probe (unless explicitly approved)',
      'credential read (API keys, tokens, cookies)',
      'PATH modification',
      'registry modification',
      'shell profile modification',
      'session reuse between rounds',
      'full history injection into context',
      'archive full text injection',
      'logs full text injection',
      'terminal transcript injection',
      'npm audit fix --force',
      'dependency version changes',
      'package upload or publish',
      'CSP disable',
      'webSecurity disable',
      'nodeIntegration enable',
      'contextIsolation disable',
      'remote CDN addition'
    ],
    required_outputs: [
      'CHATGPT_REVIEW_PACKET',
      'NEXT_CONVERSATION_COMPRESSED_MEMORY_PACKAGE',
      'HANDOFF_PACKET',
      'CURRENT_CONVERSATION_HANDOFF_PACKET'
    ],
    actually_arms: false,
    actually_spawns: false,
    draft_only: true,
    requires_external_user_approval: true,
    no_default_binary_detection: true,
    no_default_global_config_read: true,
    no_default_spawn_without_approval: true
  };

  if (workspaceDir) {
    const logDir = path.join(workspaceDir, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const jsonPath = path.join(workspaceDir, 'w030_draft_prompt.json');
    fs.writeFileSync(jsonPath, JSON.stringify(draft, null, 2), 'utf8');

    const mdPath = path.join(workspaceDir, 'w030_draft_prompt.md');
    const rows = [
      '# W030 Real CLI One-Shot Draft Prompt',
      `Generated: ${draft.generated_at}`,
      '**DRAFT ONLY - NOT FOR EXECUTION**',
      '',
      '## Prerequisites', ...draft.w030_prerequisites.map(p => `- ${p}`),
      '## Provider Constraints',
      `- One provider only: ${draft.provider_constraints.one_provider_only}`,
      `- Allowed: ${draft.provider_constraints.allowed.join(', ')}`,
      `- Forbidden: ${draft.provider_constraints.forbidden.join(', ')}`,
      '## Forbidden Actions', ...draft.forbidden_actions.map(f => `- ${f}`),
      '## W030 does NOT execute real CLI without explicit external approval.',
      `requires_external_user_approval: ${draft.requires_external_user_approval}`
    ].join('\n');
    fs.writeFileSync(mdPath, rows, 'utf8');
  }

  return draft;
}

module.exports = { generateDraftPrompt };
