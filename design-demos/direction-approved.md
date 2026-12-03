# direction-approved

## 吉祥物（ip-as-logo）

- 候选：A1–A6（pptoken / gpt-image-2.6-sunburst），B1–B3（jimu88 / gpt-image-2.5-sunburst）
- 用户选择原话：**"B2"**（2026-12-02）
- 定稿文件：`ip-candidates/B2.png`（1254×1254，右下探出，深灰蓝主体 + Gemini 蓝 `> <` + 淡青底）
- 用户此前口述的组合要求（原话）："就要 A1 的 > < 眼睛，但要 A5 的 Gemini 蓝配色"；"生图站点要换一下，换成jimu88"
- 备注：我在交付时倾向 B1（左下更贴边），用户选了 B2（右下）。以用户为准。B2 的主体偏中，导出 favicon 时按主体实际包围盒居中裁切，不按整图居中。

## 首屏视觉（huashu-design 三方向门）

- 2026-12-02 已展示三张完整版，用户选定 D5，见下方「定稿」。
  - D1 仪器面板：`shots/dir-1-1280x640.png`（源 `dir-1.src.html`）
  - D3 零形容词，吉祥物主角：`shots/dir-2-1280x640.png`（源 `dir-2.src.html`）
  - D5 纸面工程图，淡青晒图纸：`shots/dir-3-1280x640.png`（源 `dir-3.src.html`）
- 备选未做完整版：D2 对页、D4 终端窗、D6 文件柜，见 `directions.md`。
- 主设计师验收时改过 dir-3 的三处（文件树、标题断行、纸色）和 dir-1 的电源灯尺寸，记录在 `polish-log.md`「三版验收」。

## 定稿（2026-12-02）

- 用户选择原话：**"选D5"**（此前一句 "选右边终版"，经 pick.png 确认指最右一张）。
- 定稿文件：`dir-3.src.html` → `dir-3.html`，导出 `shots/dir-3-1280x640.png`（GitHub 社交预览）与 `shots/dir-3-1600x800.png`（README 首屏）。
- 纸色：用户以 "选右边终版" 认可淡青原色 `#CAECF2`；想换浅一档改 `:root` 的 `--paper` 与 `--grid`。
- 未选中的 D1、D3 保留为源文件与截图，不再继续打磨。

## favicon 处理（用户选 A，2026-12-02）

- 问题：B2 透明版在 32px 时 `> <` 蓝眼睛在白底上糊成点，深灰蓝主体在 GitHub 深色主题上对比度不足。
- 用户选择原话：**"A"**——favicon 保留原淡青底 `#CAECF2` 不透明，与 B2 原稿一致。
- 产物：`brand/favicon-32.png`、`brand/favicon-64.png`（不透明）；`brand/mascot-512/128/32.png`（透明，用于 README/社交预览/介绍图）。
