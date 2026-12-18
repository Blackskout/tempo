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
  await client.click('[data-act=logout]')
  await client.click('[data-role=coach]')
  await client.click("button.line")
  await client.waitForSelector('[data-act=plan]')
  await stop()
  await start()
  await client.reload()
  await client.click('[data-role=client]')
  await client.waitForSelector('.done')
  assert.equal(fs.readFileSync(root+'/pilot.db','utf8'),'untouched')
  assert.equal(fs.existsSync(root+'/owner'),false)
  assert.deepEqual(errors,[])
  console.log('PASS demo roles, QR, sync, restart, isolated database')
 }finally{await b.close();await stop()}
}
test().catch(err=>{console.error(err);process.exitCode=1})
