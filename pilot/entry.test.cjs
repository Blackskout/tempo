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
