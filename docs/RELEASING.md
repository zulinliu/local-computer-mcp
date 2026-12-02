# 发版流程 | Release Process

[中文](#中文) | [English](#english)

## 中文

### 版本号规则

遵循 [Semantic Versioning](https://semver.org/)（`MAJOR.MINOR.PATCH`）：

- **MAJOR**：不兼容的 API/工具面/配置变更。
- **MINOR**：向后兼容的新功能或工具。
- **PATCH**：向后兼容的缺陷修复或文档更新。

当前版本以 `package.json` 的 `version` 字段为准。

### 发版步骤

1. 确认 `main` 分支 CI 通过（Ubuntu/macOS/Windows × Node.js 22/24）。
2. 更新 `package.json` 中的 `version` 字段。
3. 更新 `CHANGELOG.md`：
   - 在文件顶部新增版本条目：`## [<version>] - <日期>`，中文在前、英文在后，分类遵循 Keep a Changelog。
   - 需要展开的版本再在 `docs/RELEASE_NOTES.md` 顶部补详细说明（`## <version> - <日期>`），并在 CHANGELOG 条目里互链。
4. 提交并推送：`git commit -m "chore: 发布 v<version>"`。
5. 创建 tag 并推送：
   ```bash
   git tag -a v<version> -m "release: v<version>"
   git push origin v<version>
   ```
6. GitHub Actions 会自动执行：
   - 三平台 × 双 Node 版本回归。
   - GitHub Release（提取 CHANGELOG.md 里对应 `## [<version>]` 的条目作为说明）。

### 发版检查清单

- [ ] `package.json` 版本号已更新。
- [ ] `CHANGELOG.md` 已包含新版本条目（中文 + 英文）；需要展开时同步 `docs/RELEASE_NOTES.md`。
- [ ] CI 已通过（三平台 × 双 Node 版本）。
- [ ] tag 已推送到 GitHub。
- [ ] GitHub Release 已创建。
- [ ] 本包声明为 `private`，不从 npm 发布；用户按 README 从源码安装。

### 提交消息规范

使用 [Conventional Commits](https://www.conventionalcommits.org/) 格式，描述使用中文：

```
<类型>: <中文描述>

[可选正文：补充说明]

[可选脚注：Breaking Change 等]
```

允许的类型：`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`。

示例：
```
feat: 添加文件搜索分页功能
fix: 修复 Windows 路径分隔符解析
docs: 更新配置文档中沙箱部分
```

## English

### Versioning

Follows [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`):

- **MAJOR**: incompatible API/tool-surface/config changes.
- **MINOR**: backward-compatible new features or tools.
- **PATCH**: backward-compatible bug fixes or documentation updates.

The current version is tracked by the `version` field in `package.json`.

### Release steps

1. Ensure CI passes on `main` (Ubuntu/macOS/Windows × Node.js 22/24).
2. Update the `version` field in `package.json`.
3. Update `CHANGELOG.md`:
   - Add a new entry at the top of the file: `## [<version>] - <date>`, Chinese first, English second, following Keep a Changelog categories.
   - For versions that need expanded notes, also add a detailed entry at the top of `docs/RELEASE_NOTES.md` (`## <version> - <date>`) and cross-link it from CHANGELOG.
4. Commit and push: `git commit -m "chore: 发布 v<version>"`.
5. Create and push a tag:
   ```bash
   git tag -a v<version> -m "release: v<version>"
   git push origin v<version>
   ```
6. GitHub Actions will automatically:
   - Run regression on 3 platforms × 2 Node versions.
   - Create a GitHub Release (using the corresponding CHANGELOG.md entry as notes).

### Release checklist

- [ ] `package.json` version updated.
- [ ] `CHANGELOG.md` contains the new version entry (Chinese + English); sync `docs/RELEASE_NOTES.md` when expanded notes are needed.
- [ ] CI passed (3 platforms × 2 Node versions).
- [ ] Tag pushed to GitHub.
- [ ] GitHub Release created.
- [ ] This package is declared `private` and is not published to npm; users install from source per the README.

### Commit message convention

Use [Conventional Commits](https://www.conventionalcommits.org/) format with Chinese descriptions:

```
<type>: <Chinese description>

[optional body: additional context]

[optional footer: Breaking Change etc.]
```

Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

Examples:
```
feat: 添加文件搜索分页功能
fix: 修复 Windows 路径分隔符解析
docs: 更新配置文档中沙箱部分
```
