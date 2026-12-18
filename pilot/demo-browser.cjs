'use strict'
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const {setTimeout:wait}=require('node:timers/promises')
const root=fs.mkdtempSync('/tmp/tempo-roles-')
const url='http://127.0.0.1:18449/'
const lan=process.argv[2]||''
let server
async function start(){
 server=spawn(process.execPath,['app.cjs',root,'18449','0',lan,'demo'],{stdio:'inherit'})
 for(let i=0;i<60;i++){
  await wait(100)
  assert.equal(server.exitCode,null)
  if(await fetch(url+'identity').then(r=>r.json()).then(r=>r.demo).catch(()=>false))return
 }
 throw Error('Server did not start')
}
async function stop(){
 if(server?.exitCode===null&&server.signalCode===null){
  const done=once(server,'exit')
  server.kill()
  await done
 }
}
async function test(){
 const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
 try{
  fs.writeFileSync(root+'/pilot.db','untouched')
  fs.writeFileSync(root+'/identity.json','not a config')
  await start()
  const errors=[]
  async function visit(addr,width){
   const p=await b.newPage({viewport:{width,height:840}})
   p.setDefaultTimeout(7500)
   p.on('pageerror',e=>errors.push(e.message))
   await p.goto(addr)
   await p.waitForSelector('[data-role=coach]')
   assert.equal(await p.locator('input').count(),0)
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   return p
  }
  const coach=await visit(url,1366)
  await coach.click('[data-role=coach]')
  await coach.click('[data-act=signin]')
  const link=await coach.inputValue('#link')
  assert.equal(link,lan?'http://'+lan+':18449':url.slice(0,-1))
  await coach.click('[data-act=close]')
  const client=await visit(link,360)
  await client.click('[data-role=client]')
  await client.click('[data-act="tick:0"]')
  await client.waitForSelector('.done')
  await coach.waitForFunction(()=>document.querySelector('aside .exercise')?.textContent.includes('✓'))
  await coach.click('[data-act=schedule]')
  await coach.click('#sessions summary')
  await coach.fill('#sessions textarea','Жим гантелей · 3 × 10\nНовая тяга · 4 × 8')
  await coach.click('#sessions summary')
  await coach.click('#more')
  await coach.fill('#sessions details:last-child [name=title]','Спина')
  await coach.fill('#sessions details:last-child textarea','Тяга · 3 × 10')
  await coach.click('#sessions details:last-child .copy')
  await coach.fill('#sessions details:last-child [name=title]','Ноги')
  coach.once('dialog',d=>d.accept())
  await coach.click('#schedule .primary')
  await coach.waitForSelector('dialog',{state:'hidden'})
  await client.click('[data-act=schedule]')
  await client.waitForSelector('#sessions details:nth-child(3)')
  assert.equal(await client.locator('#schedule input').count(),0)
  assert.equal(await client.locator('#sessions details:last-child b').innerText(),'Ноги')
  await client.click('#sessions details:last-child summary')
  assert.match(await client.innerText('#sessions details:last-child'),/Тяга/)
  assert.ok(await client.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth))
  await client.click('[data-act=close]')
  await client.waitForSelector('.upcoming')
  await client.waitForSelector('.done')
  for(const [i,n] of [1800,120,70,200].entries())await client.fill('[name=n'+i+']',String(n))
  await client.fill('[name=note]','Первый вариант')
  await client.click('#report .primary')
  await coach.fill('#reply textarea','Ответ тренера')
  await coach.click('#reply .primary')
  await client.waitForSelector('.answer')
  await client.fill('[name=note]','Исправлено')
  await client.click('#report .primary')
  await client.click('.day-history summary')
  assert.match(await client.innerText('.day-history'),/Первый вариант/)
  assert.match(await client.innerText('.day-history'),/Ответ тренера/)
  assert.equal(await client.locator('.answer').count(),0)
  await coach.click('.day-history summary')
  assert.match(await coach.innerText('.day-history'),/Ответ тренера/)
  assert.equal(await coach.inputValue('#reply textarea'),'')
  await client.click('[data-act=logout]')
  await client.click('[data-role=coach]')
  await client.click("button.line")
  await client.waitForSelector('[data-act=plan]')
  await client.click('[data-act=schedule]')
  await client.click('#sessions details:last-child summary')
  assert.ok(await client.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth))
  await client.click('[data-act=close]')
  await stop()
  await start()
  await client.reload()
  await client.click('[data-role=client]')
  await client.waitForSelector('.done')
  await client.click('[data-act=schedule]')
  await client.waitForSelector('#sessions details:nth-child(3)')
  assert.equal(fs.readFileSync(root+'/pilot.db','utf8'),'untouched')
  assert.equal(fs.existsSync(root+'/owner'),false)
  assert.deepEqual(errors,[])
  console.log('PASS demo roles, QR, sync, restart, isolated database')
 }finally{await b.close();await stop()}
}
test().catch(err=>{console.error(err);process.exitCode=1})
