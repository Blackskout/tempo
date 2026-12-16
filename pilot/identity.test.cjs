'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const express=require('express')
const {once}=require('node:events')
const {hash,token}=require('./common.cjs')
const {accounts}=require('./accounts.cjs')

const email='test@example.org'
const password='Only-for-test-1234'
async function fixture(t){
  const db=new DatabaseSync(':memory:')
  require('./store.cjs').init(db)
  const owner=token()
  db.prepare('INSERT INTO invites VALUES (?,NULL,?)').run(hash(owner),Date.now()+60000)
  const app=express(),inbox=[]
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();db.close()})
  const base='http://127.0.0.1:'+server.address().port
  const services={base,email:async mail=>inbox.push(mail),telegram:{
    authorize:({state,redirect})=>redirect+'?state='+state+'&code=test',exchange:async()=>'12345'
  }}
  accounts(app,{db,local:base,origin:()=>base,customerURL:()=>base,cookie:'tempo',services})
  app.use((err,req,res,next)=>res.status(err.codeStatus||500).json({error:err.message}))
  async function send(route,body,cookie='',status=200){
    const res=await fetch(base+route,{method:body?'POST':'GET',headers:{cookie,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,redirect:'manual'})
    assert.equal(res.status,status,route.split('?')[0])
    return {cookie:res.headers.get('set-cookie')?.split(';')[0],result:await res.json().catch(()=>null),to:res.headers.get('location')}
  }
  const {cookie}=await send('/auth',{login:'tester',name:'Тренер',password,code:owner})
  return {send,cookie,inbox,db}
}
test('Only verified email can reset once, revoking every session',async t=>{
  const {send,cookie,inbox}=await fixture(t)
  await send('/identity/email',{email,password},cookie)
  const a=await send('/identity/forgot',{email})
  assert.equal(inbox.length,1)
  await send('/identity/confirm',{code:inbox[0].code},cookie)
  await send('/identity/confirm',{code:inbox[0].code},cookie,400)
  const b=await send('/identity/forgot',{email})
  assert.deepEqual(a.result,b.result)
  await send('/identity/forgot',{email})
  assert.equal(inbox.length,2)
  const reset={email,code:inbox[1].code,password:password+'-new'}
  await send('/identity/reset',reset)
  await send('/identity/reset',reset,'',400)
  await send('/security',null,cookie,401)
  await send('/auth',{login:'tester',password},'',400)
  await send('/auth',{login:'tester',password:reset.password})
})
test('Five failed checks invalidate verification, wrong password sends nothing',async t=>{
  const {send,cookie,inbox}=await fixture(t)
  await send('/identity/email',{email,password:'Incorrect-stub'},cookie,400)
  assert.equal(inbox.length,0)
  await send('/identity/email',{email,password},cookie)
  for(let i=0;i<5;i++)await send('/identity/confirm',{code:'bad'},cookie,400)
  await send('/identity/confirm',{code:inbox[0].code},cookie,400)
  assert.equal((await send('/security',null,cookie)).result.links.email,null)
})
test('OTP expires after 15 min and cannot be used after unlink',async t=>{
  const {send,cookie,inbox}=await fixture(t)
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  await send('/identity/email',{email,password},cookie)
  t.mock.timers.tick(901000)
  await send('/identity/confirm',{code:inbox[0].code},cookie,400)
  await send('/identity/email',{email,password},cookie)
  await send('/identity/confirm',{code:inbox[1].code},cookie)
  await send('/identity/forgot',{email})
  await send('/identity/remove',{provider:'email',password},cookie)
  await send('/identity/reset',{email,password,code:inbox[2].code},'',400)
})
test('Provider callback is bound to the browser and session and consumed once',async t=>{
  const {send,cookie,db}=await fixture(t)
  const link=await send('/identity/start',{provider:'telegram',mode:'link',password},cookie)
  const path=link.result.url.replace(/^https?:\/\/[^/]+/,'')
  const callback=async cookies=>(await send(path,null,cookies,303)).to
  assert.equal(await callback(cookie),'/?identity=failed')
  const both=cookie+'; '+link.cookie
  assert.equal(await callback(both),'/?identity=linked')
  assert.equal(await callback(both),'/?identity=failed')
  await send('/logout',{},cookie)
  db.exec('UPDATE users SET disabled=1')
  const login=await send('/identity/start',{provider:'telegram',mode:'login'})
  const result=await send(login.result.url.replace(/^https?:\/\/[^/]+/,''),null,login.cookie,303)
  assert.equal(result.to,'/?identity=unknown')
  assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n,0)
})
