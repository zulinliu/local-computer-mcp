# Changelog

[中文](#中文) | [English](#english)

## 中文

所有重要变更都记录在这里。格式遵循 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)；版本遵循 [Semantic Versioning](https://semver.org/)。

## [1.0.0] - 2026-12-02

### 新增

- OAuth 2.1 客户端凭证（`client_credentials`），Gemini web Cloud MCP 已按 [`docs/RUNNING.md`](docs/RUNNING.md) 的指南实测连通。
- `oauth create-client` 命令生成本地持久化的 Client ID/Secret。
- OAuth Protected Resource Metadata 端点。
- Gemini Cloud MCP 连接指南（中文、英文）。
- 品牌资产与 README 门面（`docs/images/`）。

### 修复

- 重新添加 client_credentials 中间件，避免 client secret 泄漏。
- DCR 响应返回 `client_secret`，供 `client_credentials` 使用。
- 设置 `trust proxy`，支持 Cloudflare Tunnel 代理头部。
- OAuth issuer 主机名允许通过 DNS rebinding 验证。
- client store 文件变更时自动重新加载。

### 变更

- 版本对齐 `1.0.0`；本包保持 `private`，从源码安装，不经 npm 发布。
- 详细说明见 [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md)。

## [0.2.0] - 2026-12-02

### 新增

- OAuth 2.1 授权码 + PKCE 认证模式（`auth.mode: "oauth"`），支持 Gemini web、Cursor 等需要 OAuth 的 MCP 客户端。
- Dynamic Client Registration、授权服务器元数据发现、token 刷新和撤销。
- 服务端授权确认页面（consent ID 安全流程，防止参数注入绕过）。
- OAuth token 文件持久化存储（0600 权限，原子写入，支持重启恢复）。
- HTTP server 从 raw `node:http` 迁移到 Express（MCP SDK `createMcpExpressApp`），body limit 恢复 10 MiB。
- Bearer Token 在 OAuth 模式下共存：静态 token 和 OAuth 签发 token 通过同一入口验证。
- `doctor` 增加 OAuth 元数据端点可达性检查。

- Apache-2.0 开源治理、贡献、支持、安全策略、行为准则以及 issue/PR templates。
- 针对 npm dependencies 和 GitHub Actions 的 Dependabot updates。
- Named Tunnel 运行时验证，以及 Claude Code 本地/远程 MCP smoke report。

### 修复

- 在 release gate 中，先构建 distributables，再运行 MCP client 和 stdio tests。

## [0.1.0] - Release candidate

### 新增

- 跨平台 MCP stdio 和 Streamable HTTP transports。
- 带有 allowed-root 检查的文件系统读取/编辑/移动/复制/删除工具。
- 基于 ripgrep 的分页搜索会话。
- 支持进程树终止和磁盘输出限制的 shell sessions。
- 带有明确远程暴露风险门控的 Cloudflare quick Tunnel launcher。
- Bearer 和 Cloudflare Access 身份认证、subject scopes/root 子集、HTTP session pinning、按 subject 配额、速率限制、command policy、本地 command approval，以及可选 Docker/Podman shell sandboxing。
- Doctor diagnostics 和带有凭证 redaction 的 audit logging。

[0.2.0]: https://github.com/zulinliu/local-computer-mcp/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/zulinliu/local-computer-mcp/releases/tag/v0.1.0

## English

All notable changes are documented here. Formats follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-02

### Added

- OAuth 2.1 client credentials (`client_credentials`). The Gemini web Cloud MCP flow was verified against the guide in [`docs/RUNNING.md`](docs/RUNNING.md).
- `oauth create-client` command that generates locally persisted Client ID/Secret pairs.
- OAuth Protected Resource Metadata endpoint.
- Gemini Cloud MCP setup guide (Chinese and English).
- Brand assets and README facade (`docs/images/`).

### Fixed

- Re-added the client_credentials middleware to prevent client secret leakage.
- DCR responses return `client_secret` for `client_credentials`.
- `trust proxy` is set so Cloudflare Tunnel proxy headers work.
- OAuth issuer hostnames can pass DNS rebinding validation.
- The client store reloads automatically when its file changes.

### Changed

- Version aligned to `1.0.0`; the package stays `private`, installs from source, and is not published to npm.
- See [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md) for the detailed notes.

## [0.2.0] - 2026-12-02

### Added

- OAuth 2.1 authorization-code + PKCE authentication mode (`auth.mode: "oauth"`) for MCP clients that require OAuth, such as Gemini web and Cursor.
- Dynamic Client Registration, authorization server metadata discovery, token refresh, and revocation.
- Server-side authorization consent page (consent ID secure flow, prevents parameter injection bypass).
- OAuth token file persistence (0600 permission, atomic write, restart recovery).
- HTTP server migrated from raw `node:http` to Express (MCP SDK `createMcpExpressApp`), body limit restored to 10 MiB.
- Bearer Token coexistence in OAuth mode: static tokens and OAuth-issued tokens verified through the same entry point.
- `doctor` adds OAuth metadata endpoint reachability check.

- Apache-2.0 open-source governance, contribution, support, security policy, conduct, and issue/PR templates.
- Dependabot updates for npm dependencies and GitHub Actions.
- Named Tunnel runtime validation and Claude Code local/remote MCP smoke report.

### Fixed

- Build distributables before MCP client and stdio tests in the release gate.

## [0.1.0] - Release candidate

### Added

- Cross-platform MCP stdio and Streamable HTTP transports.
- Filesystem read/edit/move/copy/delete tools with allowed-root checks.
- Ripgrep-backed paginated search sessions.
- Shell sessions with process-tree termination and disk-backed output limits.
- Cloudflare quick Tunnel launcher with explicit remote-exposure gates.
- Bearer and Cloudflare Access authentication, subject scopes/root subsets, HTTP session pinning, per-subject quotas, rate limits, command policy, local command approval, and optional Docker/Podman shell sandboxing.
- Doctor diagnostics and audit logging with credential redaction.

[0.2.0]: https://github.com/zulinliu/local-computer-mcp/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/zulinliu/local-computer-mcp/releases/tag/v0.1.0
