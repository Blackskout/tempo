const $=s=>document.querySelector(s)
const labels=['Готово','Проверить','Предстоит','Сброс','Ограничение']
const group=i=>items.filter(r=>r[0]===i)
const ready=i=>group(i).filter(r=>r[1]===0).length
const done=ready(0),n=group(0).length
const first=group(1).find(r=>r[1]===1) || group(3)[0] || items[0]
let stage=1,filter=-1,selected=group(1)[0]
$('time').textContent=snapshot.date
$('#meta').textContent=snapshot.tests+' тестов пройдено · версия '+snapshot.commit
$('#lead').textContent='В ТЕМП появился мобильный сценарий тренера и клиента. Приглашение, получение программы и отчёт с двумя снимками проверены на Android. Следующая проверка — запуск на симуляторе iPhone.'
const oval=(r,attrs)=>`<rect x="${-102-r}" y="${-r}" width="${204+2*r}" height="${2*r}" rx="${r}" fill="none" ${attrs}/>`
const lines=Array.from({length:7},(_,i)=>oval(80+i*11,'stroke="#555c55" stroke-width="1"')).join('')
$('#track').innerHTML=`<defs><linearGradient id="lane" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#86bd37"/><stop offset=".6" stop-color="#c0fa57"/><stop offset="1" stop-color="#ddff91"/></linearGradient></defs>
<g transform="translate(260 119) rotate(-13) skewX(-15) scale(1 .69)">
${Array.from({length:7},(_,i)=>oval(143,`transform="translate(0 ${24-i*3})" stroke="#${i%2?'222624':'313731'}" stroke-width="7"`)).join('')}
${oval(112,'stroke="#202522" stroke-width="67"')}${lines}
${oval(113,`stroke="url(#lane)" stroke-width="11" pathLength="${n}" stroke-dasharray="${done} ${n-done}" stroke-dashoffset="-${n-done}"`)}
${Array.from({length:13},(_,i)=>`<path d="M${-96+16*i} 82v${i%3?7:13}" stroke="#adb4aa" stroke-width="2"/>`).join('')}
<path d="M-102 -147v68M-97 -147v68" stroke="#eee" stroke-width="2"/>
</g>
<g font-family="Manrope,sans-serif" text-anchor="middle" fill="#f7f9f4"><text x="260" y="126" font-weight="800" font-size="44">${done} из ${n}</text><text x="260" y="150" font-size="14" fill="#b9c0b9">пунктов демо готово</text></g>`
const icons=['M4 10l4 4 8-9','M10 5v5l3 2','M6 10h8','M10 5v6m0 4v.1','M10 9v6m0-10v.1']
const order=[3,0,1,2]
const nav=$('nav')
function draw(){
 $(".work").append($("#detail"))
 nav.innerHTML=order.map(i=>`<button aria-pressed="${stage===i}"><span class="summary"><span>${stages[i]}</span><b>${ready(i)} / ${group(i).length}</b></span><span class="meter">${group(i).map(r=>`<span class="s${r[1]}"></span>`).join('')}</span></button>`).join('')
 ;[...nav.children].forEach((el,pos)=>el.onclick=()=>{const i=order[pos];stage=i;filter=-1;selected=group(i).find(r=>r[1])||group(i)[0];draw();nav.children[pos].focus({preventScroll:true})})
 $('#heading').textContent=stages[stage]
 const set=group(stage)
 $('#counter').textContent=stage===3?'Исправлено '+ready(stage)+' из '+set.length:'Осталось '+(set.length-ready(stage))
 const filters=$('.filters')
 filters.replaceChildren()
 ;['Все',...labels].forEach((l,i)=>{
  const count=set.filter(r=>!i||r[1]===i-1).length
  if(!count)return
  const b=document.createElement('button')
  b.innerHTML=l+'<span>'+count+'</span>'
  b.setAttribute('aria-pressed',filter===i-1)
  b.onclick=()=>{filter=i-1;selected=set.find(r=>!i||r[1]===filter);draw();$('.filters [aria-pressed=true]').focus({preventScroll:true})}
  filters.append(b)
 })
 const rows=$('#rows')
 rows.replaceChildren()
 set.filter(r=>filter===-1||r[1]===filter).sort((a,b)=>(a[1]||9)-(b[1]||9)).forEach(r=>{
  const b=document.createElement('button'),status=r[1]
  b.className='row'
  b.setAttribute('aria-pressed',selected===r)
  b.setAttribute('aria-controls','detail')
  b.innerHTML=`<span class="mark s${status}"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[status]}"/></svg></span><span><b>${r[2]}</b><span class="desc">${r[3]}</span></span><span class="status s${status}">${labels[status]}</span><span class="arrow">›</span>`
  b.onclick=()=>{selected=r;for(const row of rows.children)row.setAttribute('aria-pressed',row===b);details(true)}
  rows.append(b)
 })
 details(false)
}
function details(scroll){
 const [,s,name,,body,source]=selected,d=$('#detail')
 d.innerHTML=`<small class="s${s}">${labels[s]}</small><h3>${name}</h3><p>${body}</p><p class="proof"><b>${s===0?'Где проверено':s===1?'Что известно':'Основание'}</b>${source}</p>`
 if(scroll&&matchMedia('(max-width:770px)').matches){
  $('.row[aria-pressed=true]').after(d)
  d.focus({preventScroll:true})
  d.scrollIntoView({block:'nearest'})
 }
}
function layout(){
 $('.work').append($('#detail'))
 draw()
}
matchMedia('(max-width:770px)').addEventListener('change',layout)
$('#next').onclick=()=>{stage=first[0];filter=first[1];selected=first;layout();details(true);$('.work').scrollIntoView({block:'start'})}
draw()
