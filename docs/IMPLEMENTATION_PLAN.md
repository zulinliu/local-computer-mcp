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

Completed Linux runtime validation:

- named Tunnel with a real DNS hostname.
- authenticated bearer HTTP through the named Tunnel.
- Claude Code local stdio and remote HTTP MCP tool calls.
- tunnel-process disconnect/reconnect smoke.
- origin-server disconnect/restart smoke.

Remaining M4 work:

- macOS and Windows remote regression.
- longer multi-edge disconnect/reconnect soak tests.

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

The M6 operational gate passed on GitHub Actions for Ubuntu, macOS Intel, and Windows with Node.js 22 and 24.

## Milestone M7 - Security hardening

Status: M7.1-M7.4 implemented locally and covered by Linux regression.

- HTTP bearer and Cloudflare Access JWT authentication.
- token audience and configured-subject mapping.
- per-subject root subset and tool scopes.
- per-subject shell/search session ownership.
- per-subject/tool fixed-window rate limits.
- application-level command allow/deny policy.
- authenticated MCP HTTP session pinning.
- doctor auth validation.
- command approval records with subject, SHA-256 digest, and expiry.
- optional Docker/Podman shell sandbox with root mounts and resource/network limits.
- per-subject active shell/search quotas.
- stronger audit credential redaction and explicit OS-identity boundary.

Runtime validation completed for Docker on an isolated Linux NAS with Docker Engine 28.5.2 and a real MCP SDK stdio client. Podman runtime smoke remains deferred until a host with Podman is available.
