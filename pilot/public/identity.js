// Public sign-in choices and authenticated links are separate server responses.
// This script loads before ui.js, so only event handlers use its UI helpers.
const identityUI = (() => {
  const names = {email:'Почта',telegram:'Telegram',yandex:'Яндекс ID'}
  const social = ['telegram','yandex']
  const result = new URL(location.href)
  const outcome = result.searchParams.get('identity')
  if (outcome !== null) {
    result.searchParams.delete('identity')
    history.replaceState(null,'',result.pathname+result.search+result.hash)
    window.addEventListener('DOMContentLoaded',()=>{
      if (code) return
      const messages = new Map([
        ['linked','Способ входа привязан.'],
        ['login','Вход выполнен.'],
        ['failed','Не удалось подтвердить вход. Попробуй ещё раз.'],
        ['unknown','Этот аккаунт ещё не привязан. Войди по паролю и открой «Безопасность».']
      ])
      if (messages.has(outcome)) toast(messages.get(outcome))
    })
  }

  async function options() {
    // The public method list does not depend on session status. Never use a
    // failed configuration request to sign out or redraw an active account.
    try {
      const response=await fetch('/identity',{signal:AbortSignal.timeout(6000)})
      if (!response.ok) return {}
      const values=await response.json()
      return Object.fromEntries(Object.keys(names).map(key=>[key,values[key]===true]))
    } catch { return {} }
  }

  async function signIn(form) {
    const methods=await options()
    if (!form.isConnected) return
    if (form.querySelector('[name=name]')) {
      if (Object.values(methods).some(Boolean)) {
        const note=document.createElement('p')
        note.textContent='После регистрации открой «Безопасность», чтобы '+
          (methods.email&&social.some(key=>methods[key])?'привязать почту или другой способ входа.':
            methods.email?'подтвердить почту для восстановления пароля.':'привязать другой способ входа.')
        form.append(note)
      }
      return
    }
    const providers=social.filter(key=>methods[key])
    const panel=document.createElement('div')
    panel.className='identity-signin'
    panel.innerHTML=btn('recover','Не помню пароль','text-action')+
      (providers.length?'<p>Для привязанных аккаунтов</p>'+
        providers.map(key=>btn('login-'+key,'Войти через '+names[key])).join(''):'')
    panel.querySelector('[data-act=recover]').dataset.email=methods.email?'yes':'no'
    form.append(panel)
  }

  function links(methods,linked={}) {
    const keys=Object.keys(names).filter(key=>methods[key])
    if (!keys.length) return ''
    return `<section class="identity-settings">
      <h3>Способы входа и восстановления</h3>
      ${keys.map(key=>{
        const connected=!!linked[key]
        const status=key==='email'?(connected?esc(linked.email)+' · подтверждена':'Для восстановления пароля'):
          connected?'Аккаунт привязан':'Для входа без пароля ТЕМП'
        return `<div class="identity-row">
          <div><b>${names[key]}</b><p>${status}</p></div>
          ${btn((connected?'remove-':'link-')+key,connected?'Отвязать':'Привязать')}
        </div>`
      }).join('')}
    </section>`
  }

  const emailField='<label>Электронная почта<input type="email" name="email" required maxlength="254" autocomplete="email" autocapitalize="none"></label>'
  const passwordField='<label>Текущий пароль ТЕМП<input type="password" name="password" required minlength="10" maxlength="100" autocomplete="current-password"></label>'
  const newPassword='<label>Новый пароль ТЕМП<input type="password" name="password" required minlength="10" maxlength="100" placeholder="От 10 символов" autocomplete="new-password"></label>'
  const codeField='<label>Код из письма<input name="code" type="text" inputmode="numeric" pattern="[0-9]{8}" required minlength="8" maxlength="8" autocomplete="one-time-code" placeholder="8 цифр"></label>'

  function dialog(id,title,content,label,after='') {
    show(`<form id="${id}" class="identity-form">
      <div class="spread"><h2>${title}</h2>${close()}</div>
      ${content}
      <p class="warn" role="alert"></p>
      <button class="primary">${label}</button>${after}
    </form>`)
    modal.scrollTop=0
    modal.querySelector('input')?.focus()
    return modal.querySelector('form')
  }
  function recover() {
    dialog('emailForgot','Новый пароль','<p>Введи адрес, который ты подтвердил в разделе «Безопасность».</p>'+emailField,
      'Получить код',btn('manual-recover','Есть код от владельца пилота','text-action'))
  }
  function manage(provider,remove) {
    const name=names[provider]
    if (remove) {
      const warning=provider==='email'?'Восстановление пароля по почте станет недоступно.':
        'Для следующего входа через '+name+' потребуется повторная привязка.'
      dialog('identityRemove','Отвязать '+(provider==='email'?'почту':name)+'?',
        '<p>'+warning+' Вход по паролю сохранится.</p>'+passwordField,'Отвязать',btn('security','Назад','text-action')).dataset.provider=provider
    } else if (provider==='email') {
      dialog('emailLink','Привязать почту','<p>Пришлём код подтверждения на этот адрес.</p>'+emailField+passwordField,
        'Получить код',btn('security','Назад','text-action'))
    } else {
      dialog('socialLink','Привязать '+name,
        '<p>Подтверди пароль ТЕМП. Затем откроется '+name+' для подтверждения привязки.</p>'+passwordField,
        'Продолжить',btn('security','Назад','text-action')).dataset.provider=provider
    }
  }

  function redirect(url) {
    const target=new URL(url)
    if (target.protocol!=='https:'&&target.origin!==location.origin) throw Error('Не удалось открыть страницу входа.')
    location.assign(target.href)
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest('button[data-act]')
    const match=/^(login|link|remove)-(email|telegram|yandex)$/.exec(button?.dataset.act)
    if (!match) return
    event.stopImmediatePropagation()
    const [,action,provider]=match
    if (reading||saving) return
    if (action!=='login') {
      if (state) manage(provider,action==='remove')
      return
    }
    if (state||code||!social.includes(provider)) return
    const form=button.closest('#auth')
    if (!form) return
    form.inert=true
    try {
      const {url}=await api('identity/start',{provider,mode:'login'})
      if (form.isConnected&&!state&&!code) redirect(url)
    } catch (error) { toast(error.message) }
    finally { form.inert=false }
  },true)

  const endpoints={
    emailLink:'email',emailConfirm:'confirm',emailForgot:'forgot',emailReset:'reset',
    identityRemove:'remove',socialLink:'start'
  }
  document.addEventListener('submit',async event=>{
    const form=event.target
    if (!Object.hasOwn(endpoints,form.id)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (form.inert||reading||saving) return
    const payload=Object.fromEntries(new FormData(form))
    if (form.dataset.provider) payload.provider=form.dataset.provider
    if (form.id==='socialLink') payload.mode='link'
    if (form.id==='emailReset') payload.email=form.dataset.email
    if (payload.email) payload.email=payload.email.trim()
    const errorBox=form.querySelector('[role=alert]')
    errorBox.textContent=''
    form.inert=true
    try {
      const response=await api('identity/'+endpoints[form.id],payload)
      if (!form.isConnected||!modal.open) return
      if (form.id==='socialLink') return redirect(response.url)
      if (form.id==='emailLink') {
        dialog('emailConfirm','Подтверди почту','<p>Введи код из письма на '+esc(payload.email)+'.</p>'+codeField,
          'Подтвердить почту',btn('link-email','Изменить адрес','text-action'))
        return
      }
      if (form.id==='emailForgot') {
        dialog('emailReset','Новый пароль',
          '<p>Если этот адрес подтверждён в ТЕМП, на него придёт код. После смены пароля войди заново на всех устройствах.</p>'+
          codeField+newPassword,'Изменить пароль',btn('email-resend','Запросить код ещё раз','text-action')).dataset.email=payload.email
        return
      }
      modal.close()
      modal.replaceChildren()
      if (form.id==='emailReset') {
        const password=$('#auth [name=password]')
        if (password) {password.value='';password.focus()}
        toast('Пароль изменён. Войди с новым паролем.')
      } else {
        toast(form.id==='emailConfirm'?'Почта подтверждена.':'Привязка удалена.')
      }
    } catch (error) {
      if (modal.open&&form.isConnected) errorBox.textContent=error.message
      else toast(error.message)
    } finally { form.inert=false }
  },true)
  document.querySelector('dialog').addEventListener('close',event=>{
    if (!event.target.open&&event.target.querySelector('.identity-form, #recovery')) event.target.replaceChildren()
  })
  return {options,signIn,links,recover}
})()
