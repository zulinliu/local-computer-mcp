# Implementation Plan

## Milestone M0 - Repository and diagnostics

Status: implemented in the initial baseline.

- Git-managed standalone repository.
- TypeScript ESM build.
- JSONC config schema/loader/validator.
- normalized result/error layer.
- audit logger and rotation.
- doctor diagnostics.
- CLI skeleton.

## Milestone M1 - Read-only filesystem and search

Status: implemented in the initial baseline.

- allowed-root path guard.
- `fs_list`, `fs_tree`, `fs_stat`, `fs_read_text`.
- ripgrep resolver.
- search session manager and pagination.
- MCP stdio transport.

## Milestone M2 - File mutation

Status: implemented in the initial baseline.

- `fs_write_file`.
- `fs_create_directory`.
- `fs_delete`.
- `fs_edit_blocks`.
- `fs_copy` and `fs_move`.
- read-only-root policy.
- atomic write and cross-device move fallback.

## Milestone M3 - Shell and process

Status: implemented in the initial baseline.

- cross-platform shell resolver.
- argv and explicit shell modes.
- shell session manager.
- disk-backed output spool.
- timeout and process-tree kill.
- `system_info`, `process_list`, `process_kill`.

## Milestone M4 - HTTP and Cloudflare Tunnel

Status: implemented on Linux for transport and lifecycle.

- Streamable HTTP session handling.
- loopback serve mode.
- quick tunnel launcher and URL detection.
- explicit insecure-public risk gate.
- cloudflared lifecycle cleanup.

Remaining M4 work:

- macOS and Windows remote regression.
- repeated Cloudflare edge DNS/disconnect/reconnect tests.
- named Tunnel manual smoke tests with real hostnames.

## Milestone M5 - Platform polish

Status: implemented for repository, CI, Linux runtime, and platform-specific abstractions.

- macOS zsh/bash regression runs through CI.
- Windows `cmd`, PowerShell, and spawn-wrapper regression runs through CI.
- Unicode path, path with spaces, and nested nonexistent path tests.
- package-provided ripgrep fallback.
- service/run documentation.

Linux tests were run locally. The macOS and Windows jobs are defined in GitHub Actions and require a CI remote to execute.

## Milestone M6 - Functional freeze

Status: release candidate implemented locally.

- freeze tool schemas.
- full three-platform CI definition.
- real MCP SDK stdio and Streamable HTTP client tests.
- frozen tool-name/annotation regression.
- release notes and known limitations.

The remaining M6 operational gate is remote CI execution on macOS/Windows. Local Linux checks pass through `npm run release:check`.

## Milestone M7 - Security hardening

Status: intentionally deferred.

- OAuth 2.1 / Cloudflare Access.
- token audience and scope validation.
- per-subject session ownership.
- rate limits and command policies.
- approval workflows.
- OS sandbox execution.
- stronger secret redaction.
