const fs = require('fs');
const path = require('path');

function nowIso() { return new Date().toISOString(); }
const hashPhrase = (() => { try { return require('./manualApprovalProtocol').hashPhrase; } catch (_) { return (p) => p.slice(0, 8); } })();

function generateApprovalPacket(workspaceDir) {
  const approvalTemplate = 'I-EXPLICITLY-APPROVE-AGENTLOOP-MINI-TO-SPAWN-ONE-REAL-CLI-ROUND:[PROVIDER]:ROLE-[ROLE]:SCOPE-ONE-ROUND:TTL-[N]MINUTES:NO-CUSTOM:NO-INFINITE-LOOP:NO-CREDENTIAL-READ:NO-GLOBAL-CONFIG-MODIFY';
  const packet = {
    generated_at: nowIso(),
    stage: 'W029 - PREPARATION ONLY - NO REAL CLI SPAWN',
    current_state: {
      real_cli_integration_enabled: false,
      manual_arm_gate: 'DISARMED',
      pre_arm_final_gate: 'dry-run only',
      actually_armed: false,
      actually_spawned: false,
      actually_enabled_real_cli: false
    },
    available_providers: ['opencode', 'codex', 'claude', 'gemini', 'goose'],
    blocked_providers: ['custom'],
    available_roles: ['builder', 'auditor'],
    recommended_first_trial: {
      provider: 'opencode (suggested, not executed)',
      role: 'builder',
      scope: 'one_round',
      ttl_minutes: 10,
      note: 'This is a recommendation only. No CLI will be spawned in this stage.'
    },
    exact_approval_phrase_template: approvalTemplate,
    approval_phrase_redacted: hashPhrase(approvalTemplate),
    required_declarations: [
      'Current stage (W029) does NOT execute real CLI.',
      'Next stage (W030) still requires external ChatGPT review layer confirmation.',
      'Approval cannot be reused after consumption.',
      'Approval is invalid after expiry.',
      'User may revoke approval at any time.',
      'Custom provider remains blocked in all circumstances.',
      'Infinite loop remains disabled in all circumstances.'
    ],
    risks: [
      'Real CLI may read its own default configuration.',
      'Real CLI may access network.',
      'Real CLI may produce local logs.',
      'Real CLI may consume quota/credits.',
      'Real CLI may fail due to missing authentication.',
      'Real CLI output may be unstable/non-deterministic.'
    ],
    controls: [
      'one-shot execution only',
      'TTL-limited approval',
      'fresh session each round',
      'no context reuse between rounds',
      'input contract enforcement',
      'provider gate enforcement',
      'manual approval protocol',
      'pre-arm final gate',
      'kill switch available',
      'full audit trail',
      'custom provider blocked',
      'infinite loop blocked'
    ],
    actually_arms: false,
    actually_spawns: false,
    audit_written: false
  };

  if (workspaceDir) {
    const logDir = path.join(workspaceDir, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const jsonPath = path.join(workspaceDir, 'approval_packet.json');
    fs.writeFileSync(jsonPath, JSON.stringify(packet, null, 2), 'utf8');

    const mdPath = path.join(workspaceDir, 'approval_packet.md');
    const rows = [
      '# Real CLI Enablement Approval Packet',
      `Generated: ${packet.generated_at}`,
      '**WARNING: W029 is preparation only. No real CLI is spawned.**',
      '',
      '## Current State',
      `- real_cli_integration_enabled: ${packet.current_state.real_cli_integration_enabled}`,
      `- Manual Arm Gate: ${packet.current_state.manual_arm_gate}`,
      `- actually_armed: ${packet.current_state.actually_armed}`,
      `- actually_spawned: ${packet.current_state.actually_spawned}`,
      '',
      '## Available Providers', ...packet.available_providers.map(p => `- ${p}`),
      '## Blocked Providers', ...packet.blocked_providers.map(p => `- ${p}`),
      '',
      '## Recommended First Trial',
      `- Provider: ${packet.recommended_first_trial.provider}`,
      `- Role: ${packet.recommended_first_trial.role}`,
      `- Scope: ${packet.recommended_first_trial.scope}`,
      `- TTL: ${packet.recommended_first_trial.ttl_minutes} minutes`,
      '',
      '## Approval Template (redacted)',
      packet.approval_phrase_redacted,
      '',
      '## Risks', ...packet.risks.map(r => `- ${r}`),
      '## Controls', ...packet.controls.map(c => `- ${c}`)
    ].join('\n');
    fs.writeFileSync(mdPath, rows, 'utf8');
    packet.audit_written = true;
  }

  return packet;
}

module.exports = { generateApprovalPacket };
