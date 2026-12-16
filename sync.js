// Only the paired demo uses this transport. The standalone file stays offline.
let version=-1, sending=null, queued=null, busy=false, blocked=false
const screen=paired==='client'?'a':'c'
function signal(message){$('#signal').textContent=message}
function enqueue(){
  queued=JSON.parse(JSON.stringify(db,(k,v)=>['draft','imageDraft'].includes(k)?undefined:v))
  signal('Сохранение…')
  sync()
}
function receive(rows){
  const first=version<0, previous=a()
  if(rows){
    for(let i=0;i<rows.length;i++){
      for(const field of ['draft','imageDraft'])if(field in db[i])rows[i][field]=db[i][field]
    }
    db=rows
  }
  if(first){render();$('main').inert=false;return}
  let t=screen==='a'?aTab:cTab
  if(t==='changes'&&!a().pending)return goTo('a','home')
  if(t==='review'&&!a().report)return goTo('c','reports')
  if(t==='edit'||t==='nutrition')return
  const page=$('#'+screen+'Page'),scroll=page.scrollTop
  const field=page.querySelector('textarea'), value=field?.value, focused=field===document.activeElement
  const open=page.querySelector('details')?.open
  if(t==='review' && JSON.stringify(previous.report)===JSON.stringify(a().report))return
  if(t==='report' && JSON.stringify(previous.plan)===JSON.stringify(a().plan)){
    if(a().pending)toast('a','Изменения доступны в тренировке')
    return
  }
  draw(screen)
  if(field && page.querySelector('textarea')){
    const next=page.querySelector('textarea')
    next.value=value
    if(focused)next.focus({preventScroll:true})
  }
  if(open&&page.querySelector('details'))page.querySelector('details').open=true
  page.scrollTop=scroll
  if(screen==='a'&&a().report?.reply&&previous.report?.reply!==a().report.reply)toast('a','Костя ответил · открой сообщения')
  if(screen==='c' && a().report && JSON.stringify(previous.report)!==JSON.stringify(a().report))toast('c','Новый отчёт · '+a().name)
}
async function sync(){
  if(busy||blocked)return
  busy=true
  try{
    if(!sending&&queued){
      sending=JSON.stringify({version,rows:queued,id:crypto.randomUUID()})
      queued=null
    }
    const res=await fetch('state',sending?{method:'POST',headers:{'Content-Type':'application/json'},body:sending,signal:AbortSignal.timeout(8000)}:{headers:{'X-Version':String(version)},signal:AbortSignal.timeout(5000)})
    if(res.status===409){
      blocked=true
      signal('Конфликт · обнови страницу')
      $('main').inert=true
      alert('Другой экран успел сохранить изменения. Последнее действие не записано. Обнови страницу и повтори его.')
      return
    }
    if(!res.ok)throw Error()
    if(sending){
      const confirmed=awaitingReport&&JSON.parse(sending).rows[0].report?.sentAt===awaitingReport
      sending=null
      version++
      if(confirmed){
        awaitingReport=null
        if(aTab==='home')draw('a')
        toast('a','Отчёт получен · фото: '+savedShots(a().report).length)
      }
    }
    else if(res.status!==204){
      const snap=await res.json()
      if(!queued){receive(snap.rows);version=snap.version}
    }
    signal(queued?'Сохранение…':'● На связи')
  }catch{signal(sending||queued?'Не сохранено · повторяю':'Нет связи · повторяю')}
  finally{busy=false}
  if(queued&&!sending)sync()
}
if(paired){
  document.title='ТЕМП · '+(screen==='a'?'Артур':'Костя')
  $('.switch').outerHTML='<strong style="flex:none;font-size:13px">'+(screen==='a'?'Клиент · Артур':'Тренер · Костя')+'</strong>'
  $('#reset').parentElement.style.cssText='flex:1;white-space:nowrap;font-size:12px'
  $('header>div').style.flex='1'
  $('#reset').outerHTML='<span id="signal" role="status">Подключение…</span>'
  narrow.onchange=null
  $('main').inert=true
  mode(paired)
  $('#c .who span').textContent='Mac'
  sync()
  setInterval(()=>{if(!document.hidden||sending||queued)sync()},850)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
  window.addEventListener('beforeunload',e=>{if((sending||queued)&&!blocked){e.preventDefault();e.returnValue=''}})
}else{mode('both');render()}
