# Changelog

[中文](CHANGELOG.md) | English

All notable changes are documented here. Formats follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/). Dates are the Asia/Shanghai (UTC+8) release dates.

## [Unreleased]

## [1.1.2] - 2026-12-03

### Fixed

- `shell_read` and `search_more` now require `cursor` values to align with JSONL record boundaries. Invalid cursors return an actionable `PATH_INVALID` error instead of parsing corrupt records.

### Changed

- Added temporary-directory cleanup across more tests and relaxed the timeout for the slower `config validate` CLI test.

## [1.1.1] - 2026-12-03

### Fixed

- Fixed `ShellManager.killSession` returning early after `hardTimeoutMs` set `status` to `"timeout"`, which left timed-out child processes running; lifecycle checks, `SIGKILL` escalation, and error handling now rely on `finalized`.
- Fixed Windows `EBUSY` temporary-directory cleanup races in `test/shellManager.test.ts` by waiting for `endedAt` before cleanup and adding retry options to `rm`.

## [1.1.0] - 2026-12-03

### Added

- `AUTHORS.md` and `AUTHORS.en.md` declare zulinliu as the sole author and maintainer.
- `check:author` enforces Git author, committer, tagger, package author, and shared-author checks in release checks and CI.
- `AGENTS.md` and `docs/AGENT_CONTEXT.md` provide the Agent entry point, current facts, decision log, and iteration history.

### Security

- Disabled OAuth 2.1 dynamic client registration (`/register`) by default (`auth.oauth.allowDynamicRegistration: false`); when explicitly enabled, DCR requires non-empty `redirect_uris` and only issues public PKCE clients without `client_secret`, while `client_credentials` on `/token` is restricted to locally provisioned CLI clients.
- Hardened OAuth `/authorize/consent` with local-operator authentication (one-time terminal approval code or `auth.oauth.consentSecret`), CSRF token validation, 3-attempt lockout, POST-body-only submission, plain-text error responses (eliminating reflected XSS), and `CSP`/`X-Frame-Options: DENY` headers.
- Added dangerous environment variable blocking on `shell_start` (`LD_*`, `DYLD_*`, `PATH`, `BASH_ENV`, `NODE_OPTIONS`, `DOCKER_*`, `PODMAN_*`, etc.); isolated host `docker`/`podman` CLI environment from caller `env`, switched container env passing to `0600` temporary `--env-file`, and enabled `--cap-drop ALL` plus `--security-opt no-new-privileges` by default.
- Hardened `search_start` ripgrep invocation with `--` separators before patterns and target paths and `--glob=` binding with validation to prevent option injection such as `--pre=`.

### Fixed

- Fixed HTTP host validation and JSON body limits: added `http.allowedHosts`, automatically allowed `[::1]`, explicit bind hosts, and Quick Tunnel hostnames, and replaced `createMcpExpressApp`'s 100 KiB JSON parser so the 10 MiB limit takes effect.
- Fixed `root://<name>/<path>` root-reference parsing and moved path character validation after root prefix extraction so Windows does not misclassify root references as NTFS ADS.
- Fixed `fs_read_text` UTF-8 multi-byte boundary truncation errors and BOM pagination cursor drift, clamped `maxBytes` to `fs.readResponseLimitBytes`, and required a positive integer limit.
- Fixed `fs_edit_blocks` CRLF multiline matching and `$&`/`$$` replacement expansion, enforced `writeRequestLimitBytes` after editing, and actually truncated oversized diffs.
- Prevented `fs_copy`/`fs_move` from deleting source data on same-path or parent-child targets, fixed directory overwrite on `fs_move`, preserved file modes on overwrite in `fs_write_file`/`fs_edit_blocks`, and rejected `expectedSha256` when the target file does not exist.
- Fixed `search_start(type: "files")` returning zero results; serialized search spool writes, enforced `maxResults`, and fixed chunk-boundary JSONL pagination and cursor validation.
- Fixed `ShellManager.read()` JSONL truncation crashes across chunk boundaries (honoring `outputCallLimitBytes`), quota leaks on `spawn` errors, and `hardTimeoutMs` enforcement for background sessions.
- Fixed Cloudflare Access JWT `iss` verification for issuers without a trailing slash, and hardened Windows `.cmd`/`.bat` `argv` quoting against `cmd.exe` metacharacter injection.
- Made `config validate` run full root/OAuth/security validation without creating `state/` or `logs/` directories.
- Fixed `test/shellManager.test.ts` leaking background shell processes on the host during the sandbox-race test.

### Changed

- Dependabot is disabled; dependency updates are manually validated, changed, and committed by zulinliu.
- Fixed catastrophic backtracking (ReDoS) in `AuditLogger` URL/private-key redaction regexes on large payloads.
- Version aligned to `1.1.0`; see [`docs/RELEASE_NOTES.en.md`](docs/RELEASE_NOTES.en.md) for security upgrade and migration notes.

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
- See [`docs/RELEASE_NOTES.en.md`](docs/RELEASE_NOTES.en.md) for the detailed notes.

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

[1.1.2]: https://github.com/zulinliu/local-computer-mcp/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/zulinliu/local-computer-mcp/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/zulinliu/local-computer-mcp/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/zulinliu/local-computer-mcp/compare/v0.2.0...v1.0.0
[0.2.0]: https://github.com/zulinliu/local-computer-mcp/releases/tag/v0.2.0
