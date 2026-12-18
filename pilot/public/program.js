// One editable schedule per client. Form values stay in the dialog until the batch succeeds.
const programme=(()=>{
 let initial=''
 const changed=()=>modal.open&&!!$('#schedule #more')&&initial!==JSON.stringify(values())
 const format=date=>new Date(date+'T12:00Z').toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'long',timeZone:'Europe/Moscow'})
 const plus=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10)
 function value(el){
  const date=el.querySelector('[name=date]').value
  if(el.querySelector('[name=rest]').checked)return {date,rest:true,required:el.querySelector('[name=required]').checked,title:'День отдыха',ex:[]}
  return {date,title:el.querySelector('[name=title]').value.trim(),
    ex:el.querySelector('textarea').value.split('\n').map(x=>x.trim()).filter(Boolean)}
 }
 function values(){return [...document.querySelectorAll('#sessions details')].map(value)}
 async function open(p){
  const coach=!state.u.coach
  show('<p>Загружаю программу…</p>'+close())
  const pending=modal.firstChild
  const path='program/'+p.id
  const data=await api(path)
  if(!data||!modal.open||pending!==modal.firstChild)return
  const {today,last,sessions,stamp}=data
  show(`<div class="spread"><h2>Программа</h2>${close()}</div>
    <p>${esc(p.name)} · Даты по Москве</p>
    ${coach?'<p>Одно занятие в день. Чтобы перенести тренировку, измени дату.</p>':''}
    <form id="schedule" novalidate><div id="sessions"></div>
    ${coach?'<div class="schedule-tools"><button type="button" id="more">＋ Занятие</button><button class="primary">Сохранить программу</button></div>':''}
    <p id="schedule-error" role="alert"></p></form>`)
  const list=$('#sessions'),form=$('#schedule'),error=$('#schedule-error')
  if(!coach&&!sessions.length)list.textContent='Предстоящих занятий пока нет.'
  function add(s,expand){
   const el=document.createElement('details')
   el.innerHTML='<summary></summary>'
   list.append(el)
   function caption(v){
    const label=v.date===today?'Сегодня':v.date?format(v.date):'Выбери дату'
    el.querySelector('summary').innerHTML=`<small>${label}</small><b>${esc(v.title||'Новое занятие')}</b><span>${v.rest?(v.required?'С отчётом':'Без отчёта'):v.ex.length+' упр.'}</span>`
   }
   caption(s)
   if(coach){
    el.insertAdjacentHTML('beforeend',`<div class="session-body">
      <label>Дата<input type="date" name="date" min="${today}" max="${last}" value="${s.date}"></label>
      <label class="check"><input type="checkbox" name="rest" ${s.rest?'checked':''}> День отдыха</label>
      <label class="check rest-report"><input type="checkbox" name="required" ${s.required?'checked':''}> Жду отчёт о питании</label>
      <label class="training">Название<input name="title" maxlength="100" placeholder="Например, ноги" value="${s.rest?'':esc(s.title)}"></label>
      <label class="training">Упражнения · по одному на строку<textarea rows="5" placeholder="Жим ногами · 3 × 12">${esc(s.ex.join('\n'))}</textarea></label>
      <div class="actions"><button type="button" class="copy">Копия через неделю</button><button type="button" class="drop">Убрать</button></div></div>`)
    el.oninput=()=>{caption(value(el));error.textContent=''}
    el.querySelector('.drop').onclick=()=>{
     if(confirm('Убрать занятие из программы? Изменения вступят в силу после сохранения.')){
      form.append(error)
      error.textContent=''
      el.remove()
     }
    }
    el.querySelector('.copy').onclick=()=>{
      const v=value(el)
      if(!v.date)return problem(el,'Сначала выбери дату')
      insert({...v,date:plus(v.date,7)})
    }
   }else{
    if(s.rest)el.insertAdjacentHTML('beforeend',s.required?'<p>Отдых от тренировок. Тренер ждёт отчёт о питании.</p>':'<p>Сегодня можно не отправлять отчёт о питании.</p>')
    s.ex.forEach((name,i)=>{
     const line=document.createElement('p')
     line.textContent=(s.done.includes(i)?'✓ ':'')+name
     el.append(line)
    })
   }
   el.open=expand
   if(expand&&coach)el.querySelector('[name=title]').focus()
  }
  function problem(el,msg){
   el.open=true
   el.querySelector('.session-body').prepend(error)
   error.textContent=msg
   error.scrollIntoView({block:'nearest'})
  }
  function insert(s){
   const rows=values()
   if(rows.length>=60||s.date>last||rows.some(x=>x.date===s.date)){
    form.append(error)
    error.textContent=rows.length>=60?'До 60 занятий':s.date>last?'Планируй на ближайшие 180 дней':'Эта дата уже занята'
    error.scrollIntoView({block:'nearest'})
    return
   }
   form.append(error)
   error.textContent=''
   add(s,true)
  }
  sessions.forEach((s,i)=>add(s,!coach&&i===0))
  if(!coach)return
  $('#more').onclick=()=>{
    const dates=values().map(x=>x.date).filter(Boolean).sort()
    let date=dates.length?plus(dates.at(-1),2):today
    if(date>last){
     date=today
     while(dates.includes(date))date=plus(date,1)
    }
    insert({date,title:'',ex:[]})
  }
  if(!sessions.length)$('#more').click()
  initial=JSON.stringify(values())
  form.onsubmit=async e=>{
   e.preventDefault()
   if(saving)return
   const rows=values(),dates=new Set()
   for(const [i,s] of rows.entries()){
    if(!s.date||s.date<today||s.date>last)return problem(list.children[i],'Нужна дата в пределах 180 дней с сегодняшнего дня')
    if(dates.has(s.date))return problem(list.children[i],'На эту дату уже назначено занятие')
    if(s.rest)continue
    if(!s.title||!s.ex.length||s.ex.length>40||s.ex.some(x=>x.length>160))
     return problem(list.children[i],'Нужны название и от 1 до 40 упражнений, до 160 символов в строке')
    dates.add(s.date)
   }
   const started=sessions.find(x=>x.date===today&&x.done.length)
   const now=rows.find(x=>x.date===today)
   if(started&&(started.title!==now?.title||JSON.stringify(started.ex)!==JSON.stringify(now?.ex))&&
      !confirm('Сегодняшнее занятие уже начато. Выполненные строки, которые убраны или изменены, останутся в истории сегодняшнего дня. Сохранить?'))return
   saving=true
   modal.inert=true
   try{
    await api(path,{stamp,sessions:rows,confirm:true})
    modal.close()
    const updated=await refresh(true)
    toast(updated?'Программа сохранена':'Программа сохранена. Обнови страницу после подключения.')
   }catch(err){
    form.append(error)
    error.textContent=err.message
    error.scrollIntoView({block:'nearest'})
   }finally{saving=false;modal.inert=false}
  }
 }
 return {open,changed}
})()
