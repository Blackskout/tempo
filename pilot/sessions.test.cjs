'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {hash,transaction}=require('./common.cjs')
const {sessions}=require('./sessions.cjs')
const day=86400000

function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  require('./store.cjs').init(db)
  db.exec("INSERT INTO users(id,name,pass) VALUES(1,'Coach','legacy'),(2,'New',NULL)")
  const config={cookie:'tempo',origin:()=>'https://test.example'}
  const legacy=sessions(db,config)
  const personal=sessions(db,{...config,yandexOnly:true})
  const req={headers:{}}
  const writes=[]
  const res={cookie(name,value,opts){
    req.headers.cookie=name+'='+value
    writes.push(opts)
  }}
  return {db,legacy,personal,req,res,writes}
}

test('Personal sessions refresh only on touch and expire after 90 days even with activity', t=>{
  const {db,personal,req,res,writes}=fixture(t)
  const start=Date.now()
  t.mock.timers.enable({apis:['Date'],now:start})
  transaction(db,()=>{req.sid=personal.issueSession(req,res,2,true)})
  assert.equal(personal.currentSid(req),req.sid)
  assert.deepEqual(writes[0],{sameSite:'lax',httpOnly:true,secure:true,maxAge:30*day})
  for(const days of [29,58,87]){
    t.mock.timers.tick(29*day)
    assert.equal(personal.user(req.sid).id,2)
    assert.equal(personal.active(req.sid,2)[0].expires,start+(days+1)*day)
    personal.touch(req,res)
    assert.equal(writes.at(-1).maxAge,Math.min(30,90-days)*day)
  }
  t.mock.timers.tick(3*day)
  personal.touch(req,res)
  assert.equal(personal.currentSid(req),null)
  assert.equal(writes.length,4)
})

test('Idle remembered session expires after 30 days, guest after one day',t=>{
  const {personal,req,res,writes}=fixture(t)
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  for(const remember of [true,false,'true']){
    const days=remember===true?30:1
    req.sid=personal.issueSession(req,res,2,remember)
    assert.equal(writes.at(-1).maxAge,days*day)
    t.mock.timers.tick(days*day-1)
    if(days===1)personal.touch(req,res)
    assert.equal(personal.currentSid(req),req.sid)
    t.mock.timers.tick(1)
    assert.equal(personal.currentSid(req),null)
  }
})

test('Session modes never overlap, pre-migration sessions are legacy, deletion clears policy',t=>{
  const {db,legacy,personal,req,res}=fixture(t)
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash('old'),1,Date.now()+day)
  req.headers.cookie='tempo=old'
  assert.equal(legacy.currentSid(req),hash('old'))
  assert.equal(personal.currentSid(req),null)
  const old=legacy.issueSession(req,res,1)
  assert.equal(personal.currentSid(req),null)
  const current=personal.issueSession(req,res,1)
  assert.equal(legacy.currentSid(req),null)
  assert.equal(personal.active(current,1).length,1)
  assert.equal(legacy.active(old,1).length,2)
  db.exec('PRAGMA foreign_keys=OFF; DELETE FROM sessions')
  assert.equal(db.prepare('SELECT count(*) AS n FROM session_policy').get().n,0)
  assert.equal(personal.currentSid(req),null)
})

test('Legacy recovery cannot assign a password to a Yandex-only user, even with a valid reset code',async t=>{
  const {db,personal,legacy,req,res}=fixture(t)
  const express=require('express'),app=express()
  const {accounts}=require('./accounts.cjs')
  const mail=[]
  const origin=()=>'https://test.example'
  const config={db,cookie:'tempo',origin,local:origin(),customerURL:origin}
  accounts(app,{...config,services:{email:async msg=>mail.push(msg)}})
  db.exec(`UPDATE users SET login='new' WHERE id=2;
    INSERT INTO identities VALUES (2,'email','new@example.org'),(2,'yandex','y2'),(1,'yandex','y1')`)
  db.prepare('INSERT INTO password_resets VALUES(?,?,?)').run(2,hash('known'),Date.now()+60000)
  const only=express()
  accounts(only,{...config,services:{base:origin(),yandexOnly:true,yandex:{}}})
  async function serve(app){
    app.use((err,req,res,next)=>res.status(err.codeStatus||500).json({error:err.message}))
    const server=app.listen(0,'127.0.0.1')
    await require('node:events').once(server,'listening')
    t.after(()=>server.close())
    return async (url,status,body)=>{
      const response=await fetch('http://127.0.0.1:'+server.address().port+url,{
        method:body?'POST':'GET',headers:{...req.headers,'content-type':'application/json'},
        body:body?JSON.stringify(body):undefined})
      assert.equal(response.status,status,url)
    }
  }
  const old=await serve(app),yandex=await serve(only)
  const password='not-an-actual-password'
  await old('/auth',400,{login:'new',password})
  await old('/reset',400,{code:'known',password})
  await old('/identity/forgot',200,{email:'new@example.org'})
  assert.equal(mail.length,0)
  assert.equal(db.prepare('SELECT pass FROM users WHERE id=2').get().pass,null)
  await yandex('/auth',403,{})
  await yandex('/reset',403,{})
  legacy.issueSession(req,res,1)
  await yandex('/security',401)
  personal.issueSession(req,res,1,true)
  await old('/security',401)
  await old('/identity/remove',401,{provider:'yandex',password})
  await yandex('/security',200)
  await yandex('/activity',204,{})
})
