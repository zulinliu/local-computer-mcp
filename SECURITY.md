# Security Policy

中文 | [English](SECURITY.en.md)

## 支持的版本

1.0.0 和默认 `main` 分支受支持。报告回归前，请始终先更新到最新的 `main` 或 tagged release。

## 报告漏洞

安全漏洞**不要**通过公开 issue 报告。

在该仓库可用时，请使用 GitHub 的 private vulnerability reporting；否则通过 GitHub 私下联系 [@zulinliu](https://github.com/zulinliu)。请包含：

- 最小复现步骤以及受影响的 commit 或版本。
- 平台、shell、transport 和相关的非敏感配置。
- 预期行为、实际行为和安全影响。
- 已隐去凭证、tunnel 主机名、token 和个人路径的日志。

在公开披露或约定的 embargo 结束前，请留出审查时间。

## 部署安全

`local-computer-mcp` 可以读写文件并执行 shell 命令。部署建议：

- 将允许的 roots 保持得尽可能窄，并优先使用 `mode: "ro"`。
- 不需要远程 subject 时使用 stdio 或回环 HTTP。
- 每个远程 HTTP/Tunnel 模式都要求 bearer、Cloudflare Access 或 OAuth 身份认证。
- 只向每个 subject 授予必需的 scopes 和 configured roots。
- 优先使用独立的最低权限 OS/service 账户；filesystem/search 工具和非沙箱 shell 以 server 的 OS 身份运行。
- 保持 command policy 和 command approval 足够窄；`shell_write` 的 stdin 不会被 command policy 解析。
- 当 shell 命令需要额外隔离时，使用可选 Docker/Podman 沙箱，并在 [`docs/DESIGN.md`](docs/DESIGN.md) 中审查其限制。
- 不要通过公开 tunnel 暴露 home directory、credential store 或开发环境。

## 范围

安全范围包括身份认证、subject 授权、会话所有权、root 路径强制、资源控制、command policy/approval 逻辑、沙箱启动集成、secret redaction 和 transport 生命周期处理。内核/容器逃逸、可选组件中的依赖漏洞以及运行 server 的主机被入侵也应附带清晰的环境上下文报告；项目可能根据可复现影响进行 triage。
