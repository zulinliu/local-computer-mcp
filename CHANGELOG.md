# Changelog

[中文](#中文) | [English](#english)

## 中文

所有重要变更都记录在这里。格式遵循 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)；版本遵循 [Semantic Versioning](https://semver.org/)。

## [Unreleased]

### 新增

- OAuth 2.1 授权码 + PKCE 流程设计方案（目标版本 0.2.0），支持 Gemini web 等需要 OAuth 的 MCP 客户端。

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

[Unreleased]: https://github.com/zulinliu/local-computer-mcp/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/zulinliu/local-computer-mcp/releases/tag/v0.1.0

## English

All notable changes are documented here. Formats follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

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

[Unreleased]: https://github.com/zulinliu/local-computer-mcp/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/zulinliu/local-computer-mcp/releases/tag/v0.1.0
