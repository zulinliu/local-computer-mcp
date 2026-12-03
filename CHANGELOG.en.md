# Changelog

[中文](CHANGELOG.md) | English

All notable changes are documented here. Formats follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/). Dates are the Asia/Shanghai (UTC+8) release dates.

## [Unreleased]

### Added

- `AUTHORS.md` and `AUTHORS.en.md` declare zulinliu as the sole author and maintainer.
- `check:author` enforces Git author, committer, tagger, package author, and shared-author checks in release checks and CI.
- `AGENTS.md` and `docs/AGENT_CONTEXT.md` provide the Agent entry point, current facts, decision log, and iteration history.

### Changed

- Dependabot is disabled; dependency updates are manually validated, changed, and committed by zulinliu.

## [1.0.0] - 2026-12-03

### Added

- OAuth 2.1 client credentials (`client_credentials`). The Gemini web Cloud MCP flow was verified against the guide in [`docs/RUNNING.md`](docs/RUNNING.md).
- `oauth create-client` command that generates locally persisted Client ID/Secret pairs.
- OAuth Protected Resource Metadata endpoint.
- Gemini Cloud MCP setup guide (Chinese and English).
- Brand assets and README front-page visuals (`docs/images/`).

### Fixed

- Re-added the client_credentials middleware to prevent client secret leakage.
- DCR responses return `client_secret` for `client_credentials`.
- `trust proxy` is set so Cloudflare Tunnel proxy headers work.
- OAuth issuer hostnames can pass DNS rebinding validation.
- The client store picks up newly added clients when its file changes; changes or revocation of an existing client still require a restart.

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

[1.0.0]: https://github.com/zulinliu/local-computer-mcp/compare/v0.2.0...v1.0.0
[0.2.0]: https://github.com/zulinliu/local-computer-mcp/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/zulinliu/local-computer-mcp/releases/tag/v0.1.0
