'use strict'
const field=document.querySelector('#link')
const status=document.querySelector('#status')
if(/^#[a-f0-9]{64}$/.test(location.hash)){
  field.value=location.origin+'/join'+location.hash
  document.querySelector('#invite').hidden=false
  document.querySelector('#copy').addEventListener('click',async()=>{
    try {
      await navigator.clipboard.writeText(field.value)
      status.textContent='Ссылка скопирована.'
    } catch {
      field.select()
      status.textContent='Скопируй выделенную ссылку.'
    }
  })
}else{
  status.textContent='Ссылка неполная. Открой её из сообщения тренера.'
}
