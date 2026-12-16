from pathlib import Path
import base64,re,os
root=Path(__file__).parent
deps=Path(os.environ.get('FIT_DEMO_DEPS',root/'node_modules'))
def data(p,mime):
 return 'data:'+mime+';base64,'+base64.b64encode(p.read_bytes()).decode()
s=(root/'template.html').read_text().replace('/*paired*/',(root/'sync.js').read_text())
s=s.replace('/*photos*/',(root/'photos.css').read_text()).replace('/*gallery*/',(root/'photos.js').read_text())
fonts=''
for weight in (500,700,800):
 for lang,ran in [('latin','U+0000-03FF,U+2000-206F,U+20BD'),('cyrillic','U+0400-052F')]:
  u=data(deps/f'@fontsource/manrope/files/manrope-{lang}-{weight}-normal.woff2','font/woff2')
  fonts+=f'@font-face{{font-family:Manrope;font-weight:{weight};src:url({u});unicode-range:{ran}}}'
s=s.replace('/*fonts*/',fonts)
for i,p in enumerate(sorted((root/'assets').glob('*.jpg'))):
 s=s.replace(f'PHOTO{i}',data(p,'image/jpeg'))
icons=''
for n in 'users user-round check house dumbbell clipboard-list clipboard-check chevron-right chevron-left chevron-down arrow-right arrow-up-right plus x bell utensils apple send play clock-3 circle-check calendar-days rotate-ccw columns-2 flame message-circle pencil save trash-2 camera file-text arrow-left eye activity list-checks check-check notebook-pen image upload circle-help biceps-flexed'.split():
 svg=(deps/f'lucide-static/icons/{n}.svg').read_text()
 icons+=f'<symbol id="i-{n}" viewBox="0 0 24 24">'+svg.split('<svg')[1].split('>',1)[1].split('</svg>')[0]+'</symbol>'
(root/'index.html').write_text(s.replace('<!--icons-->',icons))
