# W034: OpenCode Provider Not Found — User-Guided Next Steps

## What Happened in W033

In W033, AgentLoopHub Mini received explicit external user approval for **one real CLI trial** with:
- **Provider:** opencode
- **Role:** builder
- **Scope:** one-round
- **TTL:** 600 seconds (10 minutes)

The framework validated the approval, passed all 26 preflight checks, and attempted exactly **one** spawn of the `opencode` command. The operating system could not resolve the command — opencode is not available on this system's PATH (error: ENOENT).

The result: `BLOCKED_PROVIDER_NOT_FOUND`.

## Why AgentLoopHub Mini Did NOT Install Opencode Automatically

AgentLoopHub Mini is designed as a **safe audit middleware**. It follows strict security rules:

1. It does **not** automatically install any CLI tool.
2. It does **not** modify PATH or system environment variables.
3. It does **not** read global CLI configuration files.
4. It does **not** read credentials, API keys, tokens, or cookies.
5. It does **not** use `where.exe` to locate binaries.
6. It does **not** run `opencode --version` to detect installation.
7. It does **not** perform binary detection of any kind.

These rules protect your system from unintended tool installation and credential exposure.

## Why the W033 Approval Cannot Be Reused

The W033 approval was:
- **Validated** (hash matched)
- **Used** (spawn attempt counted: exactly 1)
- **Consumed** (marked as consumed after the attempt)

Per the one-shot protocol, a consumed approval cannot be reused. Any future real CLI attempt requires a **completely new, fresh external user approval** with a new scope, provider, role, and TTL specification.

## What You Must Do Manually (User-Side Only)

Before any future real CLI trial with opencode, you must manually:

1. **Install opencode** using your preferred method (manual, winget, scoop, npm, etc.).
2. **Verify it is on your PATH** — you can run it from any terminal.
3. **Request a fresh explicit approval** from the external reviewer (ChatGPT).
4. The fresh approval must specify:
   - Provider (e.g., opencode)
   - Role (e.g., builder)
   - Scope (e.g., one-round)
   - TTL (e.g., 600 seconds)
   - All safety constraints (no Custom, no infinite loop, no config read, etc.)

## AgentLoopHub Mini's Ongoing Safety Guarantees

Even after opencode is installed manually by you:

- AgentLoopHub Mini will **not** read your opencode global configuration.
- AgentLoopHub Mini will **not** read your API keys, tokens, or credentials.
- AgentLoopHub Mini will **not** modify PATH or system configuration.
- AgentLoopHub Mini will **not** spawn opencode without a fresh external approval.
- AgentLoopHub Mini will **not** spawn opencode as an auditor.
- AgentLoopHub Mini will **not** spawn Custom provider.
- AgentLoopHub Mini will **not** run infinite loops.
- AgentLoopHub Mini will **not** store full terminal transcripts.
- AgentLoopHub Mini will **not** store plaintext approval phrases.

## Current Provider Status

```
provider=opencode
status=USER_ACTION_REQUIRED
reason=PROVIDER_COMMAND_NOT_FOUND
real_spawn_allowed_without_new_approval=false
fresh_approval_required_for_next_attempt=true
```

## Reference Files

- W033 Ledger: `workspace/real_cli_one_shot_ledger.json`
- W033 Audit: `workspace/real_cli_one_shot_audit.json`
- W033 Completion Status: `workspace/w033_completion_status.json`
- OpenCode Provider Status: `workspace/provider_status_opencode.json`

## Detection and Install Commands Are User-Side Only

The following commands must be executed by the user manually, NOT by AgentLoopHub Mini:

- `opencode --version` — to verify installation (user-side only, AgentLoopHub Mini must not run this)
- Installation via winget, scoop, npm, or manual download — user-side only

AgentLoopHub Mini must never execute install, detection, or version commands without explicit external approval.
