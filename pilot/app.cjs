const express=require('express'),crypto=require('node:crypto'),fs=require('fs'),path=require('path')
const {DatabaseSync}=require('node:sqlite'),helmet=require('helmet'),{rateLimit}=require('express-rate-limit'),QR=require('qrcode')
process.umask(0o077)
const expiresAt=Number(process.argv[4]||0)
if(expiresAt){
 const left=expiresAt-Date.now()
 if(!(left>0&&left<=7200000))throw Error('Invalid deadline')
 setTimeout(()=>process.exit(0),left).unref()
}
const root=process.argv[2]||path.resolve(__dirname,'../.pilot-private')
fs.mkdirSync(root,{recursive:true})
const db=new DatabaseSync(path.join(root,'pilot.db')),app=express()
const token=()=>crypto.randomBytes(32).toString('hex'),hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const run=(q,...v)=>db.prepare(q).run(...v),one=(q,...v)=>db.prepare(q).get(...v)
const day=()=>new Date(Date.now()+10800000).toISOString().slice(0,10)
db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, login TEXT UNIQUE, pass TEXT, name TEXT, coach INTEGER, tol INTEGER DEFAULT 10);
CREATE TABLE IF NOT EXISTS invites(key TEXT PRIMARY KEY,coach INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,uid INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS daily(uid INTEGER,day TEXT,data TEXT,rev INTEGER,PRIMARY KEY(uid,day));`)
if(!one('SELECT id FROM users WHERE coach IS NULL')){
 const key=token()
 run('DELETE FROM invites WHERE coach IS NULL')
 run('INSERT INTO invites VALUES(?,NULL,?)',hash(key),Date.now()+7200000)
 fs.writeFileSync(path.join(root,'owner'),key)
}
const port=Number(process.argv[3]||18431),local='http://127.0.0.1:'+port
const lan=process.argv[5]||''
if(lan && (process.argv[4]!=='0'|| !lan.startsWith('192.168.0.') ||
 !(require('node:os').networkInterfaces().en0||[]).some(i=>i.address===lan&&i.netmask==='255.255.255.0')))
 throw new Error('Для домашнего режима нужна домашняя сеть 192.168.0.x на en0')
const homeURL='http://'+lan+':'+port
function customerURL(req){
 if(lan)return homeURL
 if(expiresAt&&origin(req)===local){
  const u=fs.readFileSync(path.join(root,'origin'),'utf8').trim()
  if(!/^https:\/\/[a-z0-9-]+\.(?:(?:app\.)?lhr\.life|trycloudflare\.com)$/.test(u))fail('Ожидаем адрес')
  return u
 }
 return origin(req)
}
function origin(req){
 const h=req.headers.host
 if(lan&&req.socket.localAddress===lan)
  return h===homeURL.slice(7)&&req.socket.remoteAddress.startsWith('192.168.0.')?homeURL:''
 if(h===local.slice(7))return local
 const file=path.join(root,'origin')
 if(fs.existsSync(file)){
  const url=fs.readFileSync(file,'utf8').trim()
  if(expiresAt>Date.now()&&url==='https://'+h&&/^https:\/\/[a-z0-9-]+\.(?:trycloudflare\.com|(?:app\.)?lhr\.life)$/.test(url))return url
 }
 return ''
}
app.disable('x-powered-by')
app.use(helmet({strictTransportSecurity:false,contentSecurityPolicy:{directives:{'upgrade-insecure-requests':null,'script-src':["'self'","'wasm-unsafe-eval'"],'worker-src':["'self'",'blob:'],'frame-ancestors':["'none'"]}}}))
app.use((req,res,next)=>{
 if(expiresAt&&Date.now()>=expiresAt)return res.sendStatus(410)
 const o=origin(req)
 if(!o||req.method==='POST'&&(req.headers.origin!==o||!req.is('application/json')))return res.sendStatus(403)
 res.set('Cache-Control','no-store')
 next()
})
app.get('/favicon.ico',(req,res)=>res.status(204).end())
app.use(express.static(path.join(__dirname,'public')))
app.use('/ocr',express.static(path.join(__dirname,'node_modules/tesseract.js/dist')))
app.use('/core',express.static(path.join(__dirname,'node_modules/tesseract.js-core')))
app.use('/lang',express.static(path.join(__dirname,'node_modules/@tesseract.js-data/rus/4.0.0_best_int')))
function fail(message,status=400){throw Object.assign(Error(message),{codeStatus:status})}
const text=(x,max)=>{if(typeof x!=='string'||x.length>max)fail('Проверь длину поля');return x.trim()}
const password=(pw,salt)=>new Promise((resolve,reject)=>crypto.scrypt(pw,salt,64,(err,v)=>err?reject(err):resolve(v.toString('hex'))))
app.post('/auth',rateLimit({windowMs:60000,limit:18,validate:false}),express.json({limit:'3kb'}),async(req,res)=>{
 const login=text(req.body.login,40).toLowerCase(),pw=text(req.body.password,100),code=req.body.code
 if(!/^[a-zа-яё0-9._-]{3,40}$/u.test(login)||pw.length<10)fail('Логин от 3 символов без пробелов, пароль от 10')
 let u=one('SELECT * FROM users WHERE login=?',login)
 if(code){
  const name=text(req.body.name,36)
  if(!name)fail('Укажи имя')
  const salt=token(),pass=salt+':'+await password(pw,salt)
  const invite=one('SELECT * FROM invites WHERE key=? AND expires>?',hash(text(code,64)),Date.now())
  if(invite&&invite.coach===null&&(expiresAt||lan)&&origin(req)!==local)fail('Регистрация тренера доступна только на Mac',403)
  if(!invite)fail('Ссылка использована или истекла')
  if(one('SELECT id FROM users WHERE login=?',login))fail('Логин занят')
  db.exec('BEGIN IMMEDIATE')
  try{
   run('INSERT INTO users(login,pass,name,coach) VALUES(?,?,?,?)',login,pass,name,invite.coach)
   run('DELETE FROM invites WHERE key=?',invite.key)
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
  u=one('SELECT * FROM users WHERE login=?',login)
 }else{
  const [salt,digest]=(u?.pass||token()+':'+'0'.repeat(128)).split(':')
  if(!crypto.timingSafeEqual(Buffer.from(await password(pw,salt)),Buffer.from(digest))||!u)fail('Проверь логин и пароль')
 }
 const sid=token()
 run('INSERT INTO sessions VALUES(?,?,?)',hash(sid),u.id,Date.now()+86400000)
 res.cookie('tempo',sid,{sameSite:'lax',httpOnly:true,secure:origin(req).startsWith('https://'),maxAge:86400000}).json({})
})
app.use((req,res,next)=>{
 req.sid=hash(req.headers.cookie?.match(/(?:^|; *)tempo=([a-f0-9]{64})/)?.[1]||'')
 req.user=one('SELECT u.id,name,coach,tol FROM users u JOIN sessions s ON s.uid=u.id WHERE s.key=? AND s.expires>?',req.sid,Date.now())
 if(!req.user)return res.sendStatus(401)
 next()
})
app.use(express.json({limit:'4mb'}))
app.post('/logout',(req,res)=>{run('DELETE FROM sessions WHERE key=?',req.sid);res.clearCookie('tempo').json({})})
app.post('/invite',async(req,res)=>{
 if(req.user.coach)fail('Только для тренера',403)
 const code=token()
 run('INSERT INTO invites VALUES(?,?,?)',hash(code),req.user.id,Date.now()+1800000)
 const url=customerURL(req)+'/#'+code
 res.json({url,qr:await QR.toDataURL(url,{width:280})})
})
app.post('/address',async(req,res)=>{
 if(req.user.coach)fail('Только для тренера',403)
 const url=customerURL(req)
 if(url===req.body.previous)return res.status(204).end()
 const code=text(req.body.code||'',64)
 if(code&&!one('SELECT key FROM invites WHERE key=? AND coach=? AND expires>?',hash(code),req.user.id,Date.now()))fail('Приглашение использовано или истекло')
 const link=url+'/'+(code?'#'+code:'')
 res.json({url:link,qr:await QR.toDataURL(link,{width:280})})
})
const load=(id,d)=>{
 const row=one('SELECT data,rev FROM daily WHERE uid=? AND day=?',id,d)
 return row?{...JSON.parse(row.data),rev:row.rev}:{goal:[2400,160,80,260],title:'',ex:[],done:[],values:null,images:[],reply:'',note:'',sent:0,rev:0}
}
app.get('/state',(req,res)=>{
 const u=req.user,d=day()
 const people=db.prepare('SELECT id,name FROM users WHERE '+(u.coach?'id':'coach')+'=? ORDER BY id').all(u.id)
 const rows=people.map(p=>({...p,...load(p.id,d)}))
 const stamp=[d,u.id,u.tol,...rows.map(p=>p.id+'-'+p.rev)].join('.')
 if(req.headers['x-version']===stamp)return res.status(204).end()
 res.json({u,rows,d,stamp})
})
function nums(x,min){
 if(!Array.isArray(x)||x.length!==4||x.some(n=>!Number.isFinite(n)||n<min||n>99999))fail('Проверь КБЖУ')
 return x
}
app.post('/save',(req,res)=>{
 const u=req.user,b=req.body,d=day()
 if(b.day!==d)fail('Начался новый день. Обнови страницу.',409)
 if(!u.coach&&b.action==='tol'&&Number.isInteger(b.tol)&&b.tol>=0&&b.tol<=50){
  run('UPDATE users SET tol=? WHERE id=?',b.tol,u.id);return res.json({})
 }
 if(u.coach?b.id!==u.id:!one('SELECT id FROM users WHERE id=? AND coach=?',b.id,u.id))fail('Нет доступа',403)
 const row=load(b.id,d)
 if(row.rev!==b.rev)fail('Данные изменились. Проверь обновления перед повтором.',409)
 if(!u.coach&&b.action==='plan'){
  if(!Array.isArray(b.ex)||b.ex.length>40)fail('До 40 упражнений')
  const ex=b.ex.map(x=>text(x,160)).filter(Boolean)
  const change=JSON.stringify(ex)!==JSON.stringify(row.ex)||row.title!==b.title
  if(change&&row.done.length&&!b.confirm)fail('Клиент уже начал тренировку')
  if(change&&row.sent)fail('Сегодняшняя тренировка уже в отчёте')
  row.title=text(b.title,100)
  if(change)row.done=[]
  row.ex=ex;row.goal=nums(b.goal,1)
 }else if(!u.coach&&b.action==='reply'&&row.sent){
  row.reply=text(b.reply,800)
  if(!row.reply)fail('Добавь ответ')
 }else if(u.coach&&b.action==='tick'){
  if(!Number.isInteger(b.i)||!row.ex[b.i]||row.sent)fail('Отметка недоступна')
  row.done=row.done.includes(b.i)?row.done.filter(i=>i!==b.i):[...row.done,b.i]
 }else if(u.coach&&b.action==='report'){
  if(!Array.isArray(b.images)||b.images.length>4||b.images.some(x=>typeof x!=='string'||x.length>920000||!/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(x)))fail('Проверь снимки')
  Object.assign(row,{images:b.images,values:nums(b.values,0),note:text(b.note,800),sent:Date.now(),reply:''})
 }else fail('Действие недоступно',403)
 const rev=row.rev+1;delete row.rev
 run('INSERT OR REPLACE INTO daily VALUES(?,?,?,?)',b.id,d,JSON.stringify(row),rev)
 res.json({rev})
})
app.use((err,req,res,next)=>res.status(err.codeStatus||err.status||500).json({error:err.codeStatus?err.message:'Не удалось выполнить запрос'}))
app.listen(port,'127.0.0.1')
if(lan)app.listen(port,lan)
