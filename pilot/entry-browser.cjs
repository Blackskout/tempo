'use strict'
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {fixture}=require('./entry-fixture.cjs')

async function checkMobileInvitation(page, url) {
 const {origin,hash}=new URL(url)
 const responses=[]
 page.on('response',response=>responses.push(response.url()))
 await page.goto(url)
 await page.waitForSelector('#open-app:visible')
 assert.equal(await page.getAttribute('#open-app','href'),`tempo://invite/?origin=${origin}${hash}`)
 assert.equal(await page.inputValue('#link'),url)
 assert.match(await page.innerText('#invite'),/Попроси у тренера ссылку на актуальную сборку/)
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))

 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
  configurable:true,
  value:{async writeText(text){window.copiedInvitation=text}},
 }))
 await page.click('#copy')
 assert.equal(await page.evaluate(()=>window.copiedInvitation),url)
 assert.equal(await page.innerText('#status'),'Ссылка скопирована.')
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}))
 await page.click('#copy')
 assert.equal(await page.innerText('#status'),'Скопируй выделенную ссылку.')
 assert.equal(await page.locator('#link').evaluate(field=>field.selectionStart===0&&field.selectionEnd===field.value.length),true)

 assert.ok(responses.includes(origin+'/join'))
 assert.ok(responses.every(responseUrl=>!responseUrl.includes(hash.slice(1))))
 await page.goto(origin+'/join#invalid')
 await page.waitForSelector('#invite',{state:'hidden'})
 assert.equal(await page.getAttribute('#open-app','href'),null)
 assert.match(await page.innerText('#status'),/Ссылка неполная/)
}

async function run(){
 const f=await fixture()
 let browser
 try{
  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  const errors=[]
  async function visit(url,width){
   const page=await browser.newPage({viewport:{width,height:810}})
   page.setDefaultTimeout(6000)
   page.on('pageerror',e=>errors.push(e.message))
   await page.goto(url)
   await page.waitForSelector('#entry')
   assert.equal(await page.locator('input[type=password]').count(),0)
   return page
  }
  const coach=await visit(f.base,1280)
  await coach.click('#entry .primary')
  await coach.click('[data-act=security]')
  await coach.click('[data-act=backup]')
  const code=await coach.locator('#backupCode').innerText()
  assert.match(code,/^[a-f0-9]{32}$/)
  await coach.click('dialog [data-act=close]')
  const {url:mobileUrl}=await coach.evaluate(async()=>{
   const response=await fetch('/invite',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mobile:true}),
   })
   return response.json()
  })
  const invitation=await browser.newPage({viewport:{width:360,height:810}})
  invitation.setDefaultTimeout(6000)
  invitation.on('pageerror',e=>errors.push(e.message))
  await checkMobileInvitation(invitation,mobileUrl)
  await invitation.close()
  await coach.click('[data-act=invite]')
  const url=await coach.locator('#link').inputValue()
  f.yandex.subject='202'
  const client=await visit(url,360)
  assert.match(await client.innerText('#entry'),/Костя/)
  await client.fill('#entry [name=name]','Ира')
  await client.check('#entry [name=confirm]')
  await client.check('#entry [name=remember]')
  await client.click('#entry .primary')
  await client.waitForSelector('[data-act=security]')
  await client.reload()
  await client.waitForSelector('[data-act=security]')
  const session=(await client.context().cookies()).find(c=>c.name==='tempo')
  assert.ok(session.expires-Date.now()/1000>29*86400)
  assert.equal(f.db.prepare('SELECT name FROM users WHERE coach=1').get().name,'Ира')
  f.yandex.subject='303'
  const restored=await visit(f.base,390)
  await restored.click('#entry summary')
  await restored.fill('#entry [name=code]',code)
  await restored.click('#entry .primary')
  await restored.waitForSelector('[data-act=invite]')
  await coach.reload()
  await coach.waitForSelector('#entry')
  assert.deepEqual(errors,[])
  console.log('PASS Yandex-only invitations, mobile invitation handoff, signup, persistent session, recovery and logout (stub provider)')
 }finally{await browser?.close();f.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
