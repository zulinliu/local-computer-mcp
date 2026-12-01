# Runtime validation

## 2026-12-01 Linux and Claude Code smoke

### Environment

- Product build: 0.1.0 release candidate.
- Host: Linux x86_64.
- MCP client: Claude Code 2.1.326.
- Transport: local stdio and Streamable HTTP through a Cloudflare named Tunnel.
- Remote authorization: bearer token stored in a 0600 file outside the repository.
- Test roots: one temporary read/write directory containing `sentinel.txt`.

### Local MCP

Claude Code was launched with `--strict-mcp-config --mcp-config <temporary-file>` and `--permission-mode bypassPermissions`. The server was configured only with the temporary allowed root.

Verified:

- Claude Code loaded the MCP server.
- Claude Code called `fs_list`.
- The result contained exactly `sentinel.txt`.

### Named Tunnel setup

- `cloudflared tunnel login` completed interactively.
- A one-off tunnel was created separately from the existing production tunnel.
- `cloudflared tunnel route dns` created a temporary CNAME under a real account zone.
- The server used loopback HTTP only.
- Ingress routed the temporary hostname to `http://127.0.0.1:<port>`.
- `http2` registered four Cloudflare edge connections.

### Authentication checks

Through the public named-Tunnel hostname:

| Request | Expected | Result |
| --- | --- | --- |
| `GET /healthz` without bearer | 200 | PASS |
| `POST /mcp` without bearer | 401 | PASS |
| `POST /mcp` with invalid bearer | 401 | PASS |
| `POST /mcp` with valid bearer | 200 and session id | PASS |

### Remote MCP

Claude Code used a temporary HTTP MCP definition with an Authorization header.

Verified:

- Claude Code connected through Cloudflare.
- Claude Code called `fs_list` and returned exactly `sentinel.txt`.

### Disconnect and reconnect

| Disruption | Observed failure | Recovery action | Verification |
| --- | --- | --- | --- |
| Stopped `cloudflared` | Public endpoint returned Cloudflare 502 | Restarted the named tunnel | Four edge connections re-registered; Claude Code called `fs_read_text` successfully |
| Stopped the local HTTP origin | Public endpoint returned Cloudflare 502 | Restarted `local-computer-mcp serve` | Public health returned 200; Claude Code called `fs_stat` successfully |

### Cleanup

The temporary server and `cloudflared` processes were stopped. The one-off tunnel, test token, workspace, and tunnel credentials file were deleted after validation. Cloudflare's `route dns` command creates but does not delete the temporary CNAME; it points to the deleted tunnel and therefore cannot reach an origin.

### Remaining runtime validation

- Longer Cloudflare multi-edge disconnect/reconnect soak.
- macOS and Windows remote runtime regression.
- Docker/Podman sandbox smoke on a host with a container runtime.

## 2026-12-02 Linux Docker sandbox runtime smoke

### Environment

- Host: isolated Linux x86_64 NAS with Docker Engine 28.5.2.
- Product runtime: Node.js 24.18.0.
- MCP client: MCP SDK `Client` over stdio.
- Sandbox image: locally available `t8y2/dbx:0.6.27`; Docker Hub was unreachable, so no image pull was required.
- Test root: one temporary `/tmp` read/write directory.

### Result

| Check | Expected | Result |
| --- | --- | --- |
| MCP tool contract | 22 frozen tools exposed | PASS |
| Filesystem MCP call | write and list sentinel files | PASS |
| Docker shell | POSIX shell command saw the mounted workspace | PASS |
| Network isolation | container network mode was `none`; route table was empty | PASS |
| Resource limits | memory 128m, 1 CPU, PID limit 64, host uid/gid mapping | PASS |
| Explicit kill | long-running container stopped and session ended | PASS |
| Natural-exit kill race | Docker reported the already-exited container; kill still completed cleanly | PASS |

The race regression is covered by `test/shellManager.test.ts`. Docker container startup has a short registration delay, so the smoke client polls `docker inspect` for up to 2.5 seconds before asserting limits.

### Cleanup

The isolated `/tmp` project, workspace, state, logs, uploaded runtime archive, smoke client, and smoke-created containers were removed. Pre-existing containers on the shared host were not modified.

### Remaining runtime validation

- Longer Cloudflare multi-edge disconnect/reconnect soak.
- macOS and Windows remote runtime regression.
- Podman sandbox runtime smoke on a host with Podman.
