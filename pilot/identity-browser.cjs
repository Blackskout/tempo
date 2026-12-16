'use strict'
// Real browser, real account routes and SQLite. Only the outbound services are replaced.
const {chromium}=require('playwright')
const {DatabaseSync}=require('node:sqlite')
const assert=require('node:assert/strict')
const express=require('express')
const {once}=require('node:events')
const {hash,token}=require('./common.cjs')
const {accounts}=require('./accounts.cjs')
const credentials={login:'coach',password:'Example-Test-12345'}
const email='test@example.org'
const inbox=[]
const app=express()
const server=app.listen(0,'127.0.0.1')
const db=new DatabaseSync(':memory:')
const store=require('./store.cjs').init(db)
const owner=token()
db.prepare('INSERT INTO invites VALUES (?,NULL,?)').run(hash(owner),Date.now()+60000)
async function run(){
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const services={base,email:async mail=>inbox.push(mail)}
  for(const name of ['telegram','yandex']){
    services[name]={
      authorize({state,redirect}){
        return redirect+'?'+new URLSearchParams({state,code:'synthetic'})
      },
      async exchange(flow){assert.equal(flow.code,'synthetic');return '42'}
    }
  }
  app.use(express.static(__dirname+'/public'))
  accounts(app,{db,origin:()=>base,local:base,customerURL:()=>base,cookie:'tempo',services})
  require('./routes.cjs').routes(app,{db,store})
  app.use((err,req,res,next)=>res.status(err.codeStatus||500).json({error:err.message}))
  const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  try{
    const p=await browser.newPage({viewport:{width:375,height:812}})
    p.setDefaultTimeout(6000)
    const errors=[]
    p.on('pageerror',err=>errors.push(err.message))
    const act=name=>p.click('[data-act="'+name+'"]')
    async function submit(id,data){
      for(const [field,value] of Object.entries(data))await p.fill('#'+id+' [name='+field+']',value)
      await p.click('#'+id+' .primary')
    }
    const closed=()=>p.waitForSelector('dialog[open]',{state:'detached'})
    await p.goto(base+'/#'+owner)
    await submit('auth',{...credentials,name:'Тренер'})
    await act('security')
    await act('link-email')
    await submit('emailLink',{email,password:credentials.password})
    await p.waitForSelector('#emailConfirm')
    assert.equal(inbox.length,1)
    assert.equal(inbox[0].purpose,'verify')
    await submit('emailConfirm',{code:inbox[0].code})
    await closed()
    const user=await p.request.get(base+'/security').then(r=>r.json())
    assert.equal(user.links.email,email)
    for(const provider of ['telegram','yandex']){
      await act('security')
      await act('link-'+provider)
      await Promise.all([p.waitForURL(/identity=linked/, {waitUntil:'commit'}),submit('socialLink',{password:credentials.password})])
      await act('logout')
      await act('login-'+provider)
      await p.waitForSelector('[data-act=security]')
      assert.equal((await p.request.get(base+'/state').then(r=>r.json())).u.name,'Тренер')
    }
    await act('logout')
    await act('recover')
    await submit('emailForgot',{email})
    await p.waitForSelector('#emailReset')
    assert.equal(inbox[1]?.purpose,'reset')
    const password='Different-Example-456'
    await submit('emailReset',{code:inbox[1].code,password})
    await closed()
    await submit('auth',{login:credentials.login,password})
    await act('security')
    await act('remove-yandex')
    await submit('identityRemove',{password})
    await closed()
    const links=(await p.request.get(base+'/security').then(r=>r.json())).links
    assert.deepEqual(links,{email,telegram:true,yandex:false})
    assert.deepEqual(errors,[])
    console.log('PASS verified email, both social logins, reset, unlink in mobile Chrome with local stubs')
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.close();db.close()})
