# local-computer-mcp Release notes

[中文](RELEASE_NOTES.md) | English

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
