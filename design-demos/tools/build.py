#!/usr/bin/env python3
"""把 dir-*.src.html 编译成自包含的单文件 HTML。

做了两件事：
1. 字体：按页面实际用到的字符，从 Google Fonts 取子集 woff2，base64 内嵌为 @font-face。
   字体清单写在源文件里的 <script type="application/json" id="font-manifest">。
2. 图片：把 __img:<相对 design-demos 的路径>__ 替换成 data URI。

用法：python3 tools/build.py dir-1.src.html [dir-2.src.html ...]
输出：同目录下去掉 .src 的同名文件。
"""

from __future__ import annotations

import base64
import hashlib
import html as htmlmod
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".font-cache"
UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
)
# 页面里没出现、但换行后可能需要的标点
EXTRA = "·—…“”‘’《》「」【】（）→←↑↓°×"
IMG_TOKEN = re.compile(r"__img:([^_]+)__")
MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml"}


def http_get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def collect_text(source: str) -> str:
    """页面里出现的全部字符（含 style/script，照顾 CSS content 里的字）。"""
    text = IMG_TOKEN.sub(" ", source)
    text = re.sub(r"<[^>]+>", " ", text)
    text = htmlmod.unescape(text)
    chars = {c for c in text if not c.isspace()}
    chars |= {chr(c) for c in range(0x20, 0x7F)}
    chars |= set(EXTRA)
    return "".join(sorted(chars))


def font_css(family: str, weights: list[int], text: str) -> str:
    query = urllib.parse.urlencode(
        {"family": f"{family}:wght@{';'.join(str(w) for w in weights)}", "text": text}
    )
    css = http_get(f"https://fonts.googleapis.com/css2?{query}").decode("utf-8")

    def inline(match: re.Match[str]) -> str:
        url = match.group(1)
        key = hashlib.sha1(url.encode()).hexdigest()[:16]
        cached = CACHE / f"{key}.woff2"
        if not cached.exists():
            cached.write_bytes(http_get(url))
        encoded = base64.b64encode(cached.read_bytes()).decode("ascii")
        return f"url(data:font/woff2;base64,{encoded})"

    return re.sub(r"url\((https://[^)]+)\)", inline, css)


def build(src_path: Path) -> Path:
    source = src_path.read_text(encoding="utf-8")
    manifest = re.search(
        r'<script type="application/json" id="font-manifest">(.*?)</script>', source, re.S
    )
    if not manifest:
        raise SystemExit(f"{src_path}: 缺少 font-manifest")
    if "<!--@fonts-->" not in source:
        raise SystemExit(f"{src_path}: 缺少 <!--@fonts--> 占位")

    fonts = json.loads(manifest.group(1))
    text = collect_text(source)
    faces = [font_css(family, weights, text) for family, weights in fonts.items()]

    def inline_img(match: re.Match[str]) -> str:
        rel = match.group(1)
        path = ROOT / rel
        mime = MIME.get(path.suffix.lower(), "application/octet-stream")
        return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")

    out = IMG_TOKEN.sub(inline_img, source)
    out = out.replace("<!--@fonts-->", "\n".join(faces))
    out_path = src_path.with_name(src_path.name.replace(".src.html", ".html"))
    out_path.write_text(out, encoding="utf-8")
    print(f"{out_path.relative_to(ROOT)}  {out_path.stat().st_size / 1024:.0f} KB  字体 {list(fonts)}")
    return out_path


def main(argv: list[str]) -> None:
    CACHE.mkdir(exist_ok=True)
    if not argv:
        raise SystemExit(__doc__)
    for arg in argv:
        build((ROOT / arg).resolve() if not Path(arg).is_absolute() else Path(arg))


if __name__ == "__main__":
    main(sys.argv[1:])
