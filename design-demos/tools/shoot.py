#!/usr/bin/env python3
"""把固定画布的单文件 HTML 截成 PNG。

画布尺寸取 <html data-canvas="1280x640">；导出尺寸取 data-exports="1280x640,1600x800"。
先按 2 倍像素渲染，再用 LANCZOS 缩到各个导出尺寸。

用法：python3 tools/shoot.py dir-1.html [dir-2.html ...]
输出：shots/<名字>@2x.png、shots/<名字>-<宽>x<高>.png
"""

from __future__ import annotations

import asyncio
import io
import re
import sys
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "shots"


def parse_attrs(source: str) -> tuple[tuple[int, int], list[tuple[int, int]]]:
    tag = re.search(r"<html[^>]*>", source, re.S).group(0)
    canvas = re.search(r'data-canvas="(\d+)x(\d+)"', tag)
    exports = re.search(r'data-exports="([^"]+)"', tag)
    if not canvas:
        raise SystemExit("缺少 data-canvas")
    size = (int(canvas.group(1)), int(canvas.group(2)))
    export_list = [tuple(int(n) for n in item.split("x")) for item in exports.group(1).split(",")] if exports else []
    return size, export_list  # type: ignore[return-value]


async def shoot(path: Path) -> None:
    source = path.read_text(encoding="utf-8")
    (width, height), exports = parse_attrs(source)
    SHOTS.mkdir(exist_ok=True)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch()
        page = await browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=2)
        await page.goto(path.resolve().as_uri(), wait_until="load")
        await page.evaluate("document.fonts.ready")
        await page.wait_for_timeout(300)
        scroll = await page.evaluate(
            "[document.documentElement.scrollWidth, document.documentElement.scrollHeight]"
        )
        if scroll != [width, height]:
            print(f"  注意：页面实际尺寸 {scroll}，画布 {(width, height)}，有溢出或留白")
        raw = await page.screenshot(full_page=False, type="png")
        await browser.close()

    name = path.stem
    hi = Image.open(io.BytesIO(raw)).convert("RGB")
    at2x = SHOTS / f"{name}@2x.png"
    hi.save(at2x, optimize=True)
    print(f"{at2x.relative_to(ROOT)}  {hi.size[0]}x{hi.size[1]}  {at2x.stat().st_size / 1024:.0f} KB")
    for w, h in exports:
        out = SHOTS / f"{name}-{w}x{h}.png"
        hi.resize((w, h), Image.LANCZOS).save(out, optimize=True)
        size_kb = out.stat().st_size / 1024
        flag = "" if size_kb < 1024 or (w, h) == (width * 2, height * 2) else "  超过 GitHub 社交预览的 1 MB 上限"
        print(f"{out.relative_to(ROOT)}  {size_kb:.0f} KB{flag}")


def main(argv: list[str]) -> None:
    if not argv:
        raise SystemExit(__doc__)
    for arg in argv:
        path = Path(arg)
        asyncio.run(shoot(path if path.is_absolute() else (ROOT / path).resolve()))


if __name__ == "__main__":
    main(sys.argv[1:])
