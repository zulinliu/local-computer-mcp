# design-demos 工具链

三张介绍图都是固定画布的单文件 HTML。源文件 `dir-N.src.html` 经过 `build.py` 变成自包含的 `dir-N.html`，再用 `shoot.py` 截成 PNG。

```bash
cd design-demos
python3 tools/build.py dir-1.src.html        # 字体子集 + 图片 base64 内嵌 → dir-1.html
python3 tools/shoot.py dir-1.html            # → shots/dir-1@2x.png、shots/dir-1-1280x640.png、shots/dir-1-1600x800.png
```

## 源文件必须包含的东西

```html
<html lang="zh-CN" data-canvas="1280x640" data-exports="1280x640,1600x800">
<script type="application/json" id="font-manifest">
{"IBM Plex Mono": [400, 500], "Noto Sans SC": [400, 700]}
</script>
<style>
<!--@fonts-->   /* 编译时替换成 @font-face，位置放在其他规则之前 */
</style>
<img src="__img:brand/mascot-512.png__">   <!-- 路径相对 design-demos/ -->
```

- `html`、`body` 都设 `width:1280px; height:640px; margin:0; overflow:hidden`，页面不能出现滚动条，`shoot.py` 发现实际尺寸和画布不一致会提示。
- 字体只能用 `brand-spec.md` 列出的五种：Noto Sans SC、Noto Serif SC、IBM Plex Mono、Noto Sans Mono、Courier Prime。字体子集按页面实际用字截取，改了文案要重新 build。
- 不需要联网加载任何东西，没有 CDN，没有外部图片。

## 体检与打磨

```bash
HD=huashu-design skill 目录
python3 "$HD/scripts/design_lint.py" check dir-1.html --viewport 1280x640 --min-body 14 --min-label 12
python3 "$HD/scripts/polish.py" shot dir-1.html --viewport 1280x640   # 截图进 polish/dir-1/round-N/，并在 polish-log.md 追加记录
python3 "$HD/scripts/ref_card.py" compare --ref ref-board-2.jpg --mine shots/dir-2@2x.png --out refs/card-dir-2.jpg
```

`polish.py` 会在 `design-demos/polish-log.md` 里追加一个空白记录，看到的问题和改动写进对应条目。三个人同时写这个文件时，只追加，不改别人的段落。

## 文件

| 文件 | 作用 |
|---|---|
| `build.py` | 字体子集内嵌、图片内嵌，产出单文件 HTML |
| `shoot.py` | 按 2 倍像素截图，再缩出各个导出尺寸，提示是否超过 1 MB |
| `.font-cache/` | 字体子集缓存，不入库 |
