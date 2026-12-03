# Runtime validation

[中文](#中文) | [English](#english)

> 日期说明：本文日期均按 Asia/Shanghai（UTC+8）。v1.0.0 的发布前门禁在 2026-12-02 晚间运行，GitHub Release 于 2026-12-03 00:35 发布。

> Date note: all dates in this document are Asia/Shanghai (UTC+8). The v1.0.0 pre-release gate ran on the evening of 2026-12-02, and the GitHub Release was published on 2026-12-03 at 00:35.

## 中文

## 2026-12-03 Linux v1.1.2 发布前门禁

### 环境

- Product build：v1.1.2 release candidate（`main`，包含 `24c2968` 和 `c4a80fc`）。
- Host：Linux x86_64，Node.js v24.18.0。

### 结果

- `npm ci` 成功。
- `npm run release:check`（typecheck + check:author + build + test + `npm pack --dry-run`）通过。
- `npm audit --omit=dev` 通过：0 vulnerabilities。
- `npm test` 通过：18 个测试文件，61 个用例，0 失败。
- 覆盖范围：在既有安全与核心回归之上，额外覆盖 `shell_read` 和 `search_more` 的非记录边界游标拒绝，以及测试临时目录清理。
- 不包含 tag 触发的三平台 × Node.js 22/24 GitHub Actions 结果；该结果随 `v1.1.2` tag 的 Release workflow 验证。

## 2026-12-03 Linux 安全加固与核心缺陷修复回归（v1.1.1 后）

### 环境

- Product build：`main`（v1.1.1 后、v1.1.2 前的安全与缺陷修复）。
- Host：Linux x86_64，Node.js v24.18.0。

### 结果

- `npm run release:check`（typecheck + check:author + build + test + `npm pack --dry-run`）通过。
- `npm audit --omit=dev` 通过：0 vulnerabilities。
- `npm test` 通过：18 个测试文件，61 个用例，0 失败。
- 覆盖范围：stdio、回环 HTTP（含 `http.allowedHosts` 与 >100 KiB 请求体）、22 个冻结工具面、OAuth 2.1（默认关闭 DCR、公开 PKCE 限制、操作员确认码/CSRF/XSS 回归、`client_credentials`）、沙箱参数与环境变量拦截单元测试、ripgrep 选项注入与 `type: "files"` 搜索、UTF-8/BOM/CRLF 文件读写编辑、`root://` 路径解析、Cloudflare Access 无尾斜杠 `iss`、`config validate` 干跑校验及审计脱敏 ReDoS 回归。
- 不包含真实 Docker/Podman 守护进程冒烟及 macOS/Windows 跨平台运行时回归。

## 2026-12-02 Linux 1.0.0 发布前门禁

### 环境

- Product build：1.0.0。
- Host：Linux x86_64，Node.js v24.18.0。

### 结果

- `npm run release:check`（typecheck + check:author + build + test + `npm pack --dry-run`）通过。
- `npm test` 通过：16 个测试文件，45 个用例，0 失败。
- 覆盖范围：自动化单元测试与本地集成测试（stdio、回环 HTTP、工具面冻结清单、OAuth authorization code、`client_credentials` 与沙箱参数构建）；真实 Docker 守护进程冒烟单独记录于下文。

本次 1.0.0 发布包含 OAuth `client_credentials`、Gemini 连接指南、品牌资产和版本对齐；不是仅文档变更。运行时变更由 OAuth/HTTP 测试覆盖。

## 2026-12-01 Linux 与 Claude Code smoke

### 环境

- Product build：0.1.0 release candidate。
- Host：Linux x86_64。
- MCP client：Claude Code 2.1.326。
- Transport：本地 stdio，以及通过 Cloudflare named Tunnel 的 Streamable HTTP。
- Remote authorization：bearer token 存放在仓库外、权限为 0600 的文件中。
- Test roots：一个包含 `sentinel.txt` 的临时 read/write directory。

### 本地 MCP

Claude Code 使用 `--strict-mcp-config --mcp-config <temporary-file>` 和 `--permission-mode bypassPermissions` 启动。Server 只配置了临时 allowed root。

已验证：

- Claude Code 加载了 MCP server。
- Claude Code 调用了 `fs_list`。
- Result 中恰好包含 `sentinel.txt`。

### Named Tunnel setup

- `cloudflared tunnel login` 交互式完成。
- 单独于既有 production tunnel 创建了一个一次性 tunnel。
- `cloudflared tunnel route dns` 在真实 account zone 下创建了临时 CNAME。
- Server 只使用 loopback HTTP。
- Ingress 将临时 hostname 路由到 `http://127.0.0.1:<port>`。
- `http2` 注册了四个 Cloudflare edge connections。

### 身份认证检查

通过公开的 named-Tunnel hostname：

| 请求 | 预期 | 结果 |
| --- | --- | --- |
| 无 bearer 的 `GET /healthz` | 200 | PASS |
| 无 bearer 的 `POST /mcp` | 401 | PASS |
| 带 invalid bearer 的 `POST /mcp` | 401 | PASS |
| 带 valid bearer 的 `POST /mcp` | 200 和 session id | PASS |

### 远程 MCP

Claude Code 使用带有 Authorization header 的临时 HTTP MCP definition。

已验证：

- Claude Code 通过 Cloudflare 连接。
- Claude Code 调用 `fs_list`，并恰好返回 `sentinel.txt`。

### 断开与重连

| 中断 | 观察到的失败 | 恢复操作 | 验证 |
| --- | --- | --- | --- |
| 停止 `cloudflared` | 公开 endpoint 返回 Cloudflare 502 | 重启 named tunnel | 四个 edge connections 重新注册；Claude Code 成功调用 `fs_read_text` |
| 停止本地 HTTP origin | 公开 endpoint 返回 Cloudflare 502 | 重启 `local-computer-mcp serve` | 公开 health 返回 200；Claude Code 成功调用 `fs_stat` |

### 清理

临时 server 和 `cloudflared` 进程已停止。一次性 tunnel、test token、workspace 和 tunnel credentials file 在验证后删除。Cloudflare 的 `route dns` command 会创建但不删除临时 CNAME；它指向已删除的 tunnel，因此无法到达 origin。

### 当时剩余的运行时验证（后续进展见下节）

- 更长时间的 Cloudflare multi-edge disconnect/reconnect soak。
- macOS 和 Windows remote runtime regression。
- Docker/Podman sandbox smoke（Docker 已在 2026-12-02 完成；Podman 仍待验证）。

## 2026-12-02 Linux Docker sandbox runtime smoke

### 环境

- Host：具有 Docker Engine 28.5.2 的隔离 Linux x86_64 NAS。
- Product runtime：Node.js 24.18.0。
- MCP client：基于 stdio 的 MCP SDK `Client`。
- Sandbox image：本地可用的 `t8y2/dbx:0.6.27`；Docker Hub 不可达，因此无需拉取 image。
- Test root：一个临时 `/tmp` read/write directory。

### 结果

| 检查 | 预期 | 结果 |
| --- | --- | --- |
| MCP tool contract | 暴露 22 个 frozen tools | PASS |
| Filesystem MCP call | 写入并列出 sentinel files | PASS |
| Docker shell | POSIX shell command 可见挂载的 workspace | PASS |
| Network isolation | container network mode 为 `none`；route table 为空 | PASS |
| Resource limits | memory 128m、1 CPU、PID limit 64、host uid/gid mapping | PASS |
| Explicit kill | 长时间运行的 container 停止且 session 结束 | PASS |
| Natural-exit kill race | Docker 报告 container 已经退出；kill 仍干净完成 | PASS |

该 race regression 由 `test/shellManager.test.ts` 覆盖。Docker container startup 有短暂注册延迟，因此 smoke client 会轮询 `docker inspect` 最多 2.5 秒，再断言 limits。

### 清理

隔离的 `/tmp` project、workspace、state、logs、uploaded runtime archive、smoke client 和 smoke 创建的 containers 已移除。共享主机上的既有 containers 未被修改。

### 剩余运行时验证

- 更长时间的 Cloudflare multi-edge disconnect/reconnect soak。
- macOS 和 Windows remote runtime regression。
- 在具有 Podman 的主机上进行 Podman sandbox runtime smoke。

## English

## 2026-12-03 Linux security hardening and core bugfix regression (Unreleased)

### Environment

- Product build: `main` (unreleased changes after v1.0.0).
- Host: Linux x86_64, Node.js v24.18.0.

### Result

- `npm run release:check` (typecheck + check:author + build + test + `npm pack --dry-run`) passes.
- `npm audit --omit=dev` passes: 0 vulnerabilities.
- `npm test` passes: 18 test files, 61 tests, 0 failures.
- Coverage: stdio, loopback HTTP (including `http.allowedHosts` and >100 KiB JSON bodies), frozen 22-tool surface, OAuth 2.1 (DCR disabled by default, public PKCE restriction, operator consent/CSRF/XSS regressions, `client_credentials`), sandbox spec & env-guard unit tests, ripgrep option-injection & `type: "files"` search, UTF-8/BOM/CRLF file read/edit, `root://` path resolution, Cloudflare Access issuer without trailing slash, `config validate` dry-run checks, and audit redaction ReDoS regression.
- Does not include live Docker/Podman daemon smoke or macOS/Windows cross-platform runtime regression.

## 2026-12-02 Linux 1.0.0 pre-release gate

### Environment

- Product build: 1.0.0.
- Host: Linux x86_64, Node.js v24.18.0.

### Result

- `npm run release:check` (typecheck + check:author + build + test + `npm pack --dry-run`) passes.
- `npm test` passes: 16 test files, 45 tests, 0 failures.
- Coverage: automated unit and local integration tests (stdio, loopback HTTP, frozen tool surface, OAuth authorization code, `client_credentials`, and sandbox spec generation); live Docker daemon smoke is recorded separately below.

This 1.0.0 release includes OAuth `client_credentials`, the Gemini setup guide, brand assets, and version alignment; it is not a docs-only release. Runtime changes are covered by OAuth/HTTP tests.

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

### Remaining runtime validation at that time (see the next section for updates)

- Longer Cloudflare multi-edge disconnect/reconnect soak.
- macOS and Windows remote runtime regression.
- Docker/Podman sandbox smoke (Docker completed on 2026-12-02; Podman remains pending).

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
