'use strict'
const express=require('express')
const {rateLimit}=require('express-rate-limit')
const {hash,token,fail,text,transaction}=require('./common.cjs')

function checkReady(db) {
  const hasLinks=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='identities'").get()
  if(!hasLinks||!db.prepare('SELECT 1 FROM users WHERE coach IS NULL AND disabled=0').get()||
    db.prepare(`SELECT 1 FROM users u WHERE NOT EXISTS
      (SELECT 1 FROM identities i WHERE i.uid=u.id AND i.provider='yandex')`).get())
    throw Error('Сначала привяжите Яндекс ID во всех профилях ТЕМП и проверьте вход в режиме proxy')
}

function entry(app,{db,origin,cookie,issueSession,services,currentSid}) {
  checkReady(db)
  db.exec('CREATE TABLE IF NOT EXISTS coach_backup(uid INTEGER PRIMARY KEY REFERENCES users(id), digest TEXT NOT NULL UNIQUE)')
  const one=(q,...args)=>db.prepare(q).get(...args)
  const run=(q,...args)=>db.prepare(q).run(...args)
  const pending=new Map(), approvals=new Map()
  const redirect=services.base+'/identity/callback/yandex'
  const browserCookie=cookie+'_entry'
  function owner(sid){
    return one(`SELECT u.id,i.subject FROM sessions s JOIN users u ON u.id=s.uid
      JOIN identities i ON i.uid=u.id AND i.provider='yandex'
      WHERE s.key=? AND s.expires>? AND u.disabled=0 AND u.coach IS NULL`,sid,Date.now())
  }
  function invite(key){
    return one(`SELECT u.id,u.name FROM invites v JOIN users u ON u.id=v.coach
      WHERE v.key=? AND v.expires>? AND u.coach IS NULL AND u.disabled=0`,key,Date.now())
  }
  function recovery(digest){
    return one(`SELECT u.id FROM coach_backup b JOIN users u ON u.id=b.uid
      WHERE b.digest=? AND u.coach IS NULL AND u.disabled=0`,digest)
  }
  function available(req,res,next){
    if(origin(req)!==services.base)return res.sendStatus(403)
    for(const map of [pending,approvals])
      for(const [key,value] of map)if(value.expires<=Date.now())map.delete(key)
    next()
  }
  app.get('/identity',available,(req,res)=>res.json({yandexOnly:true,yandex:true,email:false,telegram:false}))
  app.use('/entry',available,rateLimit({windowMs:60000,limit:30,validate:false}),express.json({limit:'3kb'}))
  app.post('/entry/preview',(req,res)=>{
    const coach=invite(hash(text(req.body?.code,64)))
    if(!coach)fail('Приглашение истекло или уже использовано. Попроси новое у тренера.')
    res.json({coach:coach.name})
  })
  app.post('/entry/start',(req,res)=>{
    const {mode,remember}=req.body||{}
    if(!['join','login','recover','backup'].includes(mode))fail('Неизвестный способ входа')
    const sid=currentSid(req)
    const flow={mode,remember:remember===true,verifier:token(),nonce:token(),browser:token(),expires:Date.now()+300000}
    if(mode==='backup'){
      const coach=owner(sid)
      if(!coach)fail('Войди как тренер',403)
      flow.sid=sid
      flow.uid=coach.id
    }else if(sid)fail('Сначала выйди из текущего профиля')
    if(mode==='join'){
      flow.key=hash(text(req.body.code,64))
      flow.name=text(req.body.name,36)
      if(!flow.name)fail('Укажи имя')
      if(!invite(flow.key))fail('Приглашение истекло или уже использовано')
    }
    if(mode==='recover'){
      flow.digest=hash(text(req.body.code,64).toLowerCase())
      if(!recovery(flow.digest))fail('Проверь резервный код')
    }
    if(pending.size>=1000)fail('Повтори через несколько минут',429)
    const state=token()
    const url=new URL(services.yandex.authorize({redirect,state,verifier:flow.verifier,nonce:flow.nonce}))
    if(mode!=='login')url.searchParams.set('force_confirm','yes')
    pending.set(state,flow)
    res.cookie(browserCookie,flow.browser,{httpOnly:true,secure:services.base.startsWith('https:'),sameSite:'lax',maxAge:300000})
    res.json({url:url.href})
  })
  function complete(flow,subject,req,res){
    if(flow.expires<=Date.now())return 'expired'
    const sid=currentSid(req)
    if(flow.mode==='backup'){
      const coach=owner(sid)
      if(sid!==flow.sid||coach?.id!==flow.uid||coach.subject!==subject)return 'failed'
      approvals.set(sid,{uid:coach.id,expires:Date.now()+60000})
      return 'backup'
    }
    if(sid)return 'conflict'
    const linked=one("SELECT uid FROM identities WHERE provider='yandex' AND subject=?",subject)
    let uid
    if(flow.mode==='join'){
      const coach=invite(flow.key)
      if(!coach)return 'expired'
      if(linked)return 'conflict'
      uid=run('INSERT INTO users(name,coach) VALUES(?,?)',flow.name,coach.id).lastInsertRowid
      require('./reporting.cjs').enrol(db,uid)
      run("INSERT INTO identities(uid,provider,subject) VALUES(?,'yandex',?)",uid,subject)
      run('DELETE FROM invites WHERE key=?',flow.key)
    }else if(flow.mode==='recover'){
      const coach=recovery(flow.digest)
      if(!coach)return 'expired'
      uid=coach.id
      if(linked&&linked.uid!==uid)return 'conflict'
      run('DELETE FROM coach_backup WHERE uid=?',uid)
      run('DELETE FROM sessions WHERE uid=?',uid)
      run('DELETE FROM invites WHERE coach=?',uid)
      run('DELETE FROM password_resets WHERE uid=?',uid)
      run('DELETE FROM draft_scopes WHERE uid=?',uid)
      run('UPDATE users SET pass=NULL WHERE id=?',uid)
      run("UPDATE identities SET subject=? WHERE uid=? AND provider='yandex'",subject,uid)
    }else{
      if(!linked||!one('SELECT id FROM users WHERE id=? AND disabled=0',linked.uid))return 'unknown'
      uid=linked.uid
    }
    issueSession(req,res,uid,flow.remember)
    return flow.mode==='recover'?'recovered':'login'
  }
  app.get('/identity/callback/yandex',available,async(req,res)=>{
    const {state,code}=req.query
    const flow=pending.get(state)
    const finish=status=>res.redirect(303,'/?identity='+status)
    if(!flow||!req.headers.cookie?.split(/; */).includes(browserCookie+'='+flow.browser))return finish('failed')
    pending.delete(state)
    res.clearCookie(browserCookie)
    try{
      if(typeof code!=='string'||!code||code.length>4096)return finish('failed')
      const subject=await services.yandex.exchange({redirect,code,verifier:flow.verifier,nonce:flow.nonce})
      if(typeof subject!=='string'||!subject||subject.length>255)return finish('failed')
      return finish(transaction(db,()=>complete(flow,subject,req,res)))
    }catch{return finish('failed')}
  })
  app.post('/entry/backup',(req,res)=>{
    const sid=currentSid(req),approval=approvals.get(sid)
    approvals.delete(sid)
    if(!approval||owner(sid)?.id!==approval.uid)fail('Подтверди вход через Яндекс заново',403)
    const code=token().slice(0,32)
    run('INSERT INTO coach_backup(uid,digest) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET digest=excluded.digest',approval.uid,hash(code))
    res.json({code})
  })
  return {
    links:()=>({yandex:true,email:null,telegram:false}),
    backupReady:uid=>!!one('SELECT 1 FROM coach_backup WHERE uid=?',uid),
    revoke(uid){
      for(const map of [pending,approvals])for(const [k,v] of map)if(v.uid===uid)map.delete(k)
    }
  }
}
module.exports={entry,checkReady}
