const test=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {once}=require('node:events')
const express=require('express')
const {day}=require('./common.cjs')

async function fixture(t){
 const db=new DatabaseSync(':memory:'),store=require('./store.cjs').init(db),app=express()
 db.exec("INSERT INTO users(name,coach) VALUES('A',NULL),('B',1),('C',NULL),('D',3)")
 for(const id of [2,4])require('./reporting.cjs').enrol(db,id)
 app.use(express.json(),(req,res,next)=>{
  req.user={...db.prepare('SELECT * FROM users WHERE id=?').get(+req.headers.actor),scope:req.headers.actor}
  next()
 })
 require('./routes.cjs').routes(app,{db,store})
 app.use((err,req,res,next)=>res.status(err.codeStatus||500).json({error:err.message}))
 const s=app.listen(0,'127.0.0.1')
 t.after(()=>{s.close();db.close()})
 await once(s,'listening')
 async function call(actor,path='state',body,status=200,headers={}){
  const r=await fetch('http://127.0.0.1:'+s.address().port+'/'+path,{headers:{actor,'Content-Type':'application/json',...headers},method:body?'POST':'GET',body:body&&JSON.stringify(body)})
  assert.equal(r.status,status,path)
  return r.status===204?null:r.json()
 }
 const save=(actor,props,status)=>call(actor,'save',{id:2,day:day(),rev:store.load(2,props.day??day()).rev,...props},status)
 return {call,db,store,save}
}
const yesterday=new Date(Date.parse(day())-86400000).toISOString().slice(0,10)
const photo={action:'report',images:['data:image/jpeg;base64,/9j/2Q=='],note:'Фото',values:[null,null,null,null]}

test('Previous days, enrollment, queue visibility and corrections',async t=>{
 const {call,db,save}=await fixture(t)
 assert.deepEqual((await call(1,'state?day='+yesterday)).rows,[])
 await call(2,'state?day='+yesterday,null,400)
 await save(2,{...photo,day:yesterday},400)
 db.prepare('UPDATE enrolment SET since=? WHERE uid=2').run(yesterday)
 const before=await call(1)
 await save(2,{...photo,day:yesterday})
 const changed=await call(1,'state',null,200,{'X-Version':before.stamp,'X-Tempo-Delta':'1'})
 assert.equal(changed.queue[0].day,yesterday)
 assert.equal(changed.queue[0].corrected,false)
 assert.deepEqual(changed.rows,[])
 for(const actor of [2,3,4])assert.deepEqual((await call(actor)).queue,[])
 const clientBefore=await call(2)
 await save(1,{action:'reply',reply:'ok',day:yesterday})
 assert.deepEqual((await call(1)).queue,[])
 const clientAfter=await call(2,'state',null,200,{'X-Version':clientBefore.stamp,'X-Tempo-Delta':'1'})
 assert.deepEqual(clientAfter.pastReplies,[{day:yesterday,reply:'ok'}])
 assert.deepEqual(clientAfter.rows,[])
 for(const actor of [1,3,4])assert.deepEqual((await call(actor)).pastReplies,[])
 await save(2,{...photo,note:'Исправлено',day:yesterday})
 const queue=(await call(1)).queue
 assert.equal(queue.length,1)
 assert.equal(queue[0].corrected,true)
 assert.deepEqual((await call(2)).pastReplies,[])
 assert.equal((await call(2,'state?day='+yesterday)).rows[0].history[0].reply,'ok')
 db.prepare('DELETE FROM reply_activity WHERE uid=? AND day=?').run(2,yesterday)
 assert.equal((await call(1)).queue[0].corrected,true)
 db.exec('UPDATE users SET disabled=1 WHERE id=2')
 assert.deepEqual((await call(1)).queue,[])
})

test('An identical answered report preserves the row, reply activity and queue',async t=>{
 const {call,db,store,save}=await fixture(t)
 db.prepare('UPDATE enrolment SET since=? WHERE uid=2').run(yesterday)
 for(const date of [yesterday,day()]){
  const images=[...photo.images,'data:image/jpeg;base64,/9j/0P/Z']
  await save(2,{...photo,day:date,images})
  await save(1,{action:'reply',reply:'Учебный ответ',day:date})
  const before=store.load(2,date)
  const coach=await call(1)
  const activity=db.prepare('SELECT answered FROM reply_activity WHERE uid=2 AND day=?').get(date)
  const retry={...photo,day:date,images:before.images,note:'  Фото  '}
  await save(2,{...retry,rev:before.rev-1},409)
  await save(2,{...retry,images:[before.images[0],before.images[0]]},400)
  assert.deepEqual(await save(2,retry),{rev:before.rev})
  assert.deepEqual(store.load(2,date),before)
  assert.deepEqual(db.prepare('SELECT answered FROM reply_activity WHERE uid=2 AND day=?').get(date),activity)
  assert.deepEqual(await call(1),coach)
  await save(2,{...retry,images:[...before.images].reverse()})
  assert.equal(store.load(2,date).rev,before.rev+1)
  assert.equal(store.load(2,date).reply,'')
  assert.ok((await call(1)).queue.some(row=>row.day===date))
  await save(1,{action:'reply',reply:'Второй ответ',day:date})
 }
})

test('Recent client reports are bounded summaries visible only to their coach',async t=>{
 const {call,db,save}=await fixture(t)
 const dates=Array.from({length:7},(_,i)=>new Date(Date.parse(day())-i*86400000).toISOString().slice(0,10))
 db.prepare('UPDATE enrolment SET since=? WHERE uid=2').run(dates.at(-1))
 for(const date of dates.slice(1))await save(2,{...photo,day:date})
 await save(1,{action:'reply',reply:'Учебный ответ',day:dates[1]})
 await save(1,{action:'plan',title:'Без отчёта',ex:['Жим'],goal:[2000,110,60,220]})
 const path='clients/2/reports'
 assert.deepEqual(await call(1,path),{reports:dates.slice(1,6).map((day,i)=>({day,answered:i===0}))})
 for(const actor of [2,3,4])await call(actor,path,null,403)
 db.exec('UPDATE users SET disabled=1 WHERE id=2')
 await call(1,path,null,403)
})

test('Exercise batches apply final states atomically and reject stale revisions',async t=>{
 const {call,save}=await fixture(t)
 await save(1,{action:'plan',title:'Тренировка',ex:['Жим','Тяга'],goal:[2000,110,60,220]})
 const marks=[{i:0,done:true},{i:1,done:true}]
 await save(2,{action:'ticks',marks:[...marks,{i:2,done:true}]},400)
 assert.deepEqual((await call(2)).rows[0].done,[])
 const {rev,done}=await save(2,{action:'ticks',marks})
 assert.deepEqual(done,[0,1])
 await save(2,{action:'ticks',rev:rev-1,marks:[{i:0,done:false}]},409)
 assert.deepEqual((await call(2)).rows[0].done,[0,1])
 assert.deepEqual((await save(2,{action:'ticks',marks:[{i:0,done:true},{i:1,done:false}]})).done,[0])
})

test('Empty and partial KБЖУ require a photo, missing values remain null',async t=>{
 const {call,save}=await fixture(t)
 await save(2,{...photo,images:[]},400)
 await save(2,{...photo,values:[null,-2,null,null]},400)
 await save(2,photo)
 assert.deepEqual((await call(1)).rows[0].values,photo.values)
 const values=[1800,null,0,null]
 await save(2,{...photo,values})
 assert.deepEqual((await call(1)).rows[0].values,values)
})

test('Rest overrides weekly policy and clearing rest returns to the weekly rule',async t=>{
 const {call,save,db}=await fixture(t)
 const plan={action:'plan',title:'',ex:[],goal:[2000,110,60,220]}
 await save(1,{...plan,mask:128},400)
 await save(1,{...plan,mask:0})
 assert.equal((await call(2)).rows[0].expected,false)
 db.prepare('UPDATE enrolment SET since=? WHERE uid=2').run(yesterday)
 assert.equal((await call(2,'state?day='+yesterday)).rows[0].expected,true)
 const set=async sessions=>call(1,'program/2',{stamp:(await call(1,'program/2')).stamp,sessions})
 for(const required of [true,false,true]){
  await set([{date:day(),rest:true,required,ex:[]}])
  const p=(await call(2)).rows[0]
  assert.equal(p.rest,true)
  assert.equal(p.expected,required)
  assert.equal(p.ex.length,0)
 }
 await set([])
 assert.equal((await call(2)).rows[0].expected,false)
 await save(1,{...plan,mask:127})
 assert.equal((await call(1)).rows[0].expected,true)
})

test('Legacy profile starts with first available day, never a future appointment',t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const init=require('./store.cjs').init
 const store=init(db)
 db.exec("INSERT INTO users(name,coach) VALUES('A',NULL),('B',1),('C',1)")
 const future=new Date(Date.parse(day())+86400000).toISOString().slice(0,10)
 for(const [id,d] of [[2,yesterday],[3,future]])store.save(id,d,{...store.load(id,d),title:'Тренировка',ex:['Жим']})
 init(db)
 const reports=require('./reporting.cjs').reporting(db)
 assert.equal(reports.since(2),yesterday)
 assert.equal(reports.since(3),day())
})
