'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const express=require('express')
const {accounts}=require('./accounts.cjs')
const {routes}=require('./routes.cjs')
const {day,hash,token}=require('./common.cjs')

async function fixture(t){
  const db=new DatabaseSync(':memory:')
  const store=require('./store.cjs').init(db)
  const app=express()
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();db.close()})
  const base='http://127.0.0.1:'+server.address().port
  accounts(app,{db,store,local:base,origin:()=>base,customerURL:()=>base,cookie:'tempo'})
  routes(app,{db,store})
  app.use((err,req,res,next)=>res.status(err.codeStatus||500).json({error:err.message}))
  async function send(path,body,cookie='',status=200){
    const res=await fetch(base+path,{method:body?'POST':'GET',headers:{cookie,'content-type':'application/json',origin:base},
      body:body?JSON.stringify(body):undefined})
    assert.equal(res.status,status,path)
    return {cookie:res.headers.get('set-cookie')?.split(';')[0],result:await res.json().catch(()=>null)}
  }
  const password='Only-for-test-1234'
  async function coach(login,name){
    const code=token()
    db.prepare('INSERT INTO invites VALUES (?,NULL,?)').run(hash(code),Date.now()+60000)
    return (await send('/auth',{login,name,password,code})).cookie
  }
  async function image(path,cookie,status=200,expected){
    const response=await fetch(base+path,{headers:{cookie}})
    assert.equal(response.status,status,path)
    const bytes=Buffer.from(await response.arrayBuffer())
    if(expected)assert.deepEqual(bytes,expected,path)
  }
  return {db,send,coach,image,password}
}

function reportImages(){
  return ['food-01.jpg','food-02.jpg'].map(file=>readFileSync(join(__dirname,'showcase',file)))
}

test('a new client receives the invited program, reports, and gets a coach reply',async t=>{
  const {db,send,coach,image,password}=await fixture(t)
  const coachCookie=await coach('coach','Тренер')
  const now=day()
  const tomorrow=new Date(Date.parse(now)+86400000).toISOString().slice(0,10)
  const sessions=[
    {date:now,title:'Ноги',ex:['Присед 3 × 8']},
    {date:tomorrow,title:'Спина',ex:['Тяга 3 × 12']},
  ]
  await send('/invite',{sessions:[sessions[0],sessions[0]]},coachCookie,400)
  await send('/invite',{sessions:[]},coachCookie,400)
  const invite=await send('/invite',{sessions},coachCookie)
  const code=new URL(invite.result.url).hash.slice(1)
  assert.ok(invite.result.expiresAt>Date.now())
  const credentials={login:'client',name:'Клиент',password,code}
  // A failed enrollment leaves both the invitation and the client database unchanged.
  db.exec("CREATE TRIGGER reject_initial_program BEFORE INSERT ON workouts BEGIN SELECT RAISE(ABORT,'test'); END")
  await send('/auth',credentials,'',500)
  assert.equal(db.prepare('SELECT id FROM users WHERE login=?').get('client'),undefined)
  assert.ok(db.prepare('SELECT key FROM invite_programs WHERE key=?').get(hash(code)))
  db.exec('DROP TRIGGER reject_initial_program')
  const client=await send('/auth',credentials)
  await send('/auth',{...credentials,login:'other'},'',400)
  assert.equal(db.prepare('SELECT key FROM invite_programs WHERE key=?').get(hash(code)),undefined)
  const {result:state}=await send('/state',null,client.cookie)
  assert.equal(state.u.name,'Клиент')
  const id=state.u.id
  await send('/invite',{sessions},client.cookie,403)
  await send('/program/'+state.u.coach,null,client.cookie,403)
  const {result:program}=await send('/program/'+id,null,client.cookie)
  assert.deepEqual(program.sessions,sessions.map(lesson=>({...lesson,done:[]})))
  assert.deepEqual((await send('/program/'+id,null,coachCookie)).result,program)
  const rev=state.rows[0].rev
  const files=reportImages()
  const report={action:'report',id,day:now,rev,values:[2200,140,75,240],note:'После тренировки',
    images:files.map(jpeg=>'data:image/jpeg;base64,'+jpeg.toString('base64'))}
  await send('/save',report,client.cookie)
  await send('/save',report,client.cookie,409)
  const {result:coachState}=await send('/state',null,coachCookie)
  assert.equal(coachState.queue[0].id,id)
  assert.deepEqual(coachState.rows[0].values,report.values)
  assert.equal(coachState.rows[0].note,report.note)
  const paths=coachState.rows[0].images
  assert.equal(paths.length,2)
  for(const [index,path] of paths.entries())await image(path,coachCookie,200,files[index])
  const reply='Программа подходит'
  await send('/save',{action:'reply',id,day:now,rev:coachState.rows[0].rev,reply},coachCookie)
  assert.equal((await send('/state',null,client.cookie)).result.rows[0].reply,reply)
})

test('two coach-client pairs keep separate data through access revocation and restoration',async t=>{
  const {send,coach,image,password}=await fixture(t)
  const today=day()
  const files=reportImages()

  async function pair(code,title,exercise,values,photos){
    const coachCookie=await coach('coach-'+code,'Тренер '+code)
    const sessions=[{date:today,title,ex:[exercise]}]
    const {result:invite}=await send('/invite',{sessions},coachCookie)
    const credentials={login:'client-'+code,password}
    const {cookie:clientCookie}=await send('/auth',{...credentials,name:'Клиент '+code,code:new URL(invite.url).hash.slice(1)})
    const {result:state}=await send('/state',null,clientCookie)
    const id=state.u.id
    const note='Учебный отчёт '+code
    const images=photos.map(jpeg=>'data:image/jpeg;base64,'+jpeg.toString('base64'))
    await send('/save',{action:'report',id,day:today,rev:state.rows[0].rev,values,note,images},clientCookie)
    const {result:pending}=await send('/state',null,coachCookie)
    assert.deepEqual(pending.queue.map(entry=>entry.id),[id])
    const reply='Ответ тренера '+code
    const row=pending.rows[0]
    assert.equal(row.images.length,2)
    assert.notEqual(row.images[0],row.images[1])
    await send('/save',{action:'reply',id,day:today,rev:row.rev,reply},coachCookie)
    return {id,coachCookie,clientCookie,credentials,sessions,values,note,images:row.images,photos,reply}
  }

  async function verifyPair(saved){
    const {id,coachCookie,clientCookie,sessions,values,note,images,photos,reply}=saved
    for(const cookie of [coachCookie,clientCookie]){
      const {result:program}=await send('/program/'+id,null,cookie)
      assert.deepEqual(program.sessions,sessions.map(session=>({...session,done:[]})))
      const {result:state}=await send('/state',null,cookie)
      assert.deepEqual(state.rows.map(row=>row.id),[id])
      assert.deepEqual(state.queue,[])
      const row=state.rows[0]
      assert.deepEqual(row.values,values)
      assert.equal(row.note,note)
      assert.equal(row.reply,reply)
      assert.deepEqual(row.images,images)
      for(const [index,path] of images.entries())await image(path,cookie,200,photos[index])
    }
  }

  const a=await pair('a','Ноги','Присед 3 × 8',[2200,140,75,240],files)
  const b=await pair('b','Спина','Тяга 4 × 10',[2000,110,60,220],[...files].reverse())
  await verifyPair(a)
  await verifyPair(b)
  for(const [outside,inside] of [[a,b],[b,a]]){
    for(const cookie of [outside.coachCookie,outside.clientCookie]){
      await send('/program/'+inside.id,null,cookie,403)
      for(const path of inside.images)await image(path,cookie,403)
    }
  }

  const {cookie:secondSession}=await send('/auth',a.credentials)
  await send('/access',{id:a.id,disabled:true},a.coachCookie)
  const {result:blocked}=await send('/security',null,a.coachCookie)
  assert.deepEqual(blocked.blocked.map(entry=>entry.id),[a.id])
  assert.deepEqual((await send('/state',null,a.coachCookie)).result.rows,[])
  await send('/program/'+a.id,null,a.coachCookie,403)
  for(const cookie of [a.clientCookie,secondSession]){
    await send('/state',null,cookie,401)
    for(const path of a.images)await image(path,cookie,401)
  }
  for(const path of a.images)await image(path,a.coachCookie,403)
  await send('/auth',a.credentials,'',400)
  await verifyPair(b)

  await send('/access',{id:a.id,disabled:false},a.coachCookie)
  for(const cookie of [a.clientCookie,secondSession]){
    await send('/state',null,cookie,401)
    for(const path of a.images)await image(path,cookie,401)
  }
  const {cookie:clientCookie}=await send('/auth',a.credentials)
  await verifyPair({...a,clientCookie})
  await verifyPair(b)
})
