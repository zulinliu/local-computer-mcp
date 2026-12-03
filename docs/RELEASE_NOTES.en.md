# local-computer-mcp Release notes

[中文](RELEASE_NOTES.md) | English

## 1.1.0 - 2026-12-03

Security hardening and core reliability minor release covering 4 P0 security fixes, 16 P1 bug fixes, an audit regex ReDoS fix, and governance/documentation alignment.

### Security Highlights

- **OAuth 2.1 DCR disabled by default & grant isolation**: Added `auth.oauth.allowDynamicRegistration` (default `false`), blocking public `POST /register` unless explicitly enabled. Even when enabled, DCR requires non-empty `redirect_uris` and only issues public PKCE clients without `client_secret`. `client_credentials` on `/token` is restricted to locally provisioned `oauth create-client` confidential clients.
- **Operator-authenticated OAuth consent & XSS elimination**: `/authorize/consent` now requires a one-time approval code printed to the local server terminal (or optional `auth.oauth.consentSecret`), validates CSRF tokens with a 3-attempt lockout, accepts POST bodies only, returns plain-text errors, and sets `CSP`/`X-Frame-Options: DENY`.
- **Shell env guard & sandbox isolation**: `shell_start` blocks dangerous host/runtime variables (`LD_*`, `DYLD_*`, `DOCKER_*`, `PODMAN_*`, `PATH`, `BASH_ENV`, `NODE_OPTIONS`, etc.). Container sandboxes isolate the host `docker`/`podman` CLI environment, pass caller variables via a `0600` temporary `--env-file`, and enable `--cap-drop ALL` plus `--security-opt no-new-privileges` by default.
- **Ripgrep option-injection hardening**: `search_start` separates patterns/paths with `--` and binds/validates globs via `--glob=`.

### Key Bug Fixes & Reliability

- **HTTP transport & host validation**: Added `http.allowedHosts`, auto-allowed `[::1]`, explicit bind hosts, and Quick Tunnel hostnames, and replaced the SDK's 100 KiB JSON parser so the 10 MiB body limit takes effect.
- **Filesystem & text editing**: Fixed `root://<name>/<path>` parsing, multi-byte UTF-8/BOM pagination and `maxBytes` clamping, CRLF multiline edits and `$&`/`$$` replacement expansion, `fs_copy`/`fs_move` self/parent-child protection, file mode preservation on overwrite, and `expectedSha256` rejection for missing files.
- **Search, shell & audit**: Fixed `search_start(type: "files")` returning zero results, serialized spool writes and pagination; fixed `ShellManager` large-output pagination, quota leaks on `spawn` errors, and `hardTimeoutMs` for background sessions; fixed Cloudflare Access issuer without trailing slash, Windows `.cmd`/`.bat` metacharacter quoting, full dry-run `config validate`, and `AuditLogger` ReDoS.
- **Governance & quality**: Added sole-author `check:author`, `AGENTS.md`, and `docs/AGENT_CONTEXT.md`, and eliminated orphan background shell process leaks in `test/shellManager.test.ts`.

### Upgrade & Migration Notes

- **Gemini web Cloud MCP (`client_credentials`)**: No configuration changes required; rebuild and restart the server.
- **Browser OAuth authorization-code flow**: If you rely on public DCR, explicitly set `auth.oauth.allowDynamicRegistration: true`. Consent approval now requires entering the one-time code printed in the local server terminal or configuring `auth.oauth.consentSecret`.
- **Non-OAuth Named Tunnel / reverse proxy**: Add your public hostname(s) to `http.allowedHosts` (for example `["mcp.example.com"]`).
- **Running instances**: Rebuild (`npm run build`) and restart the local `local-computer-mcp` process to pick up `1.1.0`.

## 1.0.0 - 2026-12-03

The first stable release. Changes since 0.2.0:

### Added

- OAuth 2.1 client credentials (`client_credentials`). The Gemini web app Cloud MCP flow was verified against the guide in `docs/RUNNING.md`.
- `oauth create-client` command that generates locally persisted Client ID/Secret pairs.
- OAuth Protected Resource Metadata endpoint.
- Gemini Cloud MCP setup guide in `docs/RUNNING.md` (Chinese and English).
- Brand assets and README front-page visuals: hero image, architecture diagram, and social preview (`docs/images/`).
- Release and contribution process updates: GitHub Release notes come from `CHANGELOG.md`; versions that need expanded notes also get details in `docs/RELEASE_NOTES.md`. The package stays `private`, installs from source, and is not published to npm.

### Fixed

- Re-added the client_credentials middleware to prevent client secret leakage.
- DCR responses return `client_secret` for `client_credentials`.
- `trust proxy` is set so Cloudflare Tunnel proxy headers work.
- OAuth issuer hostnames can pass DNS rebinding validation.
- The client store picks up newly added clients when its file changes; changes or revocation of an existing client still require a restart.

### Version

- `package.json` and the config default version are aligned to `1.0.0`.

## 0.1.0 release candidate

### Functional baseline

This release candidate freezes the MVP tool surface and includes M7.1 transport/tool authorization.

### Supported transports

- Local MCP stdio.
- Local Streamable HTTP at loopback.
- Cloudflare quick Tunnel for explicitly accepted, short-lived remote debugging.

### Frozen tool surface

```text
fs_copy
fs_create_directory
fs_delete
fs_edit_blocks
fs_list
fs_move
fs_read_media
fs_read_text
fs_stat
fs_tree
fs_write_file
process_kill
process_list
search_more
search_start
search_stop
shell_kill
shell_list
shell_read
shell_start
shell_write
system_info
```

Any tool addition, removal, argument change, annotation change, or result-shape change is a breaking change and requires a new minor or major version plus test-baseline review.

### Platform behavior

- Linux/macOS: stable shell families are `zsh`, `bash`, and `posix`.
- Windows: stable shell families are `pwsh`, `powershell`, and `cmd`.
- The resolver rejects non-command shells such as `false`, `true`, `nologin`, `screen`, `tmux`, `git-shell`, and restricted `rbash`.
- ripgrep resolution order is configured path, PATH, then optional `@vscode/ripgrep`.
- Shell output uses disk-backed spooling with per-session and global caps.
- POSIX process termination uses `SIGTERM`, waits `killGraceMs`, then escalates to `SIGKILL`.
- Windows terminates process trees with `taskkill /PID <pid> /T /F`.

## Security baseline

- Local stdio remains the trusted local-owner transport.
- Loopback HTTP uses the trusted local subject; remote HTTP and quick Tunnel require bearer or Cloudflare Access authentication.
- HTTP bearer tokens support inline subjects or a separate JSON token file.
- Cloudflare Access JWTs verify signature, issuer, audience, and configured identity mapping.
- Subjects have scopes and optional configured-root subsets.
- Per-subject active shell/search quotas prevent one subject from consuming the global session pool.
- Shell/search sessions are isolated by subject; rate limits are enforced before execution. Shell command policy is evaluated at `shell_start`, not for later `shell_write` stdin.
- Optional command approval binds each `shell_start` invocation to a local subject, SHA-256 digest, and expiry.
- Optional Docker/Podman sandboxing applies to shell sessions only, with configured root mounts preserving `ro`/`rw` modes, networking disabled by default, CPU/memory/PID limits, and POSIX host uid/gid when available.
- This is still not an OS sandbox; commands inherit the server process's OS permissions.
- Filesystem/search tools and disabled-sandbox shells inherit the server process's OS permissions.
- Audit redaction covers common credential shapes but cannot reliably redact arbitrary credentials embedded in command text.
- Interactive shells started with a permitted command can execute policy-unreviewed stdin text.

## Known limitations

- This is not a sandbox. Shell commands can access paths outside configured roots using normal OS user permissions.
- There is no OAuth 2.1 authorization-code flow or per-subject OS-user delegation in 0.1.0. Optional local command approval and Docker/Podman shell sandboxing are available.
- Static bearer-token rotation and config/token changes require restart.
- Cloudflare quick Tunnel remains publicly reachable; subject authentication and scopes are required, but use only a deliberately granted workspace.
- Allowed roots are static and local-config only. MCP Roots are ignored.
- MCP Resources are not exposed.
- PTY/interactive TUI execution is not supported.
- Symlink deletion and symlink copy/move are intentionally rejected in this release.
- File edits support strict UTF-8 only.
- Content search does not index Office/PDF binary containers in this release.
- Windows path checks are functional guardrails; the OS can still expose junction/symlink race conditions outside the server's control.
- Non-command shells and experimental shells such as fish, nushell, csh, and tcsh are not stable interfaces.
- macOS system bash is old; scripts must not assume bash 4+ features unless the user configures a newer bash explicitly.

## Release gate

Before declaring 0.1.0 functional-complete, all of these must pass:

```bash
npm run release:check
```

and CI must pass on Ubuntu, macOS, and Windows with Node.js 22 and 24. The Linux suite was run locally. macOS/Windows results depend on CI remote execution.
