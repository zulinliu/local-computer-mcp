# 介绍图三方向 · 共用任务书

每个方向一个独立的设计师，只做自己那张。三人同时开工，互不参考。

## 项目是什么

一个装在用户自己电脑上的 MCP server，把本机的文件读写、全文搜索、终端命令、进程开放给 MCP 客户端。最主打的场景：Gemini 网页版本来碰不到用户的电脑，配上它之后能读项目、改文件、跑命令。项目名不改，叫 `local-computer-mcp`。气质要像工具，不像玩具，不吆喝。

仓库是本地的 `local-computer-mcp`，设计产物都在其中的 `design-demos/`。

## 先读这些，只读这些

1. `huashu-design skill 目录/SKILL.md` 里「窄桥」的第 5 条（模板装饰与诚实内容）和第 6 条（打磨环）
2. `design-demos/spec.md`
3. `design-demos/copy.md`，文案和数值只能从这里取
4. `design-demos/brand-spec.md`，资产、色板、字体、禁区
5. `design-demos/directions.md` 里属于你的那张方向卡
6. `design-demos/tools/README.md`，怎么编译、截图、体检
7. `huashu-design skill 目录/references/polish-loop.md`，怎么看自己的截图

用看图工具亲眼打开 `design-demos/brand/mascot-512.png` 和 `design-demos/brand/mascot-check.png`，弄清吉祥物长什么样、在深底上是什么表现。

## 交付

```bash
cd local-computer-mcp 仓库/design-demos
HD=huashu-design skill 目录
python3 tools/build.py dir-N.src.html      # → dir-N.html，自包含
python3 tools/shoot.py dir-N.html          # → shots/dir-N@2x.png、-1280x640.png、-1600x800.png
python3 "$HD/scripts/polish.py" shot dir-N.html --viewport 1280x640
python3 "$HD/scripts/design_lint.py" check dir-N.html --viewport 1280x640 --min-body 14 --min-label 12
```

至少一轮完整的打磨环。`polish.py` 截的图在 `polish/dir-N/round-1/`，用看图工具打开原尺寸截图，写下最伤的三处，改掉，重新 build 和 shoot，再看一次。三处写进 `design-demos/polish-log.md` 里脚本刚追加的那条记录下面。第一轮发现的是结构性问题（一眼是模板、主角素材缺席、标题读不出来），就做第二轮。

## 硬约束

- 画布 1280×640，`html` 和 `body` 固定尺寸，没有滚动条。
- 文案只能来自 `copy.md`。可以省略，不能改写数值，不能加内容。
- Gemini、Cloudflare 只用文字提到。不放它们的 logo，不画 Gemini 的界面。不出现 竞品 A、竞品 B 字样。
- 吉祥物只能引用 `__img:brand/mascot-512.png__` 或 128 版，不重画、不改色、不拉伸、不加描边。深色底上要给它垫一块 `#CAECF2` 的圆角方块。
- 字体只用 brand-spec 列的五种。字号下限按画布像素算：标签 12px，正文 14px，主标题 56px。正文对比度不低于 4.5:1。Gemini 蓝 `#4E8EE8` 在白底上只能用于大字和线条，小字用 `#2B66C4`。
- 不要这些东西：emoji 图标、渐变、发光、按钮尾巴的箭头、标题上方的全大写小标签、不是序列的 01/02/03 编号、圆角卡片堆叠、阴影。
- 文件编辑用 `apply_patch`。删文件用 `rm`，不带 `-f`。不要 `git commit`。
- 不改 `brand/`、`tools/`、`spec.md`、`copy.md`、`brand-spec.md`、`directions.md`、`product-facts.md`，不碰别人的 `dir-*` 文件。工具链有 bug 就在回复里说明，不自己改。
- 不联网下载图片，不生成图片。这张图需要的唯一位图就是吉祥物，其余都用 HTML 和 CSS 画。
- `polish-log.md` 三个人同时写。只往里追加自己的内容，不改别人的段落。

## 最后回复

1. 截图路径
2. 这版的设计一句话：骨架、主角素材、胆量花在哪
3. 每一轮打磨看到的最伤三处和改法，lint 结果
4. 做了的假设、拿不准的地方、需要主设计师或用户决定的事
