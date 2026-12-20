const express=require('express'),fs=require('node:fs'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite'),helmet=require('helmet')
const {hash,token,fail}=require('./common.cjs')
process.umask(0o077)
const expiresAt=Number(process.argv[4]||0)
if(expiresAt){
 const left=expiresAt-Date.now()
 if(!(left>0&&left<=7200000))throw Error('Invalid deadline')
 setTimeout(()=>process.exit(0),left).unref()
}
const root=process.argv[2]||path.resolve(__dirname,'../.pilot-private')
const port=Number(process.argv[3]||18431),local='http://127.0.0.1:'+port
const lan=process.argv[5]||''
if(lan && (process.argv[4]!=='0'|| !lan.startsWith('192.168.0.') ||
 !(require('node:os').networkInterfaces().en0||[]).some(i=>i.address===lan&&i.netmask==='255.255.255.0')))
 throw new Error('Для домашнего режима нужна домашняя сеть 192.168.0.x на en0')
const homeURL='http://'+lan+':'+port

if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Некорректный порт')
if (!Number.isFinite(expiresAt) || (expiresAt && !path.basename(fs.realpathSync(root)).startsWith('tempo-trial-')))
  throw Error('Внешняя проверка требует отдельной временной папки')
fs.mkdirSync(root,{recursive:true})
const demoMode=process.argv[6]==='demo'
if(demoMode&&expiresAt)throw Error('Демо доступно только локально')
const services=expiresAt||demoMode?{}:require('./services.cjs').load(root)
// A fixed HTTPS origin may only be forwarded by a local reverse proxy.
const yandexOnly=process.argv[6]==='yandex'
const proxy=yandexOnly||process.argv[6]==='proxy'
if(yandexOnly){
 if(!services.yandex)throw Error('Настройте Яндекс ID перед запуском')
 services.yandexOnly=true
}
if(proxy&&(!services.base||lan||expiresAt))throw Error('Укажи доверенный HTTPS-адрес, отключи LAN и туннель')
const file=path.join(root,demoMode?'roles.sqlite':'pilot.db')
if(demoMode && fs.existsSync(file) && !fs.lstatSync(file).isFile())throw Error('Некорректный файл демо')
const db=new DatabaseSync(file),app=express()
const run=(q,...v)=>db.prepare(q).run(...v),one=(q,...v)=>db.prepare(q).get(...v)
db.exec('PRAGMA busy_timeout=5000')
if(demoMode)require('./demo.cjs').prepare(db)
// Snapshot a legacy database before the first schema change, even on a manual launch.
if (!one('PRAGMA user_version').user_version && one("SELECT 1 FROM sqlite_schema WHERE name='users'")) {
  const snapshot=path.join(root,'before-v1-'+token()+'.db')
  db.prepare('VACUUM INTO ?').run(snapshot)
  const copy=new DatabaseSync(snapshot,{readOnly:true})
  try {
    if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Ошибка резервирования')
  } finally {copy.close()}
}
const store=require('./store.cjs').init(db)
if(yandexOnly)require('./entry.cjs').checkReady(db)
if(!demoMode&&!one('SELECT id FROM users WHERE coach IS NULL')){
 const key=token()
 run('DELETE FROM invites WHERE coach IS NULL')
 run('INSERT INTO invites VALUES(?,NULL,?)',hash(key),Date.now()+7200000)
 fs.writeFileSync(path.join(root,'owner'),key)
}
function customerURL(req){
 if(proxy)return services.base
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
 if(!yandexOnly&&h===local.slice(7))return local
 if(proxy&&req.socket.remoteAddress==='127.0.0.1'&&services.base==='https://'+h&&req.headers['x-forwarded-proto']==='https')return services.base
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
if(demoMode)require('./demo.cjs').demo(app,{db,store,customerURL})
else require('./accounts.cjs').accounts(app,{db,store,origin,local,customerURL,services,cookie:expiresAt||port===18432?'tempo_'+port:'tempo'})
require('./routes.cjs').routes(app,{db,store})
app.use((err,req,res,next)=>res.status(err.codeStatus||err.status||500).json({
 error:err.codeStatus?err.message:'Не удалось выполнить запрос',
 code:err.failureCode,
}))
app.listen(port,'127.0.0.1')
if(lan)app.listen(port,lan)
