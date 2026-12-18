'use strict'
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {fixture}=require('./entry-fixture.cjs')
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
  console.log('PASS Yandex-only coach, invite, mobile signup, persistent session, recovery and logout (stub provider)')
 }finally{await browser?.close();f.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
