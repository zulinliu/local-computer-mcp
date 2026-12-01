# Changelog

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
