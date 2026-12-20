"""Rebuild the portable report with content already present in the HTML."""
from pathlib import Path
from base64 import b64encode
import json
import re
from subprocess import run

root = Path(__file__).resolve().parent


def read(name):
    return (root / name).read_text(encoding="utf-8")


def data_url(name, media_type):
    payload = b64encode((root / name).read_bytes()).decode('ascii')
    return f'data:{media_type};base64,{payload}'


scripts = {name: read(name) for name in ('data.js', 'render.js', 'view.js')}
report_markup = run(
    ['node'],
    input=scripts['data.js'] + '\n' + scripts['render.js'] + '\nconsole.log(JSON.stringify(renderReport()))\n',
    encoding='utf-8', capture_output=True, check=True,
)
content = json.loads(report_markup.stdout)
css = re.sub(r'url\(([^)]+\.woff2)\)',
             lambda match: f'url({data_url(match[1], "font/woff2")})', read('style.css'))
html = re.sub(r'<!-- render:([\w-]+) -->', lambda match: content[match[1]], read('index.html'))
html = html.replace('<link rel="stylesheet" href="style.css">', '<style>' + css + '</style>')
html = re.sub(r'(?<=src=")screens/[\w-]+\.jpg(?=")',
              lambda match: data_url(match[0], 'image/jpeg'), html)
for name, source in scripts.items():
    html = html.replace(f'<script src="{name}"></script>', '<script>' + source + '</script>')
(root / 'ТЕМП.html').write_text(html, encoding="utf-8")
