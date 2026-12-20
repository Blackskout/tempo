const crypto = require('node:crypto')
const express = require('express')
const {rateLimit} = require('express-rate-limit')
const QR = require('qrcode')
const {fail,text,hash,token,transaction} = require('./common.cjs')
const {programWindow,validateSessions} = require('./program.cjs')
const {enrol} = require('./reporting.cjs')
const password = (pw,salt) => new Promise((resolve,reject) =>
  crypto.scrypt(pw,salt,64,(err,v)=>err?reject(err):resolve(v.toString('hex'))))
function accounts(app, {db, store, origin, local, customerURL, cookie, services}) {
  const run = (sql,...args) => db.prepare(sql).run(...args)
  const one = (sql,...args) => db.prepare(sql).get(...args)
  db.exec(`CREATE TABLE IF NOT EXISTS password_resets(
    uid INTEGER PRIMARY KEY REFERENCES users(id),key TEXT UNIQUE NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS draft_scopes(uid INTEGER PRIMARY KEY REFERENCES users(id),scope TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS invite_programs(
      key TEXT PRIMARY KEY REFERENCES invites(key) ON DELETE CASCADE,sessions TEXT NOT NULL)`)
  for (const table of ['password_resets','sessions','invites']) run('DELETE FROM '+table+' WHERE expires<=?',Date.now())
  const limit=rateLimit({windowMs:60000,limit:18,validate:false})
  const small=express.json({limit:'3kb'})
  const yandexOnly=services?.yandexOnly===true
  const session=require('./sessions.cjs').sessions(db,{cookie,origin,yandexOnly})
  function enrollClient(uid,key) {
    enrol(db,uid)
    const program=one('SELECT sessions FROM invite_programs WHERE key=?',key)
    if(program)store.initializeProgram(uid,JSON.parse(program.sessions))
  }
  function rotate(uid,pass) {
      run('UPDATE users SET pass=? WHERE id=? AND disabled=0',pass,uid)
      run('DELETE FROM sessions WHERE uid=?',uid)
      run('DELETE FROM invites WHERE coach=?',uid)
      run('DELETE FROM password_resets WHERE uid=?',uid)
      run('DELETE FROM draft_scopes WHERE uid=?',uid)
      identity.revoke(uid)
  }
  const install=yandexOnly?require('./entry.cjs').entry:require('./identity.cjs').identity
  const identity=install(app,{db,origin,cookie,issueSession:session.issueSession,currentSid:session.currentSid,password,rotate,services,enrollClient})
  if(yandexOnly)app.post(['/auth','/reset'],(req,res)=>res.sendStatus(403))
  app.post('/reset',limit,small,async(req,res)=>{
    const code=hash(text(req.body.code,64)),pw=text(req.body.password,100)
    if(pw.length<10)fail('Пароль от 10 символов')
    const salt=token(),pass=salt+':'+await password(pw,salt)
    transaction(db,()=>{
      const record=one('SELECT uid FROM password_resets JOIN users ON users.id=uid WHERE key=? AND expires>? AND pass IS NOT NULL AND disabled=0',code,Date.now())
      if(!record)fail('Код недействителен или истёк')
      rotate(record.uid,pass)
    })
    res.json({})
  })
  app.post('/auth',limit,small,async(req,res)=>{
   const login=text(req.body.login,40).toLowerCase(),pw=text(req.body.password,100),code=req.body.code
   if(!/^[a-zа-яё0-9._-]{3,40}$/u.test(login)||pw.length<10)fail('Логин от 3 символов без пробелов, пароль от 10')
   let u=one('SELECT * FROM users WHERE login=?',login)
   if(code){
    const name=text(req.body.name,36)
    if(!name)fail('Укажи имя')
    const salt=token(),pass=salt+':'+await password(pw,salt)
    transaction(db,()=>{
    const invite=one('SELECT * FROM invites WHERE key=? AND expires>?',hash(text(code,64)),Date.now())
    if(invite&&invite.coach===null&&origin(req)!==local)fail('Регистрация тренера доступна только на Mac',403)
    if(!invite)fail('Ссылка использована или истекла')
    if(one('SELECT id FROM users WHERE login=?',login))fail('Логин занят')

     const created=run('INSERT INTO users(login,pass,name,coach) VALUES(?,?,?,?)',login,pass,name,invite.coach)
      if(invite.coach)enrollClient(created.lastInsertRowid,invite.key)
     run('DELETE FROM invites WHERE key=?',invite.key)
    })
    u=one('SELECT * FROM users WHERE login=?',login)
   }else{
    const [salt,digest]=(u?.pass||token()+':'+'0'.repeat(128)).split(':')
    if(!crypto.timingSafeEqual(Buffer.from(await password(pw,salt)),Buffer.from(digest))||!u?.pass)fail('Проверь логин и пароль')
   }
   if(!one('SELECT id FROM users WHERE id=? AND pass=? AND disabled=0',u.id,u.pass))fail('Проверь данные для входа')
   session.issueSession(req,res,u.id)
   res.json({})
  })
  app.use((req,res,next)=>{
   req.sid=session.sid(req)
   req.user=session.user(req.sid)
   if(!req.user)return res.sendStatus(401)
   let item=one('SELECT scope FROM draft_scopes WHERE uid=?',req.user.id)
   if(!item){
     run('INSERT OR IGNORE INTO draft_scopes VALUES(?,?)',req.user.id,token())
     item=one('SELECT scope FROM draft_scopes WHERE uid=?',req.user.id)
   }
   req.user.scope=item.scope
   next()
  })
  app.use(express.json({limit:'4mb'}))
  // Auth may have changed during an upload. Recheck after the last byte.
  app.use((req,res,next)=>{
    if(req.method==='POST' && session.user(req.sid)?.id!==req.user.id)return res.sendStatus(401)
    next()
  })
  // Periodic reads and automatic /address refresh must not extend a session.
  app.post(['/activity','/save','/invite','/access','/signout-others'],(req,res,next)=>{
    session.touch(req,res)
    next()
  })
  app.post('/activity',(req,res)=>res.status(204).end())
  app.post('/logout',(req,res)=>{run('DELETE FROM sessions WHERE key=?',req.sid);res.clearCookie(cookie).json({})})
  app.post('/invite',async(req,res)=>{
   if(req.user.coach)fail('Только для тренера',403)
   const window=programWindow()
   const sessions=req.body?.sessions===undefined?null:validateSessions(req.body.sessions,window)
   if(sessions?.size===0)fail('Добавь хотя бы одно занятие')
   const code=token(),key=hash(code)
   const url=customerURL(req)+(yandexOnly&&req.body?.mobile===true?'/join#':'/#')+code
   const qr=await QR.toDataURL(url,{width:280})
   if(session.user(req.sid)?.id!==req.user.id)fail('Войди заново',401)
   // An invitation that includes today's training cannot carry it into the next Moscow day.
   const expiresAt=Math.min(Date.now()+1800000,sessions?.has(window.today)?Date.parse(window.today+'T21:00:00Z'):Infinity)
   if(expiresAt<=Date.now())fail('День изменился. Обнови даты и создай приглашение заново.',409)
   transaction(db,()=>{
     run('INSERT INTO invites VALUES(?,?,?)',key,req.user.id,expiresAt)
     if(sessions)run('INSERT INTO invite_programs VALUES(?,?)',key,JSON.stringify([...sessions]))
   })
   res.json({url,qr,expiresAt})
  })
  app.post('/address',async(req,res)=>{
   if(req.user.coach)fail('Только для тренера',403)
   const url=customerURL(req)
   const code=text(req.body.code||'',64)
   if(code&&!one('SELECT key FROM invites WHERE key=? AND coach=? AND expires>?',hash(code),req.user.id,Date.now()))fail('Приглашение использовано или истекло')
   if(url===req.body.previous)return res.status(204).end()
   const link=url+'/'+(code?'#'+code:'')
   res.json({url:link,qr:await QR.toDataURL(link,{width:280})})
  })
  app.get('/security',(req,res)=>{
    const sessions=session.active(req.sid,req.user.id)
    const blocked=db.prepare('SELECT id,name FROM users WHERE coach=? AND disabled=1').all(req.user.id)
    res.json({sessions,blocked,links:identity.links(req.user.id),backupReady:yandexOnly?identity.backupReady(req.user.id):undefined})
  })
  app.post('/signout-others',(req,res)=>{
    run('DELETE FROM sessions WHERE uid=? AND key<>?',req.user.id,req.sid)
    res.json({})
  })
  app.post('/access',(req,res)=>{
    const {id,disabled}=req.body
    if(req.user.coach || !Number.isSafeInteger(id) || typeof disabled!=='boolean')fail('Нет доступа',403)
    transaction(db,()=>{
      if(!run('UPDATE users SET disabled=? WHERE id=? AND coach=?',Number(disabled),id,req.user.id).changes)
        fail('Нет доступа',403)
      if(disabled){
        identity.revoke(id)
        run('DELETE FROM sessions WHERE uid=?',id)
        run('DELETE FROM password_resets WHERE uid=?',id)
      }
    })
    res.json({})
  })
}
module.exports={accounts}
