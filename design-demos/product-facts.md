# product-facts · 事实清单

> 按窄桥 0 整理。涉及版本、能力、竞品状态的事实只写核实过的，标注核实方式与日期。

## 本项目

- 名字：`local-computer-mcp`。用户 2026-12-02 明确决定**不改名**，理由："比较贴合实际情况，工具属性"。
- 代码版本：`package.json` = `0.2.0`（核实：`cat package.json`）。README 状态行仍写 `0.1.0 release candidate`，tag 停在 `v0.2.0`。三处不一致，待 1.0.0 对齐。
- CI：`main` 最近一轮成功（核实：`gh run list`，2026-12-02 18:04 Asia/Shanghai，三平台 × Node 22/24）。
- 工具面：22 个 MCP tools（`fs_*` ×11、`shell_*` ×5、`search_*` ×3、`process_*` ×2、`system_info` ×1）。核实方式：`grep` 冻结清单 `test/mcpClient.test.ts`，去重后 22 个，2026-12-02。
- `doctor` 真实输出：JSON 文档，`ok` 加 9 项检查（platform / node / root:home / ripgrep / shell / cloudflared / auth / oauth / storage）。核实方式：`node dist/cli.js doctor`，2026-12-02。`assets/doctor-real.txt` 是上一轮整理的摘要表，只取了 5 项，不是原样输出。真实输出里带作者本机的路径和域名（`~/...`、`mcp.example.com`、linuxbrew 下的 rg 路径），公开物料里不出现。
- GitHub 社交预览：PNG/JPG/GIF，小于 1 MB，至少 640×320，推荐 1280×640。核实方式：docs.github.com「Customizing your repository's social media preview」，2026-12-02。
- GitHub README 正文栏宽度：838px（1440 视口，DPR 1）。核实方式：Playwright 打开 竞品 A 量 `article` 宽度，2026-12-02。
- 认证模式：`none` / `bearer` / `cloudflare-access` / `oauth`（OAuth 2.1 authorization_code + PKCE + DCR + client_credentials）。
- Gemini 网页版 Cloud MCP 已实测连通（用户确认"终于连接成功了"，2026-12-02）。路径：`oauth create-client` 生成 Client ID/Secret → Gemini Cloud MCP 表单填写 → `grant_type=client_credentials`。
- 仓库现状（核实：`gh api repos/...`）：Discussions 关闭，无 social preview，无任何图片资产，About 为一句技术描述，13 个 topics。
- 没有的能力（不能在门面里暗示有）：agentic loop（多步自主执行在客户端侧）、交互式权限弹窗 UI、项目记忆文件。

## 定位（用户 2026-12-02 口述，原话要点）

- "解决 Gemini 客户端没办法使用像 竞品 B 这种 agent 读写文件、使用终端的能力"
- "不对标，只解释提供能力和适配场景"
- 实际应用场景 = Gemini 客户端网页版，解决其"无法读取工作环境"的问题。
- 安全"不用着重写，可以提一些注意事项"。
- 读者：Gemini 网页版用户优先（Q5-A），同时兼顾通用 MCP 客户端用户（Q5-B）。
- 标题方向：A（补能力：让 Gemini 读写你电脑上的文件、跑终端命令）+ C（场景：Gemini 网页版现在能直接改你本地的项目了）。

## 同类参照（亲眼看过，参考板在 `design-demos/ref-board*.jpg`）

| 项目 | ★ | About 第一句的方式 | 门面做法 |
|---|---|---|---|
| 竞品 A | 万级 | 定义品类："agentic coding tool that lives in your terminal" | 纯字母标，无角色 |
| 竞品 B | 万级 | 定义品类："Lightweight coding agent that runs in your terminal" | 纯字母标，无角色 |
| 竞品 C | 万级 | 一句大白话列能力："gives it terminal control, file system search and diff file editing" | 字母标 "DC"，topics 含 `gemini-cli-extension`，有 `screenshots/`、`testimonials/` 目录但首页不放图 |
| 竞品 D | 万级 | 定义品类："The fullstack MCP framework" | 字母标 |
| 竞品 E | 千级 | 定义品类 | 云朵标，不用角色 |
| 竞品 F | 千级 | 功能描述 | 已 archived |
| 竞品 G | 万级 | "LLM inference in C++" | 动物名来自模型名 LLaMA，非设计吉祥物，首页几乎不用 |

**从参照得出的事实**：这个品类没有一个头部项目靠萌系角色撑门面；About 第一句全是"是什么/干什么"，零形容词；`ref_card.py measure` 量 竞品 C 页面：白底占 80%，彩色面积 0%，信息密度均匀。

**推论（判断，非事实）**：所以介绍图在这个品类不是标配，做少了显得跟风营销页，做准了才是差异。吉祥物要做就得"像工具不像玩具"。

## 未能核实

- 竞品 C 的 README 正文（GitHub 反爬，`ref_board.py` 未截到）。
- Gemini 网页版 Cloud MCP 的官方文档对 `client_credentials` 的支持说明（用户实测可用，但没拿到 Google 的书面表述）。
