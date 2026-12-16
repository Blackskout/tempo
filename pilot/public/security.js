(() => {
  function signInMethods() {
    const form=document.querySelector('#auth')
    if(!form || form.dataset.methods)return
    form.dataset.methods='loading'
    identityUI.signIn(form).then(()=>{form.dataset.methods='ready'})
  }
  new MutationObserver(signInMethods).observe(document.querySelector('main'),{childList:true})
  async function settings() {
    const [security,methods]=await Promise.all([api('security'),identityUI.options()])
    if(!security||!state)return
    const {sessions,blocked,links}=security
    const rows=sessions.map(s=>'<p>'+(s.current?'Это устройство':'Другой сеанс')+' · до '+
      new Date(s.expires).toLocaleString('ru-RU')+'</p>').join('')
    const clients=blocked.map(p=>'<button type="button" data-act="enable" data-id="'+p.id+'">Вернуть доступ · '+esc(p.name)+'</button>').join('')
    show('<div class="spread"><h2>Безопасность</h2>'+close()+'</div>'+
      identityUI.links(methods,links)+'<h3>Сеансы</h3>'+rows+
      (sessions.length>1?btn('revoke','Выйти на других устройствах'):'')+
      (clients?'<h3>Отключённые клиенты</h3>'+clients:''))
  }
  document.addEventListener('click',async e=>{
    const button=e.target.closest('button[data-act]')
    const action=button?.dataset.act
    if(!['recover','email-resend','manual-recover','security','access','enable','revoke'].includes(action))return
    e.stopImmediatePropagation()
    if(action==='email-resend'||action==='recover'&&button.dataset.email==='yes')return identityUI.recover()
    if(action==='recover'||action==='manual-recover'){
      show('<form id="recovery"><div class="spread"><h2>Новый пароль</h2>'+close()+'</div>'+
        '<p>Попроси владельца пилота выдать код на Mac. Он действует 15 минут. После смены пароля войди заново на всех устройствах.</p>'+
        '<label>Одноразовый код<input name="code" required minlength="64" maxlength="64" autocomplete="off"></label>'+
        '<label>Новый пароль<input name="password" type="password" required minlength="10" maxlength="100" autocomplete="new-password"></label>'+
        '<button class="primary">Изменить пароль</button></form>')
      return
    }
    if(!state||saving||reading)return
    button.disabled=true
    try {
      if(action==='security')return await settings()
      if(action==='revoke'){
        await api('signout-others',{})
        return await settings()
      }
      const id=Number(button.dataset.id),disabled=action==='access'
      const name=state.rows.find(p=>p.id===id)?.name
      if(!confirm(disabled?'Отключить клиента «'+name+'»? Сеансы завершатся, отчёты сохранятся.':'Восстановить доступ клиента?'))return
      await api('access',{id,disabled})
      modal.close()
      await refresh(true)
      toast(disabled?'Доступ отключён. Вернуть его можно в разделе сеансов.':'Доступ восстановлен')
    } catch(err){toast(err.message)}
    finally{button.disabled=false}
  },true)
  document.addEventListener('submit',async e=>{
    if(e.target.id!=='recovery')return
    e.preventDefault()
    e.stopImmediatePropagation()
    const form=e.target
    const submit=form.querySelector('.primary')
    submit.disabled=true
    try{
      await api('reset',Object.fromEntries(new FormData(form)))
      modal.close()
      modal.replaceChildren()
      toast('Пароль изменён. Войди с новым паролем.')
    }catch(err){toastInDialog(err.message)}
    finally{submit.disabled=false}
  },true)
})()
