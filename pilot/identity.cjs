'use strict'
const crypto = require('node:crypto')
const express = require('express')
const {rateLimit} = require('express-rate-limit')
const {fail,text,hash,token,transaction} = require('./common.cjs')
const {normalizeEmail} = require('./mail.cjs')

const social = ['telegram','yandex']
const minute = 60000
const invalid = () => fail('Код неверный или устарел. Проверь письмо или запроси новый код.')
const cookieValue = (req,name) => req.headers.cookie?.split(/; */)
  .find(item=>item.startsWith(name+'='))?.slice(name.length+1) || ''

// Challenges belong only to this server process. A restart or restore invalidates them.
function identity(app,{db,origin,cookie,issueSession,currentSid,password,rotate,services={}}) {
  db.exec(`CREATE TABLE IF NOT EXISTS identities(
    uid INTEGER NOT NULL REFERENCES users(id),
    provider TEXT NOT NULL CHECK(provider IN ('email','telegram','yandex')),
    subject TEXT NOT NULL, PRIMARY KEY(uid,provider), UNIQUE(provider,subject)
  )`)
  const one=(q,...args)=>db.prepare(q).get(...args)
  const run=(q,...args)=>db.prepare(q).run(...args)
  const pending=new Map(), cooldown=new Map(), flows=new Map()
  const lookup=(provider,subject)=>one(
    'SELECT u.id,u.pass FROM users u JOIN identities i ON i.uid=u.id WHERE i.provider=? AND i.subject=? AND u.disabled=0 AND u.pass IS NOT NULL',
    provider,subject)
  const sid=req=>hash(cookieValue(req,cookie))
  const current=req=>one(`SELECT u.id,u.pass FROM users u JOIN sessions s ON u.id=s.uid
     WHERE s.key=? AND s.expires>? AND u.disabled=0 AND u.pass IS NOT NULL`,currentSid(req),Date.now())
  async function confirmPassword(req) {
    const user=current(req)
    if(!user)fail('Войди заново',401)
    const [salt,digest]=user.pass.split(':')
    const value=await password(text(req.body.password,100),salt)
    if(!crypto.timingSafeEqual(Buffer.from(value),Buffer.from(digest))||current(req)?.pass!==user.pass)
      fail('Проверь текущий пароль')
    return user
  }
  function bind(uid,provider,subject){
    if(one('SELECT 1 FROM identities WHERE provider=? AND (uid=? OR subject=?)',provider,uid,subject))
      fail('Этот способ входа уже используется')
    run('INSERT INTO identities(uid,provider,subject) VALUES (?,?,?)',uid,provider,subject)
  }
  const enabled=(req,name)=>name==='email'?!!services.email:
    social.includes(name)&&!!services[name]&&origin(req)===services.base
  const limit=rateLimit({windowMs:minute,limit:20,validate:false})
  const small=express.json({limit:'3kb'})
  app.post(/^\/identity\//,limit)
  app.use('/identity',small,(req,res,next)=>{
    const now=Date.now()
    for(const map of [pending,cooldown,flows]){
      for(const [key,item] of map)if(item.expires<=now)map.delete(key)
    }
    if(req.method==='POST'&&!req.body)fail('Заполни форму')
    next()
  })
  app.get('/identity',(req,res)=>res.json(Object.fromEntries(
    ['email',...social].map(name=>[name,enabled(req,name)]))))
  const requireMail=(req,res,next)=>{
    if(!enabled(req,'email'))fail('Почта пока не подключена',503)
    next()
  }
  function challenge(key,email,purpose,user,session) {
    const address=hash(purpose+':'+email)
    if(cooldown.has(address)||pending.size>=500)return null
    cooldown.set(address,{expires:Date.now()+minute})
    const code=String(crypto.randomInt(100000000)).padStart(8,'0')
    const item={email,uid:user.id,session,pass:user.pass,digest:hash(code),tries:5,expires:Date.now()+15*minute}
    pending.set(key,item)
    return Promise.resolve().then(()=>services.email({email,purpose,code})).catch(()=>{
      if(pending.get(key)===item)pending.delete(key)
      throw Error('Ошибка доставки')
    })
  }
  function consume(key,code){
    const item=pending.get(key)
    if(!item||item.expires<=Date.now())invalid()
    if(--item.tries===0)pending.delete(key)
    if(typeof code!=='string'||!/^\d{8}$/.test(code)||
       !crypto.timingSafeEqual(Buffer.from(hash(code)),Buffer.from(item.digest)))invalid()
    pending.delete(key)
    return item
  }
  app.post('/identity/email',requireMail,async(req,res)=>{
    const user=await confirmPassword(req)
    const email=normalizeEmail(req.body.email)
    if(one("SELECT 1 FROM identities WHERE provider='email' AND uid=?",user.id))
      fail('Сначала отвяжи предыдущую почту')
    const delivery=challenge('verify:'+user.id,email,'verify',user,sid(req))
    if(!delivery)fail('Подожди минуту перед повторной отправкой',429)
    try{await delivery}catch{fail('Не удалось отправить письмо. Повтори попытку позже.',503)}
    res.json({})
  })
  app.post('/identity/confirm',requireMail,(req,res)=>{
    const user=current(req)
    if(!user)fail('Войди заново',401)
    const item=consume('verify:'+user.id,req.body.code)
    if(item.session!==sid(req)||item.pass!==user.pass)invalid()
    bind(user.id,'email',item.email)
    res.json({})
  })
  app.post('/identity/forgot',requireMail,(req,res)=>{
    const email=normalizeEmail(req.body.email)
    const user=lookup('email',email)
    res.json({})
    if(user)challenge('reset:'+email,email,'reset',user)?.catch(()=>console.warn('ТЕМП: сбой отправки кода восстановления'))
  })
  app.post('/identity/reset',requireMail,async(req,res)=>{
    const email=normalizeEmail(req.body.email),pw=text(req.body.password,100)
    if(pw.length<10)fail('Пароль от 10 символов')
    const item=consume('reset:'+email,req.body.code)
    const salt=token(),pass=salt+':'+await password(pw,salt)
    transaction(db,()=>{
      const user=lookup('email',email)
      if(!user||user.id!==item.uid||user.pass!==item.pass||item.expires<=Date.now())invalid()
      rotate(user.id,pass)
    })
    res.json({})
  })
  app.post('/identity/remove',async(req,res)=>{
    const user=await confirmPassword(req)
    const provider=text(req.body.provider,16)
    if(!['email',...social].includes(provider))fail('Неизвестный способ входа')
    const link=one('SELECT subject FROM identities WHERE uid=? AND provider=?',user.id,provider)
    if(provider==='email'&&link)pending.delete('reset:'+link.subject)
    run('DELETE FROM identities WHERE uid=? AND provider=?',user.id,provider)
    run('DELETE FROM sessions WHERE uid=? AND key<>?',user.id,sid(req))
    res.json({})
  })

  const browserCookie=cookie+'_oauth'
  app.post('/identity/start',async(req,res)=>{
    const {provider,mode}=req.body
    if(!social.includes(provider)||!enabled(req,provider)||!['link','login'].includes(mode))
      fail('Способ входа недоступен')
    const user=mode==='link'?await confirmPassword(req):null
    if(!user&&current(req))fail('Сначала выйди из аккаунта')
    const browser=token(),state=token(),nonce=token(),verifier=token()
    const redirect=services.base+'/identity/callback/'+provider
    const url=services[provider].authorize({redirect,state,nonce,verifier})
    flows.set(state,{browser,nonce,verifier,redirect,provider,uid:user?.id,session:sid(req),expires:Date.now()+5*minute})
    res.cookie(browserCookie,browser,{httpOnly:true,sameSite:'lax',secure:services.base.startsWith('https:'),maxAge:5*minute})
    res.json({url})
  })
  app.get('/identity/callback/:provider',async(req,res)=>{
    const provider=req.params.provider,{state,code}=req.query
    const flow=flows.get(state)
    const finish=status=>res.redirect(303,'/?identity='+status)
    if(!flow||provider!==flow.provider||!enabled(req,provider)||flow.browser!==cookieValue(req,browserCookie))
      return finish('failed')
    flows.delete(state)
    res.clearCookie(browserCookie)
    try{
      if(!code||typeof code!=='string'||code.length>4096)return finish('failed')
      const {redirect,verifier,nonce}=flow
      const subject=await services[provider].exchange({redirect,verifier,nonce,code})
      if(!subject||typeof subject!=='string'||subject.length>512||flow.expires<=Date.now())return finish('failed')
      if(flow.uid){
        if(current(req)?.id!==flow.uid||sid(req)!==flow.session)return finish('failed')
        bind(flow.uid,provider,subject)
        return finish('linked')
      }
      if(current(req))return finish('failed')
      const user=lookup(provider,subject)
      if(!user)return finish('unknown')
      issueSession(req,res,user.id)
      return finish('login')
    }catch{return finish('failed')}
  })
  return {
    links(uid){
      const result={email:null,telegram:false,yandex:false}
      for(const row of db.prepare('SELECT provider,subject FROM identities WHERE uid=?').all(uid))
        result[row.provider]=row.provider==='email'?row.subject:true
      return result
    },
    revoke(uid){
      for(const [key,item] of pending)if(item.uid===uid)pending.delete(key)
      for(const [key,item] of flows)if(item.uid===uid)flows.delete(key)
    }
  }
}
module.exports={identity}
