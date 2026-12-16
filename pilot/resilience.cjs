// Isolated browser test. No production credentials, files, listeners or screenshots.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const cp=require('node:child_process')
const path=require('node:path')
const dir=fs.mkdtempSync('/tmp/tempo-resilience-')
const port='18438',url='http://127.0.0.1:'+port+'/'
const server=cp.spawn(process.execPath,[path.join(__dirname,'app.cjs'),dir,port],{stdio:'inherit'})

async function register(page,link,login){
 await page.goto(link)
 await page.fill('[name=name]',login)
 await page.fill('[name=login]',login)
 await page.fill('[name=password]','Example-Tests1234')
 await page.click('#auth .primary')
 await page.waitForSelector('#account button')
}
async function assertDraft(page,photo,note){
 await page.waitForSelector('#draftStatus:has-text("Черновик сохранён")')
 assert.equal(await page.inputValue('[name=note]'),note)
 assert.equal(await page.getAttribute('#files img','src'),photo)
 assert.deepEqual(await page.locator('#report .fields input').evaluateAll(ns=>ns.map(n=>n.value)),['2010','113.5','80','210'])
}
async function changePlan(coach){
 await coach.click('[data-act=plan]')
 await coach.click('[data-act="sample:2"]')
 const save=coach.waitForResponse(url+'save')
 await coach.click('#plan .primary')
 assert.equal((await save).status(),200)
 await coach.waitForSelector('aside h3:has-text("Ноги")')
}
async function run(){
 let browser
 try{
  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  const coach=await browser.newPage()
  const client=await browser.newPage({viewport:{width:375,height:812}})
  const errors=[]
  for(const page of [coach,client]){
   page.setDefaultTimeout(10000)
   page.on('pageerror',e=>errors.push(e.message))
  }
  assert.equal(server.exitCode,null)
  await register(coach,url+'#'+fs.readFileSync(dir+'/owner','utf8'),'coach1')
  await coach.click('[data-act=invite]')
  const link=await coach.inputValue('dialog[open] #link')
  await coach.click('[data-act=close]')
  await register(client,link,'client1')
  await client.waitForSelector('#report')
  await client.context().setOffline(true)
  for(const [i,value] of ['2010','113.5','80','210'].entries())await client.fill('[name=n'+i+']',value)
  const note='Черновик без связи'
  await client.fill('[name=note]',note)
  const png=await client.evaluate(()=>{
   const c=document.createElement('canvas'),g=c.getContext('2d')
   g.fillStyle='orange'
   g.fillRect(0,0,100,100)
   return c.toDataURL('image/png').split(',')[1]
  })
  await client.setInputFiles('#attach',{name:'orange.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  const photo=await client.getAttribute('#files img','src')
  assert.match(photo,/^data:image\/jpeg;base64,/)
  await client.click('#report .primary')
  await client.waitForSelector('#toast:has-text("Нет связи")')
  await assertDraft(client,photo,note)
  await client.context().setOffline(false)
  await client.reload()
  await assertDraft(client,photo,note)
  console.log('PASS offline draft and reload')
  // Edit a restored draft to exercise the optimistic race while typing.
  const edit=note+' после восстановления'
  await client.fill('[name=note]',edit)
  await assertDraft(client,photo,edit)
  await changePlan(coach)
  const saves=[]
  client.on('response',response=>{if(response.url()===url+'save')saves.push(response.status())})
  await client.click('#report .primary')
  await client.waitForSelector('.conflict')
  await assertDraft(client,photo,edit)
  assert.equal(await client.innerText('.hero h2'),'Ноги')
  assert.deepEqual(saves,[409])
  const prompts=[]
  client.on('dialog',async dialog=>{
   prompts.push(dialog.message())
   if(prompts.length===1)await dialog.dismiss()
   else await dialog.accept()
  })
  await client.click('#report .primary')
  assert.match(prompts[0],/Данные на сервере изменились/)
  assert.deepEqual(saves,[409])
  await assertDraft(client,photo,edit)
  await client.click('#report .primary')
  await client.waitForSelector('#toast:has-text("получен")')
  assert.equal(prompts.length,2)
  assert.deepEqual(saves,[409,200])
  await client.reload()
  await client.waitForSelector('#report')
  assert.equal(await client.innerText('#draftStatus'),'')
  assert.equal(await client.inputValue('[name=note]'),edit)
  assert.match(await client.getAttribute('#files img','src'),/^\/image\//)
  await coach.waitForSelector('aside .shots img')
  assert.equal(await coach.innerText('aside .note'),edit)
  assert(await coach.evaluate(()=>document.querySelector('aside .shots img').decode().then(()=>true)))
  assert.deepEqual(errors,[])
  console.log('PASS conflict, cancel, explicit confirmation and submission')
 }finally{
  try{await browser?.close()}finally{server.kill()}
 }
}
run().catch(error=>{console.error(error);process.exitCode=1})
