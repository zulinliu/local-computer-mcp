# local-computer-mcp

[![local-computer-mcp：让 Gemini 读写你电脑上的文件、跑终端命令](docs/images/hero.png)](docs/images/hero.png)

中文 | [English](README.en.md)

[![CI](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/zulinliu/local-computer-mcp/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

Gemini 网页版碰不到你的电脑。装上这个 MCP server，它就能读你的项目文件、改代码、跑命令。

`local-computer-mcp` 跑在你自己的电脑上，把这些能力开放给 MCP 客户端：文件读写、基于 ripgrep 的全文搜索、shell 会话、进程管理，以及 Cloudflare Tunnel 远程访问。Linux、macOS、Windows，Node.js 22.12+，共 22 个工具。

> 状态：稳定版 1.1.2。工具接口已冻结，身份认证、授权、subject 隔离、速率限制、命令策略、可选审批和可选容器沙箱等安全加固已实现。它本身并不是 OS 级沙箱。`main` 上的未发布改动见 [`CHANGELOG.md`](CHANGELOG.md) 的 `Unreleased`。

Gemini 网页版的接入步骤（OAuth 客户端凭证）见 [`docs/RUNNING.md`](docs/RUNNING.md) 的「Gemini Cloud MCP 连接指南」。

## 项目文档

- 运行、stdio/HTTP、Cloudflare Tunnel：[`docs/RUNNING.md`](docs/RUNNING.md)
- 配置、认证、scopes、审批和沙箱：[`docs/CONFIG.md`](docs/CONFIG.md)
- 设计基线与历史快照：[`docs/DESIGN.md`](docs/DESIGN.md)
- 验证记录：[`docs/VALIDATION.md`](docs/VALIDATION.md)
- 发版流程：[`docs/RELEASING.md`](docs/RELEASING.md)
- 版本历史：[`CHANGELOG.md`](CHANGELOG.md)；详细发布说明：[`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md)
- 治理与贡献：[`AUTHORS.md`](AUTHORS.md)、[`GOVERNANCE.md`](GOVERNANCE.md)、[`CONTRIBUTING.md`](CONTRIBUTING.md)、[`SECURITY.md`](SECURITY.md)、[`SUPPORT.md`](SUPPORT.md)
- Agent 工作入口：[`AGENTS.md`](AGENTS.md)；完整上下文：[`docs/AGENT_CONTEXT.md`](docs/AGENT_CONTEXT.md)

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

完整发布检查：

```bash
npm run release:check
```

## 创建配置

在 Linux/macOS 上创建 `~/.config/local-computer-mcp/config.jsonc`，或在 Windows 上创建 `%APPDATA%\local-computer-mcp\config.jsonc`：

工作区范围由 `roots` 显式决定；代码不会自动把整个 home directory 当作默认工作区。

```jsonc
{
  "server": { "name": "local-computer-mcp", "version": "1.1.2" },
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

本软件会让工具继承当前系统用户的权限。请保持 roots 尽量窄，优先使用只读 roots，除非确有需要，否则不要授予远程 subject `fs:write` 或 `shell:run`，并且绝不要暴露未隔离的 home directory。详见 [`SECURITY.md`](SECURITY.md)。

## 参与贡献

欢迎提交 bug 报告、功能建议、文档改进和代码贡献。请阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)，使用 GitHub Issues，并遵守 [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)。

## 许可证

本项目基于 [Apache License 2.0](./LICENSE) 发布。
