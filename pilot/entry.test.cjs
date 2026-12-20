'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {fixture}=require('./entry-fixture.cjs')
const {hash,token}=require('./common.cjs')
async function start(t){
 const f=await fixture()
 t.after(f.close)
 async function send(path,body,cookie='',status=200){
   const r=await fetch(new URL(path,f.base),{method:body?'POST':'GET',headers:{cookie,'content-type':'application/json'},
     body:body?JSON.stringify(body):undefined,redirect:'manual'})
   const cookies=r.headers.getSetCookie().map(s=>s.split(';')[0])
   const json=await r.json().catch(()=>null)
   assert.equal(r.status,status,path.split('?')[0]+' '+JSON.stringify(json))
   return {json,to:r.headers.get('location'),cookie:cookies.find(s=>s.startsWith('tempo='))||cookies[0]}
 }
 async function flow(subject,mode,props={},sid=''){
   f.yandex.subject=subject
   const {json,cookie}=await send('/entry/start',{mode,...props},sid)
   const finish=()=>send(json.url,null,[sid,cookie].filter(Boolean).join('; '),303)
   return {finish,url:json.url}
 }
 const coach=(await (await flow('101','login')).finish()).cookie
 return {...f,send,flow,coach}
}
test('An invite cannot register a coach, relink an account or survive concurrent redemption',async t=>{
 const {db,send,flow,coach}=await start(t)
 const root=token()
 db.prepare('INSERT INTO invites VALUES (?,NULL,?)').run(hash(root),Date.now()+1e5)
 await send('/entry/preview',{code:root},'',400)
 await send('/auth',{},'',403)
 await send('/reset',{},'',403)
 const code=(await send('/invite',{},coach)).json.url.split('#')[1]
 assert.equal((await send('/entry/preview',{code})).json.coach,'Костя')
 const props={name:'Маша',code,remember:true}
 assert.equal((await (await flow('101','join',props)).finish()).to,'/?identity=conflict')
 const a=await flow('102','join',props), b=await flow('103','join',props)
 assert.equal((await send(a.url,null,'',303)).to,'/?identity=failed')
 const first=await a.finish()
 assert.equal(first.to,'/?identity=login')
 assert.equal((await b.finish()).to,'/?identity=expired')
 assert.equal((await a.finish()).to,'/?identity=failed')
 const row=db.prepare('SELECT * FROM users WHERE coach=1').get()
 assert.equal(row.name,'Маша')
 assert.equal(row.pass,null)
 assert.equal(db.prepare('SELECT count(*) n FROM users').get().n,2)
 await send('/entry/start',{mode:'backup'},first.cookie,403)
 await send('/entry/backup',{},first.cookie,403)
 await send('/access',{id:row.id,disabled:true},coach)
 await send('/security',null,first.cookie,401)
 assert.equal((await (await flow('102','login')).finish()).to,'/?identity=unknown')
})
test('Coach backup needs matching reauthentication, rotates and is only redeemable once',async t=>{
 const {db,send,flow,coach}=await start(t)
 const backup=id=>flow(id,'backup',{},coach).then(f=>f.finish())
 await send('/entry/backup',{},coach,403)
 assert.equal((await backup('404')).to,'/?identity=failed')
 await send('/entry/backup',{},coach,403)
 async function generate(){
  assert.equal((await backup('101')).to,'/?identity=backup')
  const {code}=(await send('/entry/backup',{},coach)).json
  assert.match(code,/^[a-f0-9]{32}$/)
  assert.equal(db.prepare('SELECT digest FROM coach_backup').get().digest,hash(code))
  return code
 }
 const old=await generate()
 await send('/entry/backup',{},coach,403)
 const code=await generate()
 await send('/entry/start',{mode:'recover',code:old},'',400)
 const a=await flow('303','recover',{code}),b=await flow('304','recover',{code})
 assert.equal((await a.finish()).to,'/?identity=recovered')
 assert.equal((await b.finish()).to,'/?identity=expired')
 await send('/security',null,coach,401)
 assert.equal((await (await flow('101','login')).finish()).to,'/?identity=unknown')
 assert.equal((await (await flow('303','login')).finish()).to,'/?identity=login')
 assert.equal(db.prepare('SELECT count(*) n FROM users').get().n,1)
})
test('Missing link prevents switching, expiry is checked again after OAuth',async t=>{
 const {db,send,flow,coach}=await start(t)
 const code=(await send('/invite',{},coach)).json.url.split('#')[1]
 const join=await flow('202','join',{name:'Ира',code})
 db.exec('UPDATE invites SET expires=0')
 assert.equal((await join.finish()).to,'/?identity=expired')
 db.exec("INSERT INTO users(name,coach) VALUES('Лена',1)")
 assert.throws(()=>require('./entry.cjs').checkReady(db),/Яндекс ID/)
})
test('Mobile invitation assigns a program only when the initiating app completes sign-in',async t=>{
 const {base,db,yandex,send,coach}=await start(t)
 const date=require('./common.cjs').day()
 const sessions=[{date,title:'Тренировка A',ex:['Приседания']}]
 const invite=(await send('/invite',{sessions,mobile:true},coach)).json
 assert.match(invite.url,/\/join#[a-f0-9]{64}$/)
 const code=invite.url.split('#')[1]
 const {json}=await send('/entry/mobile/start',{mode:'join',code,name:'Маша',remember:true})
 assert.match(json.key,/^[a-f0-9]{64}$/)
 assert.ok(!json.url.includes(json.key))
 await send('/entry/mobile/claim',{key:json.key},'',202)
 yandex.subject='201'
 const browser=await send(json.url,null,coach,303)
 assert.ok(browser.cookie.startsWith('tempo_entry='))
 await send(json.url,null,'',410)
 const callback=await send(browser.to,null,browser.cookie+'; '+coach,303)
 assert.equal(callback.to,'/entry/mobile/return')
 assert.ok(!callback.cookie?.startsWith('tempo='))
 assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n,1)
 const page=await fetch(base+callback.to)
 assert.match(await page.text(),/ru\.tempo\.pilot:\/\/entry\/return/)
 await send('/entry/mobile/claim',{key:token()},'',410)
 const client=(await send('/entry/mobile/claim',{key:json.key})).cookie
 const state=(await send('/state',null,client)).json
 assert.equal(state.u.name,'Маша')
 assert.equal(state.u.coach,1)
 assert.deepEqual((await send('/program/'+state.u.id,null,client)).json.sessions[0].ex,['Приседания'])
 await send('/entry/mobile/claim',{key:json.key},'',410)
 await send('/entry/preview',{code},'',400)
})
test('Mobile login can be denied safely and an expired invitation stays unusable after browser approval',async t=>{
 const {db,yandex,send,coach}=await start(t)
 const {json}=await send('/entry/mobile/start',{mode:'login'})
 const browser=await send(json.url,null,'',303)
 await send(browser.to,null,'',303)
 await send('/entry/mobile/claim',{key:json.key},'',202)
 const rejected=new URL(browser.to)
 rejected.searchParams.delete('code')
 rejected.searchParams.set('error','access_denied')
 await send(rejected.href,null,browser.cookie,303)
 await send('/entry/mobile/claim',{key:json.key},'',409)
 const code=(await send('/invite',{},coach)).json.url.split('#')[1]
 const join=(await send('/entry/mobile/start',{mode:'join',code,name:'Ира'})).json
 yandex.subject='202'
 const browserJoin=await send(join.url,null,'',303)
 await send(browserJoin.to,null,browserJoin.cookie,303)
 db.exec('UPDATE invites SET expires=0')
 const expired={error:'Приглашение истекло или уже использовано. Попроси новое у тренера.',code:'invite_unavailable'}
 assert.deepEqual((await send('/entry/preview',{code},'',400)).json,expired)
 assert.deepEqual((await send('/entry/mobile/start',{mode:'join',code,name:'Ира'},'',400)).json,expired)
 assert.deepEqual((await send('/entry/mobile/claim',{key:join.key},'',409)).json,expired)
 assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n,1)
 const retry=(await send('/entry/mobile/start',{mode:'login'})).json
 yandex.subject='101'
 const browserRetry=await send(retry.url,null,'',303)
 await send(browserRetry.to,null,browserRetry.cookie,303)
 await send('/state',null,(await send('/entry/mobile/claim',{key:retry.key})).cookie)
})
