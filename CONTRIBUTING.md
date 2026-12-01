# Contributing to local-computer-mcp

[中文](#中文) | [English](#english)

## 中文

感谢你帮助改进 `local-computer-mcp`。本项目通过 GitHub Issues 和 pull requests 接受 bug 报告、文档改进、测试以及目标明确的功能提案。

## 前置条件

- Node.js 22 或 24。
- 使用仓库 lockfile 的 npm。
- 运行搜索测试需要 ripgrep。
- 只有在开发可选沙箱运行路径时才需要 Docker 或 Podman。

## 开发流程

1. Fork 仓库，或从 `main` 创建 feature branch。
2. 使用 `npm ci` 安装依赖。
3. 进行聚焦的修改，并同步更新文档和测试。
4. 运行：

```bash
npm run typecheck
npm test
npm run build
npm audit --omit=dev
```

5. 打开一个 pull request，说明问题、解决方案和验证证据。

CI 在 Ubuntu、macOS 和 Windows 上使用 Node.js 22 和 24 运行。除非某个平台限制已被明确声明并测试，否则修改不应依赖只在单一平台成立的行为。

## 设计与兼容性

- MCP tool 名称、input schemas、annotations 和 result shapes 是发布兼容性接口。破坏性变更需要记录在案的 major 或合适的 minor 版本升级，以及 release-notes 条目。
- 安全行为必须默认失败关闭（fail closed），保持 subject/session 隔离，并记录剩余风险。
- 不要把凭证、个人路径、私有主机名或真实 tunnel URL 加入测试、示例、日志或文档。

## Commit 与 pull request 期望

- 保持 commits 和 pull requests 聚焦；commit 标题优先使用祈使语气，例如 `fix: reject...`。
- 行为变更应包含测试，并在修复前先复现缺陷。
- 当用户可见行为变化时，同步更新 `README.md`、`docs/`、`CHANGELOG.md` 和 schema 相关文档。
- 在平台行为存在差异的地方，确保文本对 Linux/macOS 和 Windows 用户都清晰。

## 许可

提交贡献即表示你同意按照仓库的 [Apache License 2.0](LICENSE) 许可你的贡献。你在适用的范围内保留版权所有权，并授予项目依据该许可分发贡献的权利。

## English

Thank you for helping improve `local-computer-mcp`. This project accepts bug reports, documentation improvements, tests, and focused feature proposals through GitHub Issues and pull requests.

## Prerequisites

- Node.js 22 or 24.
- npm with the repository lockfile.
- ripgrep for search tests.
- Docker or Podman only when working on the optional sandbox runtime path.

## Development workflow

1. Fork the repository or create a feature branch from `main`.
2. Install dependencies with `npm ci`.
3. Make a focused change and update documentation and tests.
4. Run:

```bash
npm run typecheck
npm test
npm run build
npm audit --omit=dev
```

5. Open a pull request that describes the problem, solution, and validation evidence.

CI runs on Ubuntu, macOS, and Windows with Node.js 22 and 24. A change should not rely on behavior that works on only one platform unless that limitation is explicit and tested.

## Design and compatibility

- The MCP tool names, input schemas, annotations, and result shapes are release compatibility surfaces. Breaking changes require a documented major or appropriate minor version bump and a release-notes entry.
- Security behavior must fail closed, preserve subject/session isolation, and document residual risk.
- Do not add credentials, personal paths, private hostnames, or real tunnel URLs to tests, examples, logs, or documentation.

## Commit and pull request expectations

- Keep commits and pull requests focused; prefer imperative commit subjects such as `fix: reject...`.
- Include tests for behavior changes and reproduce defects before fixing them.
- Update `README.md`, `docs/`, `CHANGELOG.md`, and schema-related documentation together when user-facing behavior changes.
- Ensure text is clear for both Linux/macOS and Windows users where platform behavior differs.

## Licensing

By contributing, you agree that your contributions are licensed under the repository's [Apache License 2.0](LICENSE). You retain copyright ownership where applicable and grant the project the right to distribute your contribution under that license.
