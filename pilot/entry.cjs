'use strict'
const express=require('express')
const path=require('node:path')
const {rateLimit}=require('express-rate-limit')
const {hash,token,fail,text,transaction}=require('./common.cjs')
const unavailableInvite='Приглашение истекло или уже использовано. Попроси новое у тренера.'
const inviteUnavailableCode='invite_unavailable'

function checkReady(db) {
  const hasLinks=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='identities'").get()
  if(!hasLinks||!db.prepare('SELECT 1 FROM users WHERE coach IS NULL AND disabled=0').get()||
    db.prepare(`SELECT 1 FROM users u WHERE NOT EXISTS
      (SELECT 1 FROM identities i WHERE i.uid=u.id AND i.provider='yandex')`).get())
    throw Error('Сначала привяжите Яндекс ID во всех профилях ТЕМП и проверьте вход в режиме proxy')
}

function entry(app,{db,origin,cookie,issueSession,services,currentSid,enrollClient}) {
  checkReady(db)
  db.exec('CREATE TABLE IF NOT EXISTS coach_backup(uid INTEGER PRIMARY KEY REFERENCES users(id), digest TEXT NOT NULL UNIQUE)')
  const one=(q,...args)=>db.prepare(q).get(...args)
  const run=(q,...args)=>db.prepare(q).run(...args)
  const pending=new Map(), approvals=new Map(), mobile=new Map(), launches=new Map()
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
    for(const map of [pending,approvals,mobile,launches])
      for(const [key,value] of map)if(value.expires<=Date.now())map.delete(key)
    next()
  }
  app.get('/identity',available,(req,res)=>res.json({yandexOnly:true,mobile:true,yandex:true,email:false,telegram:false}))
  app.get('/join',available,(req,res)=>res.sendFile(path.join(__dirname,'public','mobile-join.html')))
  app.use('/entry',available,rateLimit({windowMs:60000,limit:30,validate:false}),express.json({limit:'3kb'}))
  app.post('/entry/preview',(req,res)=>{
    const coach=invite(hash(text(req.body?.code,64)))
    if(!coach)fail(unavailableInvite,400,inviteUnavailableCode)
    res.json({coach:coach.name})
  })
  function prepare(req,modes){
    const {mode,remember}=req.body||{}
    if(!modes.includes(mode))fail('Неизвестный способ входа')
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
      if(!invite(flow.key))fail(unavailableInvite,400,inviteUnavailableCode)
    }
    if(mode==='recover'){
      flow.digest=hash(text(req.body.code,64).toLowerCase())
      if(!recovery(flow.digest))fail('Проверь резервный код')
    }
    return flow
  }
  function authorize(flow,res){
    if(pending.size>=1000)fail('Повтори через несколько минут',429)
    const state=token()
    const url=new URL(services.yandex.authorize({redirect,state,verifier:flow.verifier,nonce:flow.nonce}))
    if(flow.mode!=='login')url.searchParams.set('force_confirm','yes')
    pending.set(state,flow)
    res.cookie(browserCookie,flow.browser,{httpOnly:true,secure:services.base.startsWith('https:'),sameSite:'lax',maxAge:300000})
    return url.href
  }
  app.post('/entry/start',(req,res)=>{
    const flow=prepare(req,['join','login','recover','backup'])
    res.json({url:authorize(flow,res)})
  })
  app.post('/entry/mobile/start',(req,res)=>{
    const flow=prepare(req,['join','login'])
    if(mobile.size>=1000)fail('Повтори через несколько минут',429)
    const key=token(), launch=token()
    flow.mobile=true
    mobile.set(hash(key),flow)
    launches.set(hash(launch),flow)
    res.json({key,url:services.base+'/entry/mobile/open/'+launch})
  })
  app.get('/entry/mobile/open/:launch',(req,res)=>{
    const key=hash(req.params.launch), flow=launches.get(key)
    if(!flow)return res.status(410).send('Эта ссылка истекла. Начни вход заново в приложении ТЕМП.')
    const url=authorize(flow,res)
    launches.delete(key)
    res.set('Referrer-Policy','no-referrer').redirect(303,url)
  })
  app.get('/entry/mobile/return',(req,res)=>{
    res.sendFile(path.join(__dirname,'public','mobile-return.html'))
  })
  app.post('/entry/mobile/claim',(req,res)=>{
    if(currentSid(req))fail('Сначала выйди из текущего профиля')
    const key=hash(text(req.body?.key,64)),flow=mobile.get(key)
    if(!flow)fail('Попытка входа истекла. Начни заново.',410)
    if(!flow.finished)return res.status(202).json({})
    if(!flow.subject){
      mobile.delete(key)
      fail('Вход через Яндекс отменён или не завершён. Попробуй ещё раз.',409)
    }
    const {status,uid}=transaction(db,()=>{
      const result=complete(flow,flow.subject,null)
      if(result.uid)issueSession(req,res,result.uid,flow.remember)
      return result
    })
    mobile.delete(key)
    if(uid)return res.json({})
    if(status==='expired'&&flow.mode==='join')fail(unavailableInvite,409,inviteUnavailableCode)
    const message={
      expired:unavailableInvite,
      unknown:'Этот Яндекс ID ещё не подключён к ТЕМПу. Войди с другим аккаунтом или открой приглашение.',
      conflict:'Этот Яндекс ID уже связан с профилем ТЕМП. Войди в него отдельно.',
    }[status]||'Вход не завершён. Начни заново.'
    fail(message,409)
  })
  function complete(flow,subject,sid){
    if(flow.expires<=Date.now())return {status:'expired'}
    if(flow.mode==='backup'){
      const coach=owner(sid)
      if(sid!==flow.sid||coach?.id!==flow.uid||coach.subject!==subject)return {status:'failed'}
      approvals.set(sid,{uid:coach.id,expires:Date.now()+60000})
      return {status:'backup'}
    }
    if(sid)return {status:'conflict'}
    const linked=one("SELECT uid FROM identities WHERE provider='yandex' AND subject=?",subject)
    let uid
    if(flow.mode==='join'){
      const coach=invite(flow.key)
      if(!coach)return {status:'expired'}
      if(linked)return {status:'conflict'}
      uid=run('INSERT INTO users(name,coach) VALUES(?,?)',flow.name,coach.id).lastInsertRowid
      enrollClient(uid,flow.key)
      run("INSERT INTO identities(uid,provider,subject) VALUES(?,'yandex',?)",uid,subject)
      run('DELETE FROM invites WHERE key=?',flow.key)
    }else if(flow.mode==='recover'){
      const coach=recovery(flow.digest)
      if(!coach)return {status:'expired'}
      uid=coach.id
      if(linked&&linked.uid!==uid)return {status:'conflict'}
      run('DELETE FROM coach_backup WHERE uid=?',uid)
      run('DELETE FROM sessions WHERE uid=?',uid)
      run('DELETE FROM invites WHERE coach=?',uid)
      run('DELETE FROM password_resets WHERE uid=?',uid)
      run('DELETE FROM draft_scopes WHERE uid=?',uid)
      run('UPDATE users SET pass=NULL WHERE id=?',uid)
      run("UPDATE identities SET subject=? WHERE uid=? AND provider='yandex'",subject,uid)
    }else{
      if(!linked||!one('SELECT id FROM users WHERE id=? AND disabled=0',linked.uid))return {status:'unknown'}
      uid=linked.uid
    }
    return {uid,status:flow.mode==='recover'?'recovered':'login'}
  }
  app.get('/identity/callback/yandex',available,async(req,res)=>{
    const {state,code}=req.query
    const flow=pending.get(state)
    if(!flow||!req.headers.cookie?.split(/; */).includes(browserCookie+'='+flow.browser))
      return res.redirect(303,'/?identity=failed')
    const finish=status=>res.redirect(303,flow.mobile?'/entry/mobile/return':'/?identity='+status)
    pending.delete(state)
    res.clearCookie(browserCookie,{httpOnly:true,secure:services.base.startsWith('https:'),sameSite:'lax'})
    try{
      if(typeof code!=='string'||!code||code.length>4096)return finish('failed')
      const subject=await services.yandex.exchange({redirect,code,verifier:flow.verifier,nonce:flow.nonce})
      if(typeof subject!=='string'||!subject||subject.length>255)return finish('failed')
      if(flow.mobile){
        flow.subject=subject
        return finish()
      }
      const {status}=transaction(db,()=>{
        const result=complete(flow,subject,currentSid(req))
        if(result.uid)issueSession(req,res,result.uid,flow.remember)
        return result
      })
      return finish(status)
    }catch{return finish('failed')}
    finally{flow.finished=true}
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
