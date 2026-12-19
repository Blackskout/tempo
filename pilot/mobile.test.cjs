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

test('a new client receives the invited program, reports, and gets a coach reply',async t=>{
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
  const coachCode=token()
  db.prepare('INSERT INTO invites VALUES (?,NULL,?)').run(hash(coachCode),Date.now()+60000)
  const password='Only-for-test-1234'
  const coach=await send('/auth',{login:'coach',name:'Тренер',password,code:coachCode})
  const now=day()
  const tomorrow=new Date(Date.parse(now)+86400000).toISOString().slice(0,10)
  const sessions=[
    {date:now,title:'Ноги',ex:['Присед 3 × 8']},
    {date:tomorrow,title:'Спина',ex:['Тяга 3 × 12']},
  ]
  await send('/invite',{sessions:[sessions[0],sessions[0]]},coach.cookie,400)
  await send('/invite',{sessions:[]},coach.cookie,400)
  const invite=await send('/invite',{sessions},coach.cookie)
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
  assert.deepEqual((await send('/program/'+id,null,coach.cookie)).result,program)
  const rev=state.rows[0].rev
  const files=['food-01.jpg','food-02.jpg'].map(file=>readFileSync(join(__dirname,'showcase',file)))
  const report={action:'report',id,day:now,rev,values:[2200,140,75,240],note:'После тренировки',
    images:files.map(jpeg=>'data:image/jpeg;base64,'+jpeg.toString('base64'))}
  await send('/save',report,client.cookie)
  await send('/save',report,client.cookie,409)
  const {result:coachState}=await send('/state',null,coach.cookie)
  assert.equal(coachState.queue[0].id,id)
  assert.deepEqual(coachState.rows[0].values,report.values)
  assert.equal(coachState.rows[0].note,report.note)
  const paths=coachState.rows[0].images
  assert.equal(paths.length,2)
  for(const [index,path] of paths.entries()){
    const response=await fetch(base+path,{headers:{cookie:coach.cookie}})
    assert.equal(response.status,200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),files[index])
  }
  const reply='Программа подходит'
  await send('/save',{action:'reply',id,day:now,rev:coachState.rows[0].rev,reply},coach.cookie)
  assert.equal((await send('/state',null,client.cookie)).result.rows[0].reply,reply)
})
