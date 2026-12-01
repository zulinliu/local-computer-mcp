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

Status: partially implemented; remote launch gates are implemented before public-facing testing.

- Streamable HTTP session handling.
- loopback serve mode.
- quick tunnel launcher and URL detection.
- explicit insecure-public risk gate.
- cloudflared lifecycle cleanup.

Remaining M4 work:

- MCP Inspector round-trip on Linux, macOS, and Windows.
- remote public URL test against all tools.
- Cloudflare edge disconnect/reconnect tests.
- named Tunnel documentation and manual smoke tests.

## Milestone M5 - Platform polish

Status: pending.

- macOS zsh/bash regression.
- Windows `cmd`, PowerShell, and `PATHEXT` regression.
- long path, Unicode path, path with spaces.
- package-provided ripgrep fallback validation.
- service/run documentation.

## Milestone M6 - Functional freeze

Status: pending.

- freeze tool schemas.
- full three-platform CI.
- real MCP client tests.
- release notes and known limitations.
- only after this milestone, begin security hardening.

## Milestone M7 - Security hardening

Status: intentionally deferred.

- OAuth 2.1 / Cloudflare Access.
- token audience and scope validation.
- per-subject session ownership.
- rate limits and command policies.
- approval workflows.
- OS sandbox execution.
- stronger secret redaction.
