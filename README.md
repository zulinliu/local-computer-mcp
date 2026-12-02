# local-computer-mcp

[![local-computer-mcp：让 Gemini 读写你电脑上的文件、跑终端命令](docs/images/hero.png)](docs/images/hero.png)

[中文](#中文) | [English](#english)

## 中文

Gemini 网页版碰不到你的电脑。装上这个 MCP server，它就能读你的项目文件、改代码、跑命令。

`local-computer-mcp` 跑在你自己的电脑上，把这些能力开放给 MCP 客户端：文件读写、基于 ripgrep 的全文搜索、shell 会话、进程管理，以及 Cloudflare Tunnel 远程访问。Linux、macOS、Windows，Node.js 22.12+，共 22 个工具。

[![CI](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

> 状态：1.0.0。工具接口已冻结，身份认证、授权、subject 隔离、速率限制、命令策略、可选审批和可选容器沙箱等安全加固已实现。它本身并不是 OS 级沙箱。

Gemini 网页版的接入步骤（OAuth 客户端凭证）见 [`docs/RUNNING.md`](docs/RUNNING.md) 的「Gemini Cloud MCP 连接指南」。

## 环境要求

- Node.js 22.12+；推荐使用 Node.js 24 LTS。
- PATH 中提供 ripgrep（`rg`），或配置 `search.ripgrepPath`。
- 仅 `tunnel --quick` 需要 `cloudflared`。
- 仅启用可选 shell 沙箱时需要 Docker 或 Podman。

## 安装与构建

```bash
git clone https://github.com/zulinliu/local-computer-mcp.git
cd local-computer-mcp
npm ci
npm run build
npm test
```

CI 覆盖 Ubuntu、macOS 和 Windows 上的 Node.js 22 与 24。

## 创建配置

在 Linux/macOS 上创建 `~/.config/local-computer-mcp/config.jsonc`，或在 Windows 上创建 `%APPDATA%\local-computer-mcp\config.jsonc`：

```jsonc
{
  "server": { "name": "local-computer-mcp", "version": "1.0.0" },
  "roots": [
    { "name": "work", "path": "~/work", "mode": "rw" },
    { "name": "docs", "path": "~/Documents/reference", "mode": "ro" }
  ]
}
```

运行：

```bash
node dist/cli.js doctor
node dist/cli.js config validate
node dist/cli.js stdio
```

回环 Streamable HTTP 以及经过认证的远程模式记录在 [`docs/RUNNING.md`](docs/RUNNING.md)。远程 HTTP 和 Tunnel 模式要求 `auth.mode` 为 `bearer`、`cloudflare-access` 或 `oauth`。

![连接原理：Gemini 网页版经 Cloudflare Tunnel 连回本机](docs/images/architecture.png)

## MCP client 配置

```json
{
  "mcpServers": {
    "local-computer": {
      "command": "node",
      "args": ["/absolute/path/to/local-computer-mcp/dist/cli.js", "stdio"]
    }
  }
}
```

## 工具接口

已冻结的 MCP tools 为：

```text
fs_copy fs_create_directory fs_delete fs_edit_blocks fs_list fs_move
fs_read_media fs_read_text fs_stat fs_tree fs_write_file
search_more search_start search_stop
shell_kill shell_list shell_read shell_start shell_write
process_kill process_list system_info
```

schema、默认值、scopes、配额、审批和沙箱选项记录在 [`docs/CONFIG.md`](docs/CONFIG.md)。

## 安全模型

- 本地 stdio 使用可信本地所有者 subject。
- 回环 HTTP 使用可信本地 subject；远程 HTTP 和 Tunnel 需要身份认证。
- 每个 subject 拥有工具 scopes 和可选的 configured-root 子集。
- shell/search 会话按 subject 隔离，并具有按 subject 计算的配额。
- 速率限制和命令策略在工具执行前运行。
- 可选本地审批绑定 command/argv 边界、cwd、environment、subject 和有效期。
- 可选 Docker/Podman 沙箱只应用于 shell 会话；文件系统和搜索工具仍以 server 的 OS 身份运行。

本软件有意暴露强大的本地能力。请保持 roots 尽量窄，优先使用只读 roots，除非确有需要，否则不要授予远程 subject `fs:write` 或 `shell:run`，并且绝不要暴露未隔离的 home directory。详见 [`SECURITY.md`](SECURITY.md)。

## 参与贡献

欢迎提交 bug 报告、功能建议、文档改进和代码贡献。请阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)，使用 GitHub Issues，并遵守 [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)。

## 许可证

本项目基于 [Apache License 2.0](./LICENSE) 发布。

## English

The Gemini web app can't reach your computer. Install this MCP server and it can read your project files, edit code, and run commands.

`local-computer-mcp` runs on your own machine and exposes those capabilities to MCP clients: filesystem read/write, ripgrep-backed search, shell sessions, process management, and remote access through a Cloudflare Tunnel. Linux, macOS, and Windows on Node.js 22.12+, 22 tools in total.

[![CI](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

> Status: 1.0.0. The tool surface is frozen and security hardening is implemented for authentication, authorization, subject isolation, rate limits, command policy, optional approval, and optional container sandboxing. It is not an OS-level sandbox by itself.

The Gemini web app setup steps (OAuth client credentials) are in the "Gemini Cloud MCP setup guide" section of [`docs/RUNNING.md`](docs/RUNNING.md).

## Requirements

- Node.js 22.12+; Node.js 24 LTS is recommended.
- ripgrep (`rg`) on PATH, or configure `search.ripgrepPath`.
- `cloudflared` only for `tunnel --quick`.
- Docker or Podman only when enabling the optional shell sandbox.

## Install and build

```bash
git clone https://github.com/zulinliu/local-computer-mcp.git
cd local-computer-mcp
npm ci
npm run build
npm test
```

CI covers Ubuntu, macOS, and Windows on Node.js 22 and 24.

## Create a config

Create `~/.config/local-computer-mcp/config.jsonc` on Linux/macOS, or `%APPDATA%\local-computer-mcp\config.jsonc` on Windows:

```jsonc
{
  "server": { "name": "local-computer-mcp", "version": "1.0.0" },
  "roots": [
    { "name": "work", "path": "~/work", "mode": "rw" },
    { "name": "docs", "path": "~/Documents/reference", "mode": "ro" }
  ]
}
```

Run:

```bash
node dist/cli.js doctor
node dist/cli.js config validate
node dist/cli.js stdio
```

Loopback Streamable HTTP and authenticated remote modes are documented in [`docs/RUNNING.md`](docs/RUNNING.md). Remote HTTP and Tunnel modes require `auth.mode` to be `bearer`, `cloudflare-access`, or `oauth`.

![How it connects: the Gemini web app reaches your machine through a Cloudflare Tunnel](docs/images/architecture.png)

## MCP client configuration

```json
{
  "mcpServers": {
    "local-computer": {
      "command": "node",
      "args": ["/absolute/path/to/local-computer-mcp/dist/cli.js", "stdio"]
    }
  }
}
```

## Tool surface

The frozen MCP tools are:

```text
fs_copy fs_create_directory fs_delete fs_edit_blocks fs_list fs_move
fs_read_media fs_read_text fs_stat fs_tree fs_write_file
search_more search_start search_stop
shell_kill shell_list shell_read shell_start shell_write
process_kill process_list system_info
```

Schemas, defaults, scopes, quotas, approval, and sandbox options are documented in [`docs/CONFIG.md`](docs/CONFIG.md).

## Security model

- Local stdio uses the trusted local-owner subject.
- Loopback HTTP uses the trusted local subject; remote HTTP and Tunnel require authentication.
- Subjects have tool scopes and optional configured-root subsets.
- Shell/search sessions are isolated by subject and have per-subject quotas.
- Rate limits and command policy run before tool execution.
- Optional local approvals bind command/argv boundaries, cwd, environment, subject, and expiry.
- Optional Docker/Podman sandboxing applies only to shell sessions; filesystem and search tools still run with the server OS identity.

This software intentionally exposes powerful local capabilities. Keep roots narrow, prefer read-only roots, avoid granting remote subjects `fs:write` or `shell:run` unless required, and never expose an unisolated home directory. See [`SECURITY.md`](SECURITY.md).

## Contributing

Bug reports, feature proposals, documentation improvements, and code contributions are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md), use GitHub Issues, and follow the [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## License

Released under the [Apache License 2.0](./LICENSE).
