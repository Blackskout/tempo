"""Rebuild the portable owner report after reviewing data.js."""
from pathlib import Path
from base64 import b64encode
import re
root = Path(__file__).resolve().parent
def read(name):
    return (root / name).read_text(encoding="utf-8")
def embed(match):
    font = (root / match[1]).read_bytes()
    return 'url(data:font/woff2;base64,' + b64encode(font).decode() + ')'
css = re.sub(r'url\(([^)]+\.woff2)\)', embed, read('style.css'))
html = read('index.html').replace('<link rel="stylesheet" href="style.css">', '<style>' + css + '</style>')
for script in ('data.js', 'view.js'):
    html = html.replace(f'<script src="{script}"></script>', '<script>' + read(script) + '</script>')
(root / 'ТЕМП.html').write_text(html, encoding="utf-8")
