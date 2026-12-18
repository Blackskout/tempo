// Password-free entry points. Invitation fragments are kept in memory by ui.js.
const entryUI=(()=>{
 let outcome=identityUI.outcome
 function result(yandexOnly){
  if(code||!outcome)return
  const messages=new Map([
   ['linked','Способ входа привязан.'],
   ['login','Вход выполнен.'],
   ['failed','Не удалось подтвердить вход. Попробуй ещё раз.'],
   ['unknown',yandexOnly?'Профиль не найден. Открой приглашение тренера или выбери другой Яндекс ID.':
    'Этот аккаунт ещё не привязан. Войди по паролю и открой «Безопасность».'],
   ['conflict','Этот Яндекс ID уже привязан. Войди в существующий профиль.'],
   ['expired','Ссылка или запрос устарели. Для регистрации попроси новое приглашение.'],
   ['recovered','Доступ восстановлен. Сохрани новый резервный код в «Безопасности».']
  ])
  if(messages.has(outcome))toast(messages.get(outcome))
  outcome=null
 }
 async function signIn(){
  const ticket=version
  const invitation=code?await api('entry/preview',{code}):null
  if(state||ticket!==version)return
  if(code&&!invitation?.coach)throw Error('Попроси тренера прислать новое приглашение.')
  main.innerHTML=`<section class="auth">
   <small>ТЕМП / Личный кабинет</small>
   <form id="entry">
    ${invitation?`<h1>Приглашение</h1>
     <p>Тренер <b>${esc(invitation.coach)}</b> будет видеть твои тренировки, отчёты и фото.</p>
     <label>Твоё имя<input name="name" required maxlength="36" autocomplete="given-name"></label>
     <label class="entry-check"><input type="checkbox" name="confirm" required>Подтверждаю подключение к тренеру</label>`:
    `<h1>Войти в ТЕМП</h1>
     <p>Впервые здесь? Открой ссылку от тренера.</p>
     <details>
      <summary>Восстановить доступ тренера</summary>
      <p>Введи резервный код и выбери новый Яндекс ID. Он заменит прежний. После восстановления все сеансы завершатся, а старые приглашения и черновики станут недоступны.</p>
      <label>Резервный код<input name="code" disabled autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="32" pattern="[0-9A-Fa-f]{32}" placeholder="32 символа"></label>
     </details>`}
    <label class="entry-check"><input type="checkbox" name="remember">Личное устройство · запомнить на 30 дней</label>
    <p class="warn" role="alert"></p>
    <button class="primary">${invitation?'Присоединиться через Яндекс ID':'Войти через Яндекс ID'}</button>
   </form>
   ${invitation?'<p class="pilot-note"><a href="/">Уже есть профиль? Открыть ТЕМП</a></p>':''}
   <p class="pilot-note">Тестовая версия · только вымышленные данные</p>
  </section>`
  result(true)
  const form=$('#entry'),details=form.querySelector('details'),warning=form.querySelector('[role=alert]')
  details?.addEventListener('toggle',()=>{
   const field=form.elements.code
   field.disabled=!details.open
   field.required=details.open
   field.value=''
   warning.textContent=''
   form.querySelector('button').textContent=details.open?'Привязать новый Яндекс ID':'Войти через Яндекс ID'
  })
  form.onsubmit=async event=>{
   event.preventDefault()
   if(form.inert)return
   const payload={mode:invitation?'join':details.open?'recover':'login',remember:form.elements.remember.checked}
   if(invitation){
    payload.name=form.elements.name.value.trim()
    if(!payload.name){warning.textContent='Укажи своё имя.';return}
    payload.code=code
   }
   if(payload.mode==='recover')payload.code=form.elements.code.value.trim().toLowerCase()
   warning.textContent=''
   form.inert=true
   try{
    const {url}=await api('entry/start',payload)
    if(form.isConnected){
     if(details)form.elements.code.value=''
     identityUI.redirect(url)
    }
   }catch(error){warning.textContent=error.message}
   finally{form.inert=false}
  }
 }
 function settings({backupReady}){
  if(state.u.coach)return '<h3>Вход через Яндекс ID</h3>'
  return `<h3>Резервный код тренера</h3>
   <p>${backupReady?'Код выпущен. При создании нового прежний перестанет действовать.':
    'Сохрани одноразовый код на случай потери доступа к Яндекс ID.'} Подтверди вход через Яндекс, чтобы получить код.</p>
   ${btn('backup',backupReady?'Заменить код':'Получить код')}`
 }
 async function backup(){
  if(state.u.coach)return
  const {url}=await api('entry/start',{mode:'backup',remember:false})
  if(state&&modal.open)identityUI.redirect(url)
 }
 async function signedIn(){
  if(!state)return
  const coach=!state.u.coach,scope=state.u.scope
  try{
   if(outcome==='backup'&&coach){
    outcome=null
    const {code:backupCode}=await api('entry/backup',{})
    if(state?.u.scope!==scope)return
    show(`<h2>Сохрани резервный код</h2>
      <p>Покажем его только один раз. Запиши код и храни отдельно от телефона. Не передавай его другим людям.</p>
      <code id="backupCode">${esc(backupCode)}</code>
      ${btn('close','Код сохранён','primary')}`)
    return
   }
   const recovered=outcome==='recovered'
   result(true)
   if(!coach||recovered)return
   if(!(await identityUI.options()).yandexOnly||state?.u.scope!==scope)return
   const security=await api('security')
   if(state?.u.scope===scope&&security?.backupReady===false)
    toast('Открой «Безопасность» и сохрани резервный код тренера.')
  }catch(err){toast(err.message)}
 }
 return {result,signIn,signedIn,settings,backup}
})()

// Background polling alone must never keep an unattended session alive.
let lastActivity=0
function activity(event){
 if(!event.isTrusted||!state||document.hidden||Date.now()-lastActivity<3*3600000)return
 lastActivity=Date.now()
 fetch('/activity',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  .catch(()=>{})
}
for(const type of ['pointerdown','keydown'])document.addEventListener(type,activity,true)
