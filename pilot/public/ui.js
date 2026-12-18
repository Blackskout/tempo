const $=q=>document.querySelector(q),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const main=$('main'),modal=$('dialog'),labels=['Ккал','Белки, г','Жиры, г','Углеводы, г']
let code=location.hash.slice(1),state,selected,filter='Все',draft=null,saving=false,fetching=false,dirty=false,reading=false
let reviewing=false,reviewComplete=false
let workoutSync=null
if(code)history.replaceState(null,'','/')
const btn=(action,title,cl='')=>'<button type="button" class="'+cl+'" data-act="'+action+'">'+title+'</button>'
const close=()=>btn('close','Закрыть')
const fields=(nums,min=0)=>'<div class="fields">'+labels.map((l,i)=>'<label>'+l+'<input required name="n'+i+'" type="number" step="0.1" max="99999" min="'+min+'" value="'+esc(nums?.[i]??'')+'"></label>').join('')+'</div>'
const num=f=>labels.map((_,i)=>+f.get('n'+i))
function toast(msg){const t=$('#toast');t.hidden=false;t.textContent=msg;clearTimeout(t.timer);t.timer=setTimeout(()=>t.hidden=true,4200)}
function show(html){modal.innerHTML=html;if(!modal.open)modal.showModal()}
let drafts,version=0,viewDay=''
function clearSession(){
 version++
 state=null;drafts=null;draft=null;dirty=false
 selected=undefined;filter='Все';viewDay=''
 reviewing=false;reviewComplete=false
 workoutSync=null
 document.body.classList.remove('detail','lost')
 modal.close()
 auth()
}
async function api(url,data,stamp=''){
 const headers=data?{'Content-Type':'application/json'}:{}
 if(stamp){headers['X-Version']=stamp;headers['X-Tempo-Delta']='1'}
 let res
 try{
  res=await fetch('/'+url,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(45000)})
 }catch{
  document.body.classList.add('lost')
  throw Error('Нет связи. Проверь подключение и повтори попытку.')
 }
 if(res.status===204)return null
 if(res.status===401){
  clearSession()
  if(data)throw Error('Войди заново')
  return null
 }
 const value=await res.json().catch(()=>null)
 if(!res.ok||!value)throw Object.assign(Error(value?.error||'Ошибка связи · '+res.status),{status:res.status})
 document.body.classList.remove('lost')
 return value
}
function chooseRole(){
 code=''
 $('#role').textContent='Демо'
 main.innerHTML=`<section class="auth demo">
  <small>ТЕМП / Демо</small><h1>Выбери роль</h1>
  <p>Открой кабинет тренера на компьютере, а клиента — на телефоне.</p>
  <button class="primary" data-role="coach">Войти как тренер<span>Костя · программа и отчёты</span></button>
  <button data-role="client">Войти как клиент<span>Саша · тренировка и питание</span></button>
  <p class="pilot-note">Общие данные для всех в домашней сети. Используй только вымышленные данные и тестовые фото.</p>
 </section>`
 const panel=$('.demo')
 panel.onclick=async event=>{
  const button=event.target.closest('button[data-role]')
  if(!button||panel.inert)return
  panel.inert=true
  try{
   await api('demo/login',{role:button.dataset.role})
   await refresh(true)
  }catch(err){toast(err.message)}
  finally{panel.inert=false}
 }
}
async function auth(){
 $('#account').innerHTML='';$('#role').textContent='Пилот'
 const ticket=version
 main.textContent='Загружаю способы входа…'
 let methods
 try{
  methods=await identityUI.options()
  if(ticket!==version||state)return
  if(methods.demo)return chooseRole()
  if(methods.yandexOnly)return await entryUI.signIn()
 }catch(err){
  if(ticket!==version||state)return
  main.innerHTML='<div class="auth"><p role="alert">'+esc(err.message)+'</p>'+btn('retry','Повторить')+'</div>'
  main.querySelector('button').onclick=auth
  return
 }
 entryUI.result(false)
 main.innerHTML='<div class="auth"><form id="auth"><small>ТЕМП / ЛИЧНЫЙ КАБИНЕТ</small><h1>'+(code?'Создать аккаунт':'Войти')+'</h1><p>Тестовая версия · только вымышленные данные</p>'+(code?'<label>Имя<input name="name" maxlength="36" required></label>':'')+'<label>Логин<input autocomplete="username" name="login" minlength="3" maxlength="40" required></label><label>Пароль<input name="password" type="password" autocomplete="'+(code?'new':'current')+'-password" minlength="10" required placeholder="От 10 символов"></label><button class="primary">'+(code?'Зарегистрироваться':'Войти')+'</button><p>'+(code?'Используй отдельный тестовый пароль.':'Первый вход — по приглашению.')+'</p></form></div>'
 identityUI.signIn($('#auth'),methods)
 $('#auth').dataset.methods='ready'
}
const byId=()=>state?.rows.find(p=>p.id===selected)

function combineRows(previous,next){
 if(!next.delta)return next
 if(!previous||next.u.scope!==previous.u.scope||next.d!==previous.d)throw Error('Нужно полное обновление')
 const rows=new Map(previous.rows.map(row=>[row.id,row]))
 for(const row of next.rows)rows.set(row.id,row)
 next.rows=next.ids.map(id=>rows.get(id))
 if(next.rows.includes(undefined))throw Error('Не хватает данных')
 return next
}
async function refresh(force=false,day=viewDay){
 const answersOnly=!force&&dirty&&state?.u.coach&&state.d===state.today
 if(!force&&((dirty&&!answersOnly)||reading||saving||modal.open||fetching||document.hidden))return
 const ticket=++version,base=state
 const route=day?'state?day='+day:'state'
 const current=()=>ticket===version&&(force||(!(reading||saving||modal.open)&&(answersOnly?state===base:!dirty)))
 fetching=true
 try{
  let next=await api(route,null,force?'':base?.stamp)
  if(!current())return
  document.body.classList.remove('lost')
  if(!next)return
  if(answersOnly){
   const section=$('#past-answers')
   if(section&&next.u.scope===base.u.scope&&next.d===base.d&&JSON.stringify(next.pastReplies)!==JSON.stringify(base.pastReplies)){
    base.pastReplies=next.pastReplies
    section.innerHTML=pastAnswers(next.pastReplies)
   }
   return
  }
  try{next=combineRows(base,next)}catch{next=await api(route)}
  if(!current()||!next)return
  const reuse=drafts&&drafts.scope===next.u.scope&&drafts.day===next.d
  const local=reuse?drafts:await draftStore.load(next.u.scope,next.d,draftStatus)
  if(!current())return
  if(!reuse){
   dirty=false;filter='Все'
   if(base?.u.scope!==next.u.scope){selected=undefined;document.body.classList.remove('detail')}
  }
  drafts=local;state=next;viewDay=next.d===next.today?'':next.d
  render()
  return true
 }catch(err){
  if(ticket!==version)return
  if(!err.status)document.body.classList.add('lost')
  if(force||!state)toast(err.message)
  if(!state)auth()
 }finally{if(ticket===version||!state)fetching=false}
}
function draftStatus(){
 const status=$('#draftStatus'),p=byId()
 if(!status||!drafts||!p)return
 const active=!!drafts.read(p.id)
 $('[data-act=discard]').hidden=!active
 status.textContent=drafts.unavailable?'Черновики недоступны на устройстве. Не закрывай вкладку до отправки.':
  drafts.pending?'Сохраняю…':active?'Черновик сохранён на этом устройстве':''
 status.classList.toggle('warn',drafts.unavailable)
}
function remember(guarded=false){
 const p=byId(),form=$('#report,#reply')
 if(!p||!form)return
 const rev=drafts.read(p.id)?.rev??p.rev
 const f=new FormData(form)
 dirty=true
 const fields=form.id==='reply'?{reply:f.get('reply')}:
  {values:labels.map((_,i)=>f.get('n'+i)),images:[...draft],note:f.get('note')}
 drafts.write(p.id,{...fields,rev},guarded)
}
function reviewQueue(){
 const rows=state.queue.map(item=>{
  const date=new Date(item.day+'T12:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Moscow'})
  return btn('review:'+item.id+':'+item.day,'<b>'+esc(item.name)+'</b><span>'+date+' →</span>','review-row')
 })
 show('<div class="spread"><h2>На проверке · '+rows.length+'</h2>'+close()+'</div>'+
  (rows.length?'<p>За все дни, сначала те, кто дольше ждёт ответа.</p>'+rows.join(''):'<p>Все отчёты проверены.</p>'))
}
function review(item){
 if(!state.rows.some(x=>x.id===item.id&&x.sent&&!x.reply))return toast('Отчёт уже проверен или недоступен')
 selected=item.id
 filter='Все'
 reviewing=true;reviewComplete=false
 document.body.classList.add('detail')
 render()
 $('aside').scrollTop=0
 const heading=$('.review-report h2')
 requestAnimationFrame(()=>{
  if(!heading.isConnected)return
  if(matchMedia('(max-width: 1020px)').matches)heading.closest('aside').scrollIntoView({block:'start'})
  heading.focus({preventScroll:true})
 })
}
async function changeDay(day){
 if(!state)return
 if(reading||saving){
  if($('#day'))$('#day').value=state.d
  return
 }
 if(day&&(!/^\d{4}-\d\d-\d\d$/.test(day)||day<state.since||day>state.today)){
  $('#day').value=state.d
  return toast('Выбери дату с начала ведения по сегодня')
 }
 saving=true
 main.inert=true
 try{
  await drafts.settle()
  if(drafts?.unsafe&&!confirm('Черновик не сохранён. Всё равно перейти к другой дате?'))return
  if(await refresh(true,day)){
   if(reviewing||reviewComplete){
    reviewing=false;reviewComplete=false
    document.body.classList.remove('detail')
    render()
   }
   return true
  }
 }finally{
  if(state&&$('#day'))$('#day').value=state.d
  main.inert=false;saving=false
 }
}
function offsetDay(step){
 const date=new Date(state.d+'T00:00:00Z')
 date.setUTCDate(date.getUTCDate()+step)
 return date.toISOString().slice(0,10)
}
function weekdays(mask){
 return '<fieldset class="week"><legend>Дни отчётов о питании</legend>'+['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((name,i)=>
   '<label><input type="checkbox" name="weekday" value="'+(1<<i)+'" '+(mask&(1<<i)?'checked':'')+'><span>'+name+'</span></label>').join('')+
   '<p>С сегодняшнего дня. Для дней отдыха действует настройка из программы.</p></fieldset>'
}
function plan(p){
 show('<form id="plan"><div class="spread"><h2>'+esc(p.name)+'</h2>'+close()+'</div><label>Тренировка на сегодня<input name="title" value="'+esc(p.title)+'" maxlength="100"></label><div class="actions">'+['Спина','Грудь','Ноги'].map((x,i)=>btn('sample:'+i,x)).join('')+'</div><label>По одному упражнению на строку<textarea rows="6" name="ex">'+esc(p.ex.join('\n'))+'</textarea></label><h3>Цели на сегодня</h3>'+fields(p.goal,1)+weekdays(p.mask)+'<button class="primary">Сохранить</button></form>')
 const form=$('#plan')
 form.dataset.initial=JSON.stringify([...new FormData(form)])
}
function changedPlan(){
 const form=modal.open&&$('#plan')
 return !!form&&form.dataset.initial!==JSON.stringify([...new FormData(form)])
}
function canClosePlan(){
 return !saving&&(!(changedPlan()||programme.changed())||confirm('Закрыть программу без сохранения изменений?'))
}
modal.addEventListener('cancel',e=>{if(!canClosePlan())e.preventDefault()})
async function conflict(action,day,id){
 const wasPlan=action==='plan'
 if(!wasPlan)modal.close()
 if(!await refresh(true,day))return toast('Не удалось получить обновления. Повтори попытку, когда появится связь.')
 const p=state.rows.find(x=>x.id===id)
 if(p&&selected!==id){
  filter='Все';selected=id
  render()
 }
 if(wasPlan&&p&&state.d===state.today){
  $('#plan').dataset.changed='yes'
  toastInDialog('Программа изменилась. Сейчас на сервере — '+(p.title||'без названия')+', '+p.ex.join(', ')+'. Цели — '+p.goal.join(' / ')+'. Сверь изменения перед сохранением.')
 }else{
  modal.close()
  toast('Данные изменились. Проверь обновления перед повторной отправкой.')
 }
}
function paintWorkout(p){
 $('.workout-count').textContent=workoutCount(p)
 for(const button of main.querySelectorAll('button.exercise')){
  const i=Number(button.dataset.act.split(':')[1])
  const done=p.done.includes(i)
  button.classList.toggle('done',done)
  button.setAttribute('aria-pressed',done)
  button.textContent=(done?'✓ ':'○ ')+p.ex[i]
 }
}
function markExercise(i){
 if(!state.u.coach||state.d!==state.today||reading||(saving&&!workoutSync))return
 const p=byId()
 const confirmed=p.done
 const done=!p.done.includes(i)
 p.done=done?[...p.done,i]:p.done.filter(index=>index!==i)
 paintWorkout(p)
 if(workoutSync){
  workoutSync.pending.set(i,done)
  return
 }
 return syncWorkout(p,state.d,new Map([[i,done]]),confirmed)
}
async function syncWorkout(p,day,pending,confirmed){
 const sync={pending}
 const formDrafts=drafts
 // Discard any poll started before the first optimistic mark.
 version++;fetching=false
 workoutSync=sync;saving=true
 $('.workout-sync').textContent='Сохраняю отметки…'
 try{
  while(sync.pending.size){
   const marks=[...sync.pending].map(([i,done])=>({i,done}))
   sync.pending.clear()
   const rev=p.rev
   const result=await api('save',{action:'ticks',id:p.id,day,rev,marks})
   if(workoutSync!==sync)return
   confirmed=result.done
   p.rev=result.rev
   const local=formDrafts.read(p.id)
   if(local?.rev===rev)await formDrafts.write(p.id,{...local,rev:result.rev},true)
  }
 }catch(err){
  if(workoutSync!==sync)return
  workoutSync=null
  p.done=confirmed;paintWorkout(p)
  const updated=await refresh(true,day)
  toast(updated?'Проверь отметки. Часть изменений могла не сохраниться.':err.message)
 }finally{
  workoutSync=null;saving=false
  $('.workout-sync')?.replaceChildren()
 }
}
async function save(data){
 if(saving||reading||!state)return
 const p=byId(),day=state.d,action=data.action
 const isText=action==='report'||action==='reply'
 const local=p&&drafts.read(p.id)
 if(isText){
  if(action==='report'&&draft.some(url=>url.startsWith('/image/')&&!p.images.includes(url))){
   const fresh=draft.filter(url=>url.startsWith('data:'))
   if(fresh.length+p.images.length>4)return toast('Снимки на сервере изменились. Убери лишние фото, чтобы осталось до четырёх.')
   if(confirm('Старые снимки уже заменены. Подставить текущие с сервера и оставить новые с этого устройства?')){
    draft=[...p.images,...fresh];files();remember()
    toast('Проверь снимки перед повторной отправкой.')
   }
   return
  }
  const messages=[]
  if(local&&local.rev!==p.rev)messages.push('Данные на сервере изменились. Отправить твой черновик поверх обновлённых данных?')

  if(messages.length&&!confirm(messages.join('\n')))return
  if(!local)remember(true)
 }
 const submitted=isText&&drafts.read(p.id)
 saving=true
 main.inert=true
 if(action==='plan')modal.inert=true
 try{
  await api('save',{id:p?.id,rev:p?.rev,day,...data})
  if(!state)return
  const kept=isText&&(drafts.read(p.id)!==submitted||await drafts.write(p.id,null))
  dirty=false;modal.close()
  const previous={selected,filter,reviewing,detail:document.body.classList.contains('detail')}
  if(action==='reply'){
   filter='Все';reviewing=false
   document.body.classList.remove('detail')
  }
  const updated=await refresh(true,day)
  if(updated&&action==='reply'&&state.queue.length){
   const next=state.queue[0]
   if(next.day===day||await refresh(true,next.day))review(next)
   else return toast('Ответ сохранён. Не удалось открыть следующий отчёт.')
  }
  if(updated&&action==='reply'&&!state.queue.length&&previous.reviewing){
   reviewComplete=true
   render()
   $('.review-complete').scrollIntoView({block:'nearest'})
  }
  if(!updated&&state&&action==='reply'){
   selected=previous.selected;filter=previous.filter;reviewing=previous.reviewing
   document.body.classList.toggle('detail',previous.detail)
  }
  const success=action==='report'?'Отчёт получен · фото: '+data.images.length:'Сохранено'
  toast(success+(kept?'. Изменения из другой вкладки сохранены.':'')+(updated?'':'. Для обновления экрана проверь связь.'))
 }catch(err){
  if(err.status!==409)throw err
  await conflict(action,day,p?.id)
 }finally{saving=false;main.inert=false;modal.inert=false}
}
document.oninput=e=>{if(e.target.closest('#reply,#report'))remember()}
document.onsubmit=async e=>{
 const id=e.target.id
 if(!['auth','plan','tol','report','reply'].includes(id))return
 e.preventDefault()
 if(saving||reading)return
 const f=new FormData(e.target),v=Object.fromEntries(f)
 try{
  if(id==='auth'){
   saving=true
   try{await api('auth',{...v,code});code='';await refresh(true)}
   finally{saving=false}
  }
  if(id==='reply')await save({action:id,reply:v.reply})
  if(id==='report')await save({action:id,note:v.note,values:labels.map((_,i)=>v['n'+i]===''?null:Number(v['n'+i])),images:draft})
  if(id==='tol')await save({action:id,tol:+v.tol})
  if(id==='plan'){
   const p=byId(),title=v.title.trim(),ex=v.ex.split('\n').map(s=>s.trim()).filter(Boolean)
   if(e.target.dataset.changed&&!confirm('Заменить обновлённый план и цели значениями из формы?'))return
   if(p.done.length&&(p.title!==title||JSON.stringify(ex)!==JSON.stringify(p.ex))&&!confirm('Отметки сохранятся. Выполненные строки, которые изменены или убраны, останутся в истории дня. Продолжить?'))return
   await save({action:id,title,ex,goal:num(f),mask:f.getAll('weekday').reduce((m,x)=>m|Number(x),0),confirm:true})
  }
 }catch(err){if(modal.open)toastInDialog(err.message);else toast(err.message)}
}
document.onchange=async e=>{
 if(e.target.id==='day')return changeDay(e.target.value)
 if(e.target.id!=='attach'||reading||saving)return
 const chosen=Array.from(e.target.files)
 e.target.value=''
 if(chosen.length+draft.length>4)return toast('Максимум 4 снимка')
 reading=true
 try{
  const images=[]
  for(const f of chosen)images.push(await encodeShot(f))
  draft.push(...images);files();remember()
 }catch(err){toast(err.message)}finally{reading=false}
}
function toastInDialog(msg){const p=document.createElement('p');p.textContent=msg;modal.appendChild(p)}
document.onclick=async e=>{
 const cmd=e.target.closest('[data-act]')?.dataset.act
 if(cmd==='close'&&!state)return modal.close()
 if(state&&cmd?.startsWith('tick:'))return markExercise(Number(cmd.split(':')[1]))
 if(!cmd||saving||reading||!state)return
 const [action,v]=cmd.split(':'),p=byId()
 try{
  if(action==='close'&&canClosePlan())modal.close()
  if(action==='logout'){
   await drafts.settle()
   if(drafts.unsafe&&!confirm('Черновик не сохранён на устройстве. Выйти?'))return
   await api('logout',{})
   clearSession()
   return
  }
  if(action==='queue'){
   await drafts.settle()
   if(drafts?.unsafe&&!confirm('Черновик не сохранён. Перейти к очереди?'))return
   if(await refresh(true,state.d))reviewQueue()
   return
  }
  if(action==='review'){
   const item=state.queue.find(x=>x.id===+v&&x.day===cmd.split(':')[2])
   if(!item)return
   modal.close()
   if(await changeDay(item.day))review(item)
   return
  }
  if(action==='previous'||action==='next')return changeDay(offsetDay(action==='previous'?-1:1))
  if(action==='today')return changeDay('')
  if(action==='answer-date'&&state.pastReplies.some(reply=>reply.day===v)){
   if(await changeDay(v))$('#coach-answer')?.focus()
   return
  }
  if(action==='previous-answer'){
   const history=$('.day-history')
   history.open=true
   history.querySelector('summary').focus()
   return
  }
  if(action==='discard'&&confirm('Сбросить черновик и вернуть данные с сервера?')){
   saving=true;main.inert=true
   try{
    const kept=await drafts.write(p.id,null)
    dirty=false;render()
    if(kept)toast('Черновик изменился в другой вкладке. Загружена актуальная версия.')
   }finally{saving=false;main.inert=false}
   refresh()
  }
  if(action==='invite'||action==='signin'){
   modal.replaceChildren()
   const r=await api(action==='invite'?'invite':'address',{})
   const description=state.u.demo?'Отсканируй на телефоне в домашней сети и нажми «Войти как клиент».':action==='invite'?'Новый клиент · одноразовая регистрация на 30 минут.':'Для клиента с аккаунтом. Отсканируй код и войди в ТЕМП.'
   show('<div class="spread"><h2>'+(action==='invite'?'Приглашение':'Вход по QR')+'</h2>'+close()+'</div><p>'+description+'</p><p>Если ссылка перестала работать, отсканируй обновлённый код.</p><img class="qr" src="'+r.qr+'" alt="QR для клиента"><input readonly id="link" value="'+esc(r.url)+'">'+btn('copy','Копировать ссылку','primary'))
  }
  if(action==='copy'){
   try{await navigator.clipboard.writeText($('#link').value);toastInDialog('Ссылка скопирована')}
   catch{$('#link').select();toastInDialog('Скопируй выделенную ссылку вручную.')}
  }
  if(['select','filter','back'].includes(action)){
   dirty=false;reviewing=false;reviewComplete=false
  }
  if(action==='tol')show('<form id="tol"><div class="spread"><h2>Отклонения</h2>'+close()+'</div><label>Допуск для каждого показателя, %<input type="number" min="0" max="50" name="tol" required value="'+state.u.tol+'"></label><button class="primary">Применить</button></form>')
  if(action==='filter'){filter=v;render()}
  if(action==='select'){selected=+v;document.body.classList.add('detail');render()}
  if(action==='back'){document.body.classList.remove('detail');render()}
  if(action==='schedule')return await programme.open(p)
  if(action==='plan')plan(p)
  if(action==='sample'){
   modal.querySelector('[name=title]').value=e.target.textContent
   modal.querySelector('[name=ex]').value=['Тяга верхнего блока · 4 × 10\nТяга гантели · 3 × 12\nСгибание рук · 3 × 10','Жим лёжа · 4 × 10\nЖим гантелей · 3 × 12\nБабочка · 3 × 15','Жим ногами · 4 × 10\nВыпады · 3 × 12'][+v]
  }
  if(action==='phrase'){$('[name=reply]').value=v;remember()}
  if(action==='remove'){draft.splice(+v,1);files();remember()}
  if(action==='photo'||action==='original'){
   const images=state.u.coach&&action==='photo'?draft:p.images,i=+v
   const arrow=(step,title)=>btn(action+':'+((i+images.length+step)%images.length),title)
   show('<div class="spread">'+arrow(-1,'←')+(i+1)+' / '+images.length+arrow(1,'→')+close()+'</div><img class="full" src="'+esc(images[i])+'">')
  }
  if(action==='read'){
   reading=true
   try{
    const found=[]
    for(const [i,img] of draft.entries()){
     $('.ocr').textContent='Читаю снимок '+(i+1)+' из '+draft.length+'…'
     const values=await recognize(img)
     if(values.some(n=>n!==null))found.push({i,values})
    }
    show('<div class="spread"><h2>Проверь КБЖУ</h2>'+close()+'</div><p>Выбери один снимок с итогом. Он заменит все четыре поля, включая пропуски.</p>'+(found.map(({i,values})=>'<h3>Снимок '+(i+1)+'</h3>'+btn('apply:'+JSON.stringify(values),values.map((n,j)=>labels[j]+' '+(n??'—')).join(' · '))).join('')||'<p>Не удалось прочитать цифры. Можно отправить только фото.</p>'))
   }finally{reading=false;files()}
  }
  if(action==='apply'){
   JSON.parse(v).forEach((n,j)=>{$('#report').elements['n'+j].value=n??''})
   remember();modal.close()
  }
 }catch(err){if(modal.open)toastInDialog(err.message);else toast(err.message)}
}
window.addEventListener('beforeunload',e=>{
 if(drafts?.unsafe||drafts?.pending||saving||changedPlan()||programme.changed()){e.preventDefault();e.returnValue=''}
})
if(code)auth()
else {main.textContent='Загружаю…';refresh(true).then(ok=>{if(ok)entryUI.signedIn()})}
window.addEventListener('online',()=>{if(state&&!saving&&!reading&&!modal.open)refresh(true,dirty?state.d:viewDay)})
window.addEventListener('offline',()=>document.body.classList.add('lost'))
setInterval(()=>{if(state)refresh()},location.protocol==='http:'?2300:10000)
setInterval(async()=>{
 const link=$('#link')
 if(!modal.open||!link)return
 const old=new URL(link.value)
 try{
  const fresh=await api('address',{code:old.hash.slice(1),previous:old.origin})
  if(link!==$('#link')||!fresh||!modal.open)return
  link.value=fresh.url
  $('.qr').src=fresh.qr
 }catch(e){
  if(link===$('#link')&&modal.open&&/использовано|истекло/.test(e.message)){modal.close();toast(e.message);refresh()}
 }
},2500)
// Following an invitation in the current tab only changes the fragment.
window.addEventListener('hashchange',()=>{
 if(/^#[a-f0-9]{64}$/.test(location.hash))location.reload()
})
