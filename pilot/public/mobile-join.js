'use strict'
const invite = document.querySelector('#invite')
const openApp = document.querySelector('#open-app')
const field = document.querySelector('#link')
const status = document.querySelector('#status')

function showInvite() {
  const {origin, hash} = location
  if (!/^#[a-f0-9]{64}$/.test(hash)) {
    invite.hidden = true
    openApp.removeAttribute('href')
    field.value = ''
    status.textContent = 'Ссылка неполная. Открой её из сообщения тренера.'
    return
  }

  openApp.href = `tempo://invite/?origin=${origin}${hash}`
  field.value = `${origin}/join${hash}`
  status.textContent = ''
  invite.hidden = false
}

document.querySelector('#copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(field.value)
    status.textContent = 'Ссылка скопирована.'
  } catch {
    field.select()
    status.textContent = 'Скопируй выделенную ссылку.'
  }
})

showInvite()
window.addEventListener('hashchange', showInvite)
