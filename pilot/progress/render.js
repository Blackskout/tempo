const labels = ['Готово', 'Проверить', 'Предстоит', 'Сброс', 'Ограничение']
const group = index => items.filter(row => row[0] === index)
const ready = index => group(index).filter(row => row[1] === 0).length
const first = group(0).find(row => row[1] === 1) || items.find(row => row[1] !== 0) || items[0]
const esc = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]))

function renderTrack() {
  const done = ready(0), total = group(0).length
  const oval = (r, attrs) => `<rect x="${-102-r}" y="${-r}" width="${204+2*r}" height="${2*r}" rx="${r}" fill="none" ${attrs}/>`
  const lines = Array.from({length:7}, (_,i) => oval(80+i*11,'stroke="#555c55" stroke-width="1"')).join('')
  return `<title id="track-title">Готово ${done} из ${total} пунктов KMP</title>
<defs><linearGradient id="lane" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#86bd37"/><stop offset=".6" stop-color="#c0fa57"/><stop offset="1" stop-color="#ddff91"/></linearGradient></defs>
<g transform="translate(260 119) rotate(-13) skewX(-15) scale(1 .69)">
${Array.from({length:7},(_,i)=>oval(143,`transform="translate(0 ${24-i*3})" stroke="#${i%2?'222624':'313731'}" stroke-width="7"`)).join('')}
${oval(112,'stroke="#202522" stroke-width="67"')}${lines}
${oval(113,`stroke="url(#lane)" stroke-width="11" pathLength="${total}" stroke-dasharray="${done} ${total-done}" stroke-dashoffset="-${total-done}"`)}
${Array.from({length:13},(_,i)=>`<path d="M${-96+16*i} 82v${i%3?7:13}" stroke="#adb4aa" stroke-width="2"/>`).join('')}
<path d="M-102 -147v68M-97 -147v68" stroke="#eee" stroke-width="2"/>
</g>
<g font-family="Manrope,sans-serif" text-anchor="middle" fill="#f7f9f4"><text x="260" y="126" font-weight="800" font-size="44">${done} из ${total}</text><text x="260" y="150" font-size="14" fill="#b9c0b9">пунктов KMP готово</text></g>`
}

function renderDetails(row) {
  const [, status, title, , body, source] = row
  const sourceLabel = status === 0 ? 'Где проверено' : status === 1 ? 'Что известно' : 'Основание'
  return `<small class="s${status}">${labels[status]}</small><h3>${esc(title)}</h3><p>${esc(body)}</p><p class="proof"><b>${sourceLabel}</b>${esc(source)}</p>`
}

function renderReport() {
  const nextChange = roadmap[0].items.find(item => !item.done)
  return {
    'report-date': esc(snapshot.date),
    'lead': esc(snapshot.lead),
    'meta': esc(`${snapshot.tests} · срез ${snapshot.commit}`),
    'track': renderTrack(),
    'roadmap-next-title': esc(nextChange?.title ?? 'Приоритетные правки готовы'),
    'roadmap-next-description': esc(nextChange?.why ?? ''),
    'roadmap-groups': roadmap.map(category => `
      <details class="roadmap-group ${esc(category.id)}" open>
        <summary><span><b>${esc(category.title)}</b><span>${esc(category.summary)}</span></span></summary>
        <ol>${category.items.map(item => `
          <li><h3>${esc(item.title)}</h3><p>${esc(item.why)}</p>
          <p class="roadmap-check"><b${item.done ? ' class="s0"' : ''}>${item.done ? 'Готово' : category.id === 'must' ? 'Критерий готовности' : 'Когда вернуться'}</b>${esc(item.check)}</p></li>`).join('')}</ol>
      </details>`).join(''),
    'status-fallback': stages.map((title, index) => `
      <section class="status-stage" aria-labelledby="status-stage-${index}">
        <div class="bar"><h2 id="status-stage-${index}">${esc(title)}</h2><span>${ready(index)} из ${group(index).length}</span></div>
        <div class="status-cards">${group(index).map(row => `
          <article${row === first ? ' id="closest-check"' : ''}>${renderDetails(row)}</article>`).join('')}
        </div>
      </section>`).join('')
  }
}
