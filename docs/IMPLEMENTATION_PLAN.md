# Implementation Plan

[中文](#中文) | [English](#english)

> 历史快照：本文件按里程碑推进时点记录状态。当前发布状态以 README 和 CHANGELOG 为准；M8 的 OAuth 2.1 授权已在 1.0.0 实现并测试。

## 中文

## Milestone M0 - 仓库与诊断

状态：已在初始基线中实现。

- Git 管理的独立仓库。
- TypeScript ESM build。
- JSONC config schema/loader/validator。
- normalized result/error layer。
- audit logger 和 rotation。
- doctor diagnostics。
- CLI skeleton。

## Milestone M1 - 只读文件系统与搜索

状态：已在初始基线中实现。

- allowed-root path guard。
- `fs_list`、`fs_tree`、`fs_stat`、`fs_read_text`。
- ripgrep resolver。
- search session manager 和 pagination。
- MCP stdio transport。

## Milestone M2 - 文件修改

状态：已在初始基线中实现。

- `fs_write_file`。
- `fs_create_directory`。
- `fs_delete`。
- `fs_edit_blocks`。
- `fs_copy` 和 `fs_move`。
- read-only-root policy。
- atomic write 和跨设备 move fallback。

## Milestone M3 - Shell 与进程

状态：已在初始基线中实现。

- 跨平台 shell resolver。
- argv 和 explicit shell modes。
- shell session manager。
- disk-backed output spool。
- timeout 和进程树 kill。
- `system_info`、`process_list`、`process_kill`。

## Milestone M4 - HTTP 与 Cloudflare Tunnel

状态：transport 和 lifecycle 已在 Linux 上实现。

- Streamable HTTP session handling。
- loopback serve mode。
- quick tunnel launcher 和 URL detection。
- explicit insecure-public risk gate。
- cloudflared lifecycle cleanup。

已完成的 Linux runtime validation：

- 使用真实 DNS hostname 的 named Tunnel。
- 通过 named Tunnel 的 authenticated bearer HTTP。
- Claude Code 本地 stdio 和远程 HTTP MCP tool calls。
- tunnel-process disconnect/reconnect smoke。
- origin-server disconnect/restart smoke。

剩余 M4 工作：

- macOS 和 Windows remote regression。
- 更长时间的多 edge disconnect/reconnect soak tests。

## Milestone M5 - 平台完善

状态：仓库、CI、Linux runtime 和平台专用抽象已完成。

- 通过 CI 执行 macOS zsh/bash regression runs。
- 通过 CI 执行 Windows `cmd`、PowerShell 和 spawn-wrapper regression runs。
- Unicode path、带空格 path 和嵌套不存在 path 测试。
- package-provided ripgrep fallback。
- service/run documentation。

Linux tests 已在本地运行。macOS 和 Windows jobs 定义在 GitHub Actions 中，需要 CI remote 执行。

## Milestone M6 - 功能冻结

状态：release candidate 已在本地实现。

- 冻结 tool schemas。
- 完整三平台 CI definition。
- 真实 MCP SDK stdio 和 Streamable HTTP client tests。
- 冻结 tool-name/annotation regression。
- release notes 和 known limitations。

M6 operational gate 已在 GitHub Actions 上通过，覆盖 Ubuntu、macOS Intel 和 Windows 的 Node.js 22 与 24。

## Milestone M7 - 安全加固

状态：M7.1-M7.4 已在本地实现，并由 Linux regression 覆盖。

- HTTP bearer 和 Cloudflare Access JWT authentication。
- token audience 和 configured-subject mapping。
- 按 subject 的 root subset 和 tool scopes。
- 按 subject 的 shell/search session ownership。
- 按 subject/tool 的 fixed-window rate limits。
- 应用层 command allow/deny policy。
- authenticated MCP HTTP session pinning。
- doctor auth validation。
- 包含 subject、SHA-256 digest 和 expiry 的 command approval records。
- 带有 root mounts 和 resource/network limits 的可选 Docker/Podman shell sandbox。
- 按 subject 的活跃 shell/search quotas。
- 更强的 audit credential redaction 和明确的 OS-identity boundary。

Runtime validation 已在隔离 Linux NAS 上完成，使用 Docker Engine 28.5.2 和真实 MCP SDK stdio client。在没有 Podman host 可用前，Podman runtime smoke 继续延后。

## English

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

## Milestone M8 - OAuth 2.1 authorization

Status: design complete in this snapshot. OAuth 2.1 authorization and client credentials were subsequently implemented and tested in 1.0.0.

Later correction: Gemini Cloud MCP uses `client_credentials`; authorization code + PKCE remains available for browser-authorized clients.

- add `"oauth"` to `auth.mode` enum with `auth.oauth` configuration section.
- migrate HTTP server from raw `node:http` to SDK `createMcpExpressApp()`.
- implement `LocalOAuthProvider` using SDK `OAuthServerProvider` interface.
- implement `LocalClientsStore` and token store (file-backed JSON).
- install SDK `mcpAuthRouter` for OAuth metadata, DCR, authorize, token, revoke.
- use SDK `requireBearerAuth` middleware for `/mcp` token verification.
- add server-rendered authorization page with scope/root consent.
- support Bearer Token and OAuth access_token simultaneously.
- end-to-end test: DCR → authorize → token → MCP tool call.
- update bilingual documentation and CHANGELOG.

Target version: 0.2.0. This is a MINOR release for a backward-compatible new feature.

Detailed design: see `docs/DESIGN.md` → "OAuth 2.1 设计方案（M8 规划快照）".
