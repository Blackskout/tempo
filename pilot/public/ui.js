const $=q=>document.querySelector(q),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const main=$('main'),modal=$('dialog'),labels=['Ккал','Белки, г','Жиры, г','Углеводы, г']
let code=location.hash.slice(1),state,selected,filter='Все',draft=null,saving=false,fetching=false,dirty=false,reading=false
if(code)history.replaceState(null,'','/')
const btn=(action,title,cl='')=>'<button type="button" class="'+cl+'" data-act="'+action+'">'+title+'</button>'
const close=()=>btn('close','Закрыть')
const fields=(nums,min=0)=>'<div class="fields">'+labels.map((l,i)=>'<label>'+l+'<input required name="n'+i+'" type="number" step="0.1" max="99999" min="'+min+'" value="'+(nums?.[i]??'')+'"></label>').join('')+'</div>'
const num=f=>labels.map((_,i)=>+f.get('n'+i))
function toast(msg){const t=$('#toast');t.hidden=false;t.textContent=msg;clearTimeout(t.timer);t.timer=setTimeout(()=>t.hidden=true,4200)}
function show(html){modal.innerHTML=html;if(!modal.open)modal.showModal()}
async function api(url,data){
 const res=await fetch('/'+url,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{'X-Version':state?.stamp||''},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(45000)})
 if(res.status===204)return null
 if(res.status===401){state=null;modal.close();auth();if(data)throw Error('Войди заново');return null}
 const value=await res.json().catch(()=>({}))
 if(!res.ok)throw Error(value.error||'Ошибка связи · '+res.status)
 return value
}
function auth(){
 $('#account').innerHTML='';$('#role').textContent='Пилот'
 main.innerHTML='<div class="auth"><form id="auth"><small>ТЕМП / ЛИЧНЫЙ КАБИНЕТ</small><h1>'+(code?'Создать аккаунт':'Войти')+'</h1><p>Тестовая версия · только вымышленные данные</p>'+(code?'<label>Имя<input name="name" maxlength="36" required></label>':'')+'<label>Логин<input autocomplete="username" name="login" minlength="3" maxlength="40" required></label><label>Пароль<input name="password" type="password" autocomplete="'+(code?'new':'current')+'-password" minlength="10" required placeholder="От 10 символов"></label><button class="primary">'+(code?'Зарегистрироваться':'Войти')+'</button><p>'+(code?'Используй отдельный тестовый пароль.':'Первый вход — по приглашению.')+'</p></form></div>'
}
const byId=()=>state.rows.find(p=>p.id===selected)
function issues(p){
 if(!p.sent)return []
 return p.values.flatMap((v,i)=>Math.abs(v-p.goal[i])>p.goal[i]*state.u.tol/100?[(v<p.goal[i]?'↓ ':'↑ ')+['Ккал','Белок','Жиры','Углеводы'][i]]:[])
}
function tag(p){
 return !p.sent?'<em>Нет отчёта</em>':p.reply?'<em class="ok">Проверен</em>':'<em class="wait">'+(state.u.coach?'На проверке':'Проверить')+'</em>'
}
function coach(){
 const rows=state.rows,waiting=rows.filter(p=>p.sent&&!p.reply),missing=rows.filter(p=>!p.sent)
 const tabs={'Все':rows,'На проверке':waiting,'Отклонения':rows.filter(p=>issues(p).length),'Нет отчёта':missing}
 const visible=[...tabs[filter]].sort((a,b)=>Number(!!b.sent&&!b.reply)-Number(!!a.sent&&!a.reply)||b.sent-a.sent)
 if(!visible.some(p=>p.id===selected))selected=visible[0]?.id
 const p=byId()
 main.innerHTML='<div class="spread top"><div><small>'+new Date().toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Moscow'})+' · МСК</small><h1>Мои клиенты</h1><p>Отчёты за сегодня · '+(rows.length-missing.length)+' из '+rows.length+'</p></div><div class="actions">'+btn('tol','Допуск ±'+state.u.tol+'%')+btn('signin','Вход по QR')+btn('invite','＋ Пригласить','primary')+'</div></div><div class="desk"><article><div class="tabs">'+Object.keys(tabs).map(x=>btn('filter:'+x,x+' '+tabs[x].length,x===filter?'on':'')).join('')+'</div><div class="line legend"><span>Клиент</span><span>Тренировка</span><span>Ккал / цель</span><span>Отчёт</span></div>'+
 visible.map(x=>'<button class="line '+(x===p?'chosen':'')+'" data-act="select:'+x.id+'"><span class="person"><b>'+esc(x.name[0])+'</b>'+esc(x.name)+'</span><span>'+(x.ex.length?x.done.length+' из '+x.ex.length:'—')+'</span><span>'+(x.sent?x.values[0]+' / '+x.goal[0]:'—')+'</span>'+tag(x)+(issues(x).length?'<small>'+issues(x).join('　')+'</small>':'')+'</button>').join('')+
 (!visible.length?'<div class="empty"><h2>'+(rows.length?'Здесь пока пусто':'Добавь первого клиента')+'</h2><p>'+(rows.length?'Выбери другой фильтр.':'Создай приглашение и отсканируй QR-код на телефоне.')+'</p></div>':'')+'</article><aside>'+(p?panel(p):'<h2>Проверка отчётов</h2><p>Здесь появятся тренировка, питание и снимки клиента.</p>')+'</aside></div>'
}
function panel(p){
 return '<div class="spread">'+btn('back','← Список','back')+'<h2>'+esc(p.name)+'</h2>'+btn('plan','Программа и цели')+'</div><h3>'+esc(p.title||'Нет программы')+'</h3>'+p.ex.map((x,i)=>'<p class="exercise">'+(p.done.includes(i)?'✓ ':'○ ')+esc(x)+'</p>').join('')+
 '<h3>Питание</h3>'+labels.map((l,i)=>'<div class="spread nutrient"><span>'+l+'</span><b class="'+(p.sent&&Math.abs(p.values[i]-p.goal[i])>p.goal[i]*state.u.tol/100?'warn':'')+'">'+(p.values?.[i]??'—')+' / '+p.goal[i]+'</b></div>').join('')+
 (p.sent?shots(p.images,false)+'<p class="note">'+esc(p.note||'Без комментария')+'</p><form id="reply"><label>Ответ тренера<textarea name="reply" required maxlength="800" placeholder="Напиши клиенту">'+esc(p.reply)+'</textarea></label><div class="actions">'+['Всё по плану!','Обсудим на тренировке','Пришли, пожалуйста, полный дневник'].map(t=>btn('phrase:'+t,t)).join('')+'</div><button class="primary">Ответить и перейти дальше →</button></form>':'<p>Отчёта за сегодня ещё нет.</p>')
}
function shots(images,edit){
 return '<div class="shots">'+images.map((url,i)=>'<div><button type="button" data-act="photo:'+i+'"><img alt="Снимок '+(i+1)+'" src="'+esc(url)+'"></button>'+(edit?btn('remove:'+i,'×','remove'):'')+'</div>').join('')+'</div>'
}
function client(){
 const p=state.rows[0]
 selected=p.id
 main.innerHTML='<section><small>СЕГОДНЯ · МСК</small><h1>Привет, '+esc(p.name)+'!</h1>'+(p.reply?'<article class="answer"><small>ОТВЕТ ТРЕНЕРА</small><p>'+esc(p.reply)+'</p></article>':'')+'<div class="hero"><small>ТРЕНИРОВКА</small><h2>'+esc(p.title||'Ждём программу')+'</h2><span>'+p.done.length+' из '+p.ex.length+' упражнений</span></div>'+p.ex.map((v,i)=>btn('tick:'+i,(p.done.includes(i)?'✓ ':'○ ')+esc(v),'exercise '+(p.done.includes(i)?'done':''))).join('')+'<article><div class="spread"><h2>Питание</h2>'+tag(p)+'</div><p>Цель · '+p.goal[0]+' ккал　Б '+p.goal[1]+'　Ж '+p.goal[2]+'　У '+p.goal[3]+'</p><form id="report"><div id="files"></div>'+fields(p.values)+'<label>Комментарий<textarea name="note" maxlength="800">'+esc(p.note)+'</textarea></label><button class="primary">'+(p.sent?'Обновить отчёт':'Отправить отчёт')+'</button></form></article></section>'
 draft=[...p.images];files()
}
function files(){
 $('#files').innerHTML=shots(draft,true)+(draft.length<4?'<label class="picker">＋ Добавить снимки · '+draft.length+'/4<input type="file" id="attach" multiple hidden accept="image/png,image/jpeg,image/webp"></label>':'')+(draft.length?btn('read','Распознать КБЖУ','ocr'):'')+'<p>До 4 фото по 10 МБ. Проверь цифры перед отправкой.</p>'
}
function render(){
 if(!state)return
 $('#role').textContent=state.u.coach?'Клиент':'Тренер'
 $('#account').innerHTML='<span>'+esc(state.u.name)+'</span>'+btn('logout','Выйти')
 state.u.coach?client():coach()
}
async function refresh(force=false){
 if(!force&&(dirty||reading||saving||modal.open||fetching||document.hidden))return
 fetching=true
 try{
  const next=await api('state')
  if(next&&(force||!(dirty||reading||saving||modal.open))){state=next;render()}
  document.body.classList.remove('lost')
 }catch{document.body.classList.add('lost')}
 finally{fetching=false}
}
function plan(p){
 show('<form id="plan"><div class="spread"><h2>'+esc(p.name)+'</h2>'+close()+'</div><label>Тренировка на сегодня<input name="title" value="'+esc(p.title)+'" maxlength="100"></label><div class="actions">'+['Спина','Грудь','Ноги'].map((x,i)=>btn('sample:'+i,x)).join('')+'</div><label>По одному упражнению на строку<textarea rows="6" name="ex">'+esc(p.ex.join('\n'))+'</textarea></label><h3>Цели на сегодня</h3>'+fields(p.goal,1)+'<button class="primary">Сохранить</button></form>')
}
function clearDirty(){
 if(dirty&&!confirm('Отменить несохранённые изменения?'))return false
 dirty=false;return true
}
async function save(data){
 if(saving||reading)return false
 saving=true
 try{
  const p=byId()
  await api('save',{id:p?.id,rev:p?.rev,day:state.d,...data})
  if(!state)return false
  dirty=false;modal.close()
  if(data.action==='reply'){
   const next=state.rows.find(x=>x!==p&&x.sent&&!x.reply)
   if(next){selected=next.id;filter='На проверке'}else{filter='Все';document.body.classList.remove('detail')}
  }
  await refresh(true)
  toast(data.action==='report'?'Отчёт получен · фото: '+data.images.length:'Сохранено')
  return true
 }finally{saving=false}
}
document.oninput=e=>{if(e.target.closest('#reply,#report'))dirty=true}
document.onsubmit=async e=>{
 e.preventDefault()
 const f=new FormData(e.target),v=Object.fromEntries(f),id=e.target.id
 try{
  if(id==='auth'){await api('auth',{...v,code});code='';await refresh(true)}
  if(id==='reply')await save({action:id,reply:v.reply})
  if(id==='report'){
   if(byId().reply&&!confirm('Отправить отчёт повторно? Ответ тренера будет сброшен.'))return
   await save({action:id,note:v.note,values:num(f),images:draft})
  }
  if(id==='tol')await save({action:id,tol:+v.tol})
  if(id==='plan'){
   const p=byId(),ex=v.ex.split('\n').map(s=>s.trim()).filter(Boolean)
   if(p.done.length&&(p.title!==v.title||JSON.stringify(ex)!==JSON.stringify(p.ex))&&!confirm('При замене программы отметки клиента сбросятся. Продолжить?'))return
   await save({action:id,title:v.title,ex,goal:num(f),confirm:true})
  }
 }catch(err){if(modal.open)toastInDialog(err.message);else toast(err.message)}
}
document.onchange=async e=>{
 if(e.target.id!=='attach'||reading)return
 const chosen=Array.from(e.target.files)
 e.target.value=''
 if(chosen.length+draft.length>4)return toast('Максимум 4 снимка')
 reading=true
 try{
  const images=[]
  for(const f of chosen)images.push(await encodeShot(f))
  draft.push(...images);dirty=true;files()
 }catch(err){toast(err.message)}finally{reading=false}
}
function toastInDialog(msg){const p=document.createElement('p');p.textContent=msg;modal.appendChild(p)}
document.onclick=async e=>{
 const cmd=e.target.closest('[data-act]')?.dataset.act
 if(!cmd||saving||reading)return
 const [action,v]=cmd.split(':'),p=byId()
 try{
  if(action==='close')modal.close()
  if(action==='logout'&&clearDirty()){await api('logout',{});location.reload()}
  if(action==='invite'||action==='signin'){
   modal.replaceChildren()
   const r=await api(action==='invite'?'invite':'address',{})
   const description=action==='invite'?'Новый клиент · одноразовая регистрация на 30 минут.':'Для клиента с аккаунтом. Войди со своим логином и паролем.'
   show('<div class="spread"><h2>'+(action==='invite'?'Приглашение':'Вход по QR')+'</h2>'+close()+'</div><p>'+description+'</p><p>Если ссылка перестала работать, отсканируй обновлённый код.</p><img class="qr" src="'+r.qr+'" alt="QR для клиента"><input readonly id="link" value="'+esc(r.url)+'">'+btn('copy','Копировать ссылку','primary'))
  }
  if(action==='copy'){await navigator.clipboard.writeText($('#link').value);toastInDialog('Ссылка скопирована')}
  if(action==='tol'&&clearDirty())show('<form id="tol"><div class="spread"><h2>Отклонения</h2>'+close()+'</div><label>Допуск для каждого показателя, %<input type="number" min="0" max="50" name="tol" required value="'+state.u.tol+'"></label><button class="primary">Применить</button></form>')
  if(action==='filter'&&clearDirty()){filter=v;coach()}
  if(action==='select'&&clearDirty()){selected=+v;document.body.classList.add('detail');coach()}
  if(action==='back'&&clearDirty()){document.body.classList.remove('detail');coach()}
  if(action==='plan'&&clearDirty())plan(p)
  if(action==='sample'){
   modal.querySelector('[name=title]').value=e.target.textContent
   modal.querySelector('[name=ex]').value=['Тяга верхнего блока · 4 × 10\nТяга гантели · 3 × 12\nСгибание рук · 3 × 10','Жим лёжа · 4 × 10\nЖим гантелей · 3 × 12\nБабочка · 3 × 15','Жим ногами · 4 × 10\nВыпады · 3 × 12'][+v]
  }
  if(action==='phrase'){$('[name=reply]').value=v;dirty=true}
  if(action==='tick'){
   if(p.sent)return toast('Тренировка уже в отчёте')
   const prev=dirty,form=new FormData($('#report')),images=draft
   if(await save({action:'tick',i:+v})&&prev){
    for(const [k,x] of form)if(k)$('#report').elements[k].value=x
    draft=images;dirty=true;files()
   }
  }
  if(action==='remove'){draft.splice(+v,1);dirty=true;files()}
  if(action==='photo'){
   const images=state.u.coach?draft:p.images,i=+v
   show('<div class="spread">'+btn('photo:'+((i+images.length-1)%images.length),'←')+(i+1)+' / '+images.length+btn('photo:'+((i+1)%images.length),'→')+close()+'</div><img class="full" src="'+esc(images[i])+'">')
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
    show('<div class="spread"><h2>Проверь КБЖУ</h2>'+close()+'</div><p>Снимки не суммируются. Выбери дневной итог. Пропуски заполни вручную.</p>'+(found.map(({i,values})=>'<h3>Снимок '+(i+1)+'</h3>'+btn('apply:'+JSON.stringify(values),values.map((n,j)=>labels[j]+' '+(n??'—')).join(' · '))).join('')||'<p>Не удалось прочитать цифры. Введи их вручную.</p>'))
   }finally{reading=false;files()}
  }
  if(action==='apply'){JSON.parse(v).forEach((n,j)=>{$('#report').elements['n'+j].value=n??''});dirty=true;modal.close()}
 }catch(err){if(modal.open)toastInDialog(err.message);else toast(err.message)}
}
window.addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue=''}})
if(code)auth();else {auth();refresh()}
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
  if(e.message.includes('использовано')){modal.close();toast(e.message);refresh()}
 }
},2500)
// Following an invitation in the current tab only changes the fragment.
window.addEventListener('hashchange',()=>{
 if(/^#[a-f0-9]{64}$/.test(location.hash))location.reload()
})
