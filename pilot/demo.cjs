'use strict'
const express=require('express')
const QR=require('qrcode')
const {rateLimit}=require('express-rate-limit')
const {hash,token,fail,day,transaction}=require('./common.cjs')

// Only used by the standalone demo process. No lookup by login or supplied user id.
function prepare(db){
  if(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table'").get() &&
     !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='demo_roles' AND type='table'").get())
    throw Error('Для демо нужна отдельная пустая база')
  db.exec('CREATE TABLE IF NOT EXISTS demo_roles(role TEXT PRIMARY KEY, uid INTEGER UNIQUE, scope TEXT NOT NULL)')
}
function demo(app,{db,store,customerURL}){
  if(!db.prepare('SELECT 1 FROM demo_roles').get()){
    transaction(db,()=>{
      const add=db.prepare('INSERT INTO users(name,coach) VALUES(?,?)')
      const role=db.prepare('INSERT INTO demo_roles VALUES(?,?,?)')
      const coach=add.run('Костя',null).lastInsertRowid
      const client=add.run('Саша',coach).lastInsertRowid
      require('./reporting.cjs').enrol(db,client)
      role.run('coach',coach,token())
      role.run('client',client,token())
    })
  }
  const user=db.prepare('SELECT u.id,u.name,u.coach,u.tol,d.scope FROM demo_roles d JOIN users u ON u.id=d.uid WHERE d.role=?')
  const sid=req=>hash(req.headers.cookie?.split(/; */).find(c=>c.startsWith('tempo_roles='))?.slice(12)||'')
  const sessions=new Map()
  let seededDay
  app.get('/identity',(req,res)=>res.json({demo:true}))
  app.post('/demo/login',rateLimit({windowMs:60000,limit:60,validate:false}),express.json({limit:'1kb'}),(req,res)=>{
    const role=req.body?.role
    if(!['coach','client'].includes(role))fail('Выбери роль')
    const value=token(),maxAge=86400000
    for(const [key,item] of sessions)if(item.expires<=Date.now())sessions.delete(key)
    sessions.delete(sid(req))
    sessions.set(hash(value),{role,expires:Date.now()+maxAge})
    res.cookie('tempo_roles',value,{sameSite:'strict',httpOnly:true,maxAge})
    res.json({})
  })
  app.use(express.json({limit:'4mb'}))
  app.use((req,res,next)=>{
    const session=sessions.get(sid(req))
    if(!session||session.expires<=Date.now())return res.sendStatus(401)
    const u=user.get(session.role)
    req.user={...u,demo:true}
    const client=user.get('client'),today=day()
    if(seededDay!==today){
      const row=store.load(client.id,today)
      if(!row.rev&&!db.prepare('SELECT 1 FROM workouts WHERE uid=? LIMIT 1').get(client.id))store.save(client.id,today,{...row,title:'Тренировка в зале',ex:['Жим гантелей · 3 × 10','Тяга верхнего блока · 3 × 12','Жим ногами · 3 × 10']})
      seededDay=today
    }
    next()
  })
  app.post('/activity',(req,res)=>res.sendStatus(204))
  app.post('/logout',(req,res)=>{
    sessions.delete(sid(req))
    res.clearCookie('tempo_roles').json({})
  })
  app.post('/address',async(req,res)=>{
    if(req.user.coach)fail('Только для тренера',403)
    const url=customerURL(req)
    if(req.body.previous===url)return res.status(204).end()
    res.json({url,qr:await QR.toDataURL(url,{width:280})})
  })
}
module.exports={prepare,demo}
