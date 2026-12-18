// Rendering is separate from network and draft persistence.
const reportDate=d=>new Date(d+'T12:00Z').toLocaleDateString('ru-RU',{
 day:'numeric',month:'long',timeZone:'Europe/Moscow'
})
function dayPicker(){
 const {d,today}=state
 const title=new Date(d+'T12:00:00Z').toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Moscow'})
 return `<nav class="date-bar" aria-label="День отчёта">
   <small>${title} · МСК</small>
   <div class="actions">
     <button type="button" data-act="previous" aria-label="Предыдущий день" ${d<=state.since?'disabled':''}>←</button>
     <input type="date" id="day" aria-label="Дата отчёта" min="${state.since}" max="${today}" value="${d}">
     <button type="button" data-act="next" aria-label="Следующий день" ${d>=today?'disabled':''}>→</button>
     ${btn('today','Сегодня',d===today?'on':'')}
   </div>
 </nav>`
}
const goalFor=p=>p.sent&&p.reportGoal?p.reportGoal:p.goal
function outside(p,i){
 const goal=goalFor(p)[i]
 return p.sent&&p.values[i]!=null&&Math.abs(p.values[i]-goal)>goal*state.u.tol/100+1e-8
}
function issues(p){
 if(!p.sent)return []
 return p.values.flatMap((v,i)=>outside(p,i)?[(v<goalFor(p)[i]?'↓ ':'↑ ')+['Ккал','Белок','Жиры','Углеводы'][i]]:[])
}
function tag(p){
 return !p.sent?(p.expected?'<em>Нет отчёта</em>':'<em>Не нужен</em>'):p.reply?'<em class="ok">Проверен</em>':'<em class="wait">'+(state.u.coach?'На проверке':'Проверить')+'</em>'
}
function coach(){
 const rows=state.rows,waiting=rows.filter(p=>p.sent&&!p.reply),missing=rows.filter(p=>p.expected&&!p.sent)
 const tabs={'Все':rows,'На проверке':waiting,'Отклонения':rows.filter(p=>issues(p).length),'Нет отчёта':missing}
 const visible=[...tabs[filter]].sort((a,b)=>Number(!!b.sent&&!b.reply)-Number(!!a.sent&&!a.reply)||b.sent-a.sent)
 if(!visible.some(p=>p.id===selected)){
   document.body.classList.remove('detail')
   selected=visible[0]?.id
 }
 const p=byId()
 const empty=!rows.length&&state.d<state.today?'<h2>На эту дату ещё нет клиентов</h2>':rows.length?'<h2>Здесь пока пусто</h2><p>Выбери другой фильтр.</p>':'<h2>Добавь первого клиента</h2><p>Создай приглашение и отсканируй QR-код на телефоне.</p>'
 main.innerHTML=dayPicker()+`
  <div class="spread top">
    <div><h1>Мои клиенты</h1><p>Отчёты за день · ${rows.filter(x=>x.sent).length} · Ждём ещё ${missing.length}</p></div>
    <div class="actions">
      ${btn('queue','Все даты · на проверке '+state.queue.length,state.queue.length?'primary':'')}
      ${btn('tol','Допуск ±'+state.u.tol+'%')}${btn('signin','Вход по QR')}${state.u.demo?'':btn('invite','＋ Пригласить','primary')}
    </div>
  </div>
  ${reviewComplete&&!state.queue.length?`<div class="review-complete spread" role="status"><b>Все отчёты проверены</b>${btn('today','К сегодняшним клиентам','primary')}</div>`:''}
  <div class="desk">
    <article>
      <div class="tabs">${Object.keys(tabs).map(x=>btn('filter:'+x,x+' '+tabs[x].length,x===filter?'on':'')).join('')}</div>
      <div class="line legend"><span>Клиент</span><span>Тренировка</span><span>Ккал / цель</span><span>Отчёт</span></div>
      ${visible.map(x=>`
       <button class="line ${x===p?'chosen':''}" data-act="select:${x.id}">
        <span class="person"><b>${esc(x.name[0])}</b>${esc(x.name)}</span>
        <span>${x.ex.length?x.done.length+' из '+x.ex.length:x.rest?'Отдых':'—'}</span>
        <span>${x.sent?(x.values[0]??'—')+' / '+goalFor(x)[0]:'—'}</span>${tag(x)}
        ${issues(x).length?'<small>'+issues(x).join('　')+'</small>':''}
       </button>`).join('')}
      ${visible.length?'':'<div class="empty">'+empty+'</div>'}
    </article>
    <aside>${p?panel(p):btn('back','← Список','back')+'<h2>Проверка отчётов</h2><p>Здесь появятся тренировка, питание и снимки клиента.</p>'}</aside>
  </div>`
}
function draftNotice(p){
 const local=drafts.read(p.id)
 const conflict=local&&local.rev!==p.rev
 let latest=''
 if(conflict&&p.sent){
   latest=state.u.coach?`<p>На сервере · ${p.values.map(n=>n??'—').join(' / ')}</p>
    <p class="note">${esc(p.note)}</p>${shots(p.images,false,'original')}`
   :`<p class="note">Ответ на сервере · ${esc(p.reply||'ещё нет ответа')}</p>`
 }
 return `${conflict?`<div class="conflict" role="alert">
    <b>Данные изменились</b>
    <p>Проверь обновления перед повторной отправкой. В форме оставлен твой черновик.</p>
    ${latest}</div>`:''}
   <div class="draft-info"><span id="draftStatus" role="status"></span>
    <button type="button" data-act="discard" hidden>Сбросить черновик</button></div>`
}
function upcoming(p){
 if(!p.upcoming)return ''
 const date=new Date(p.upcoming.day+'T12:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'Europe/Moscow'})
 return `<p class="upcoming">Дальше · ${date} · ${esc(p.upcoming.title)}</p>`
}
function dayHistory(p){
 if(!p.history)return ''
 return `<details class="day-history"><summary>История дня · ${p.history.length}</summary>
 ${p.history.map(h=>h.removed?
   `<section><b>Выполнено до правки · ${esc(h.title)}</b>${h.removed.map(x=>'<p>✓ '+esc(x)+'</p>').join('')}</section>`:
   `<section><b>Ответ к версии от ${new Date(h.sent).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})} МСК</b>
   <p>КБЖУ · ${esc(h.values.map(n=>n??'—').join(' / '))}</p><p class="note">${esc(h.note)}</p><p class="note">Тренер · ${esc(h.reply)}</p></section>`).join('')}</details>`
}
function panel(p){
 const local=drafts.read(p.id)
 const workout=`<h3>${esc(p.title||'Нет программы')}</h3>
  ${p.ex.map((x,i)=>'<p class="exercise">'+(p.done.includes(i)?'✓ ':'○ ')+esc(x)+'</p>').join('')}
  ${upcoming(p)}`
 const report=`${!p.sent&&!p.expected?'<p>Отчёт на этот день не назначен.</p>':''}
  <h3>Питание${p.sent?' · цель при отправке':''}</h3>
  <div class="nutrients">${labels.map((l,i)=>`<div class="spread nutrient"><span>${l}</span><b class="${outside(p,i)?'warn':''}">${p.values?.[i]??'—'} / ${goalFor(p)[i]}</b></div>`).join('')}</div>
  ${p.sent?`${shots(p.images,false)}${p.note?`<p class="note">${esc(p.note)}</p>`:''}
    <form id="reply">
      ${draftNotice(p)}
      <label>Ответ тренера<textarea name="reply" required maxlength="800" placeholder="Напиши клиенту">${esc(local?.reply??p.reply)}</textarea></label>
      <div class="actions">${['Всё по плану!','Обсудим на тренировке','Пришли, пожалуйста, полный дневник'].map(t=>btn('phrase:'+t,t)).join('')}</div>
      <button class="primary">Ответить и перейти дальше →</button>
    </form>`:'<p>Отчёта за этот день ещё нет.</p>'}`
 if(reviewing)return `<div class="review-report">
   <div class="spread"><div><h2 tabindex="-1">${esc(p.name)}</h2><small>${reportDate(state.d)}</small></div>${btn('back','← Список')}</div>
   ${report}${dayHistory(p)}
   <details class="review-workout"><summary>Тренировка</summary>${workout}${btn('schedule','Программа')}</details>
  </div>`
 return `<div class="spread">
   ${btn('back','← Список','back')}<h2>${esc(p.name)}</h2>
   <div class="actions">
    ${btn('schedule','Программа','primary')}
    ${state.d===state.today?btn('plan','Сегодня и цели'):''}
    ${state.u.demo?'':`<button type="button" data-act="access" data-id="${p.id}">Доступ</button>`}
   </div>
  </div>
  ${workout}${dayHistory(p)}${report}`
}
function shots(images,edit,action='photo'){
 return '<div class="shots">'+images.map((url,i)=>`<div>
   <button type="button" data-act="${action}:${i}"><img alt="Снимок ${i+1}" src="${esc(url)}"></button>
   ${edit?`<button type="button" data-act="remove:${i}" class="remove" aria-label="Убрать снимок ${i+1}">×</button>`:''}
  </div>`).join('')+'</div>'
}
const workoutCount=p=>p.done.length+' из '+p.ex.length+' упражнений'
function pastAnswers(entries){
 const [latest,...others]=entries??[]
 if(!latest)return ''
 const link=entry=>btn('answer-date:'+entry.day,'К отчёту за '+reportDate(entry.day))
 return `<article class="past-answer"><small>Ответ на прошлый отчёт</small>
  <p>${esc(latest.reply)}</p>${link(latest)}
  ${others.length?`<details><summary>Другие ответы</summary>${others.map(link).join('')}</details>`:''}</article>`
}
function client(){
 const p=state.rows[0],local=drafts.read(p.id),goal=goalFor(p)
 const history=state.d!==state.today
 selected=p.id
 main.innerHTML=`<section>${dayPicker()}
   <h1>Привет, ${esc(p.name)}!</h1>
   ${p.reply?`<article class="answer" id="coach-answer" tabindex="-1"><small>ОТВЕТ ТРЕНЕРА</small><p>${esc(p.reply)}</p></article>`:''}
   ${history?'':'<div id="past-answers" aria-live="polite">'+pastAnswers(state.pastReplies)+'</div>'}
   <div class="hero"><div class="spread"><small>ТРЕНИРОВКА</small>${btn('schedule','Программа')}</div>
     <h2>${esc(p.title||(history?'Нет программы':'План пока не назначен'))}</h2>${p.ex.length?'<span class="workout-count" aria-live="polite">'+workoutCount(p)+'</span><span class="workout-sync" role="status"></span>':''}
   </div>
   ${p.ex.map((v,i)=>`<button type="button" data-act="tick:${i}" class="exercise ${p.done.includes(i)?'done':''}" aria-label="${esc(v)}" aria-pressed="${p.done.includes(i)}" ${history?'disabled':''}>${p.done.includes(i)?'✓ ':'○ '}${esc(v)}</button>`).join('')}
   ${upcoming(p)}${dayHistory(p)}
   <article><div class="spread"><h2>Питание</h2>${tag(p)}</div>
     ${!p.reply&&p.history?.some(h=>h.reply)?btn('previous-answer','Прошлый ответ','text-action'):''}
     <p>Цель${p.sent?' при отправке':''} · ${goal[0]} ккал　Б ${goal[1]}　Ж ${goal[2]}　У ${goal[3]}</p>
     <form id="report">
       ${draftNotice(p)}
       <p>${p.sent?'':p.expected?'Тренер ждёт отчёт.':'Отчёт по желанию.'} Со снимком КБЖУ можно не заполнять.</p>
       <div id="files"></div>${fields(local?.values??p.values)}
       <label>Комментарий<textarea name="note" maxlength="800">${esc(local?.note??p.note)}</textarea></label>
       ${p.reply?'<p>После обновления отчёт снова поступит на проверку. Ответ останется в истории дня.</p>':''}
       <button class="primary">${p.sent?'Обновить отчёт':'Отправить отчёт'}</button>
     </form>
   </article></section>`
 draft=[...(local?.images??p.images)]
 files()
}
function files(){
 for(let i=0;i<4;i++)$('#report').elements['n'+i].required=!draft.length
 $('#files').innerHTML=shots(draft,true)+(draft.length<4?'<label class="picker">＋ Добавить снимки · '+draft.length+'/4<input type="file" id="attach" multiple hidden accept="image/png,image/jpeg,image/webp"></label>':'')+(draft.length?btn('read','Распознать КБЖУ','ocr'):'')+'<p>До 4 фото по 10 МБ. Проверь цифры перед отправкой.</p>'
}
function render(){
 if(!state)return
 const focus=document.activeElement?.matches('button.exercise')?document.activeElement.dataset.act:null
 $('#role').textContent=(state.u.demo?'Демо · ':'')+(state.u.coach?'Клиент':'Тренер')
 $('#account').innerHTML='<span>'+esc(state.u.name)+'</span>'+(state.u.demo?btn('logout','Сменить роль'):btn('security','Безопасность')+btn('logout','Выйти'))
 state.u.coach?client():coach()
 if(focus)$('[data-act="'+focus+'"]')?.focus({preventScroll:true})
 draftStatus()
}
