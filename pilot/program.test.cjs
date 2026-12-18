const express=require('express'),{once}=require('events'),{DatabaseSync}=require('node:sqlite')
const {routes}=require('./routes.cjs'),{day}=require('./common.cjs')
const assert=require('node:assert/strict')
require('node:test')('workout changes and report revisions',async t=>{
const db=new DatabaseSync(':memory:'),store=require('./store.cjs').init(db),app=express()
db.exec("INSERT INTO users(name,coach) VALUES('Coach',NULL),('Client',1)")
app.use(express.json(),(req,res,next)=>{req.user={...db.prepare('SELECT * FROM users WHERE id=?').get(+req.headers.actor),scope:req.headers.actor};next()})
routes(app,{db,store})
app.use((e,q,r,n)=>r.status(e.codeStatus||500).json({error:e.message}))
const s=app.listen(0,'127.0.0.1')
t.after(()=>{s.close();db.close()})
await once(s,'listening')
const call=async(actor,path,body)=>{
const r=await fetch('http://127.0.0.1:'+s.address().port+'/'+path,{headers:{actor,'Content-Type':'application/json'},method:body?'POST':'GET',body:body&&JSON.stringify(body)})
return [r.status,await r.json()]}
const d=day(),tom=new Date(Date.parse(d)+86400000).toISOString().slice(0,10)
const save=async (actor,action,props={})=>call(actor,'save',{action,day:d,id:2,rev:store.load(2,d).rev,...props})
const plan={title:'A',ex:['A','B'],goal:[2000,110,60,220]}

async function ok(...args){
 const [status,data]=await save(...args)
 assert.equal(status,200,JSON.stringify(data))
}
const row=()=>store.load(2,d)
await ok(1,'plan',{...plan,ex:['A','B','A']})
await ok(2,'tick',{i:0})
await ok(2,'tick',{i:2})
await ok(1,'plan',{...plan,title:'New',ex:['C','A','A'],confirm:true})
assert.deepEqual(row().done,[1,2])
await ok(1,'plan',{...plan,confirm:true})
assert.deepEqual(row().done,[0])
assert.deepEqual(row().history[0].removed,['A'])
const report={values:plan.goal,images:[],note:'test'}
await ok(2,'report',report)
await ok(1,'reply',{reply:'OK'})
await ok(2,'report',{...report,note:'fix'})
assert.equal(row().reply,'')
assert.equal(row().history[0].reply,'OK')
assert.equal(row().history[0].note,'test')
await ok(1,'reply',{reply:'New'})
assert.equal(row().history.length,2)
assert.equal(row().reply,'New')
})
