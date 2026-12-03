# AGENTS.md

## 项目定位

`local-computer-mcp` 是运行在本机的 MCP server，让 Gemini 网页版等 MCP 客户端读写文件、全文搜索、执行 shell 和管理进程。主场景是 Gemini 网页版经 Cloudflare Tunnel 连回本机。

## 当前状态

- 稳定版是 `v1.1.2`。`main` 可能包含发布后的治理或文档改动，未发布内容以 `CHANGELOG.md` 的 `Unreleased` 为准。
- 工具面冻结为 22 个 tools，清单见 `README.md`。
- 远程模式必须使用 `bearer`、`cloudflare-access` 或 `oauth` 认证；本项目不是 OS 级沙箱。
- 唯一作者是 `zulinliu <20635344+zulinliu@users.noreply.github.com>`；`npm run check:author` 会拒绝其他 Git author、committer、tagger 或共享作者署名。

## 按任务先读

- 配置、认证、安全策略：`docs/CONFIG.md`，再读 `src/config/`、`src/security/` 和对应测试。
- 运行、远程访问、Cloudflare Tunnel：`docs/RUNNING.md`，再读 `src/cli.ts`、`src/server.ts`、`src/transport/tunnel.ts`。
- 文件系统、路径守卫与文本编辑：`src/fs/`（`pathGuard.ts`、`text.ts`、`fsTools.ts`）、`src/utils/fsPaths.ts`。
- 搜索与 ripgrep 封装：`src/search/`（`searchManager.ts`、`searchTools.ts`）。
- Shell、沙箱、进程与平台差异：`src/shell/`（含 `envGuard.ts`、`sandbox.ts`）、`src/system/`，并检查 `docs/RUNNING.md` 的平台说明。
- 审计脱敏与诊断检查：`src/audit/auditLogger.ts`、`src/diagnostics/`。
- 发布、版本、CI：`docs/RELEASING.md`、`CHANGELOG.md`、`.github/workflows/`。
- 作者、治理、贡献、安全：`AUTHORS.md`、`GOVERNANCE.md`、`CONTRIBUTING.md`、`SECURITY.md`；检查 `scripts/check-author.mjs`。
- 设计决策、迭代脉络、事故记录：`docs/AGENT_CONTEXT.md`。
- 历史设计快照：`docs/DESIGN.md`、`docs/IMPLEMENTATION_PLAN.md`；验证证据：`docs/VALIDATION.md`。
- 品牌和介绍图：`design-demos/`；成品在 `docs/images/`。

## 常用命令

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run check:author
npm run release:check
node dist/cli.js doctor --config /absolute/path/to/config.jsonc
```

## 硬约束

- 不自动 commit、push、force push、删除 refs 或改写历史；用户明确要求才做。
- 不把真实 token、client secret、私钥、个人路径或真实 tunnel 域名写进代码、文档、测试或日志；示例统一用 `mcp.example.com`。
- 人类阅读文档保持中英双文件；Agent 文档保持中文单文件，除非用户另行要求。
- 远程暴露必须保持认证和最小 roots；代码要求显式配置 `roots`，不会自动把 home directory 当默认工作区。
- 静态 Bearer token、subject configuration 和 OAuth token store 在启动时加载；`clientStoreFile` 只自动吸收新增 client，已有 client 的修改或撤销仍需重启。
- 安全不变量（修改前必须保持）：
  - OAuth 2.1 默认关闭公开 DCR（`auth.oauth.allowDynamicRegistration: false`）；即使显式开启也仅签发无 `client_secret` 的公开 PKCE 客户端且禁止用于 `client_credentials`；`/authorize/consent` 必须强制本机操作员确认码（或 `consentSecret`）、CSRF 校验、3 次错误销毁、POST body 提交与纯文本错误响应。
  - `shell_start` 必须经 `src/shell/envGuard.ts` 拦截高危宿主/运行时环境变量；容器沙箱绝不把 caller `env` 注入宿主机 `docker`/`podman` 进程环境，仅通过 `0600` 临时 `--env-file` 传入容器，并默认启用 `--cap-drop ALL` 与 `--security-opt no-new-privileges`。
  - `search_start` 必须经 `buildRipgrepArgs` 使用 `--` 隔断模式/路径并用 `--glob=` 绑定参数，防止 ripgrep 选项注入。
  - HTTP 服务必须保持 `hostHeaderValidation`（`http.allowedHosts` + 回环/OAuth/Quick Tunnel 自动放行）与 `express.json({ limit: "10mb" })`，不要回退到 SDK 默认 100 KiB 解析器。
  - 测试必须在 `finally` 中彻底清理后台子进程组与临时目录，不得在宿主机遗留孤儿进程。
- 历史 tag `v0.2.0` 的 Release 失败来自旧测试，不代表当前 `main`；不要为让旧 tag 变绿而改写历史代码。

## 完成标准

- 运行 `npm run release:check`；它覆盖 typecheck、build、test、npm pack 和作者检查。
- 同步更新受影响的 README、docs、CHANGELOG；用户可见行为变化写双语 changelog。
- 交付前确认没有敏感信息、没有未解释的跳过测试、没有把历史快照当成当前状态。
