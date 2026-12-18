const {chromium}=require('playwright')
const {DatabaseSync}=require('node:sqlite')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const root=fs.mkdtempSync('/tmp/tempo-journey-')
const url='http://127.0.0.1:18439'
const boot=`
  const now=Date.now
  let offset=Date.parse('2026-12-16T20:55:00Z')-now()
  Date.now=()=>now()+offset
  process.on('message',()=>{offset+=600000;process.send('next')})
  require('./app.cjs')
`
const child=require('node:child_process').spawn(process.execPath,['-e',boot,'test',root,'18439'],{stdio:['ignore','inherit','inherit','ipc']})
const credentials={login:'client',password:'Example-Test-12345'}
async function call(page,endpoint,data,want=200){
  const res=await page.evaluate(async ({endpoint,data})=>{
    const r=await fetch(endpoint,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
    return {status:r.status,value:await r.json().catch(()=>null)}
  },{endpoint,data})
  assert.equal(res.status,want,endpoint)
  return res.value
}
const act=(page,action)=>page.click('[data-act="'+action+'"]')
async function run(){
  const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
  try{
    const errors=[]
    async function page(){
      const p=await browser.newPage({viewport:{width:375,height:812}})
      p.setDefaultTimeout(7500)
      p.on('pageerror',e=>errors.push(e.message))
      await p.goto(url)
      await p.waitForSelector('#auth')
      return p
    }
    const c=await page(),a=await page(),b=await page()
    const owner=fs.readFileSync(root+'/owner','utf8')
    await call(c,'/auth',{...credentials,login:'coach',name:'Костя',code:owner})
    async function register(p,login){
      const code=(await call(c,'/invite',{})).url.split('#')[1]
      await call(p,'/auth',{...credentials,login,name:login,code})
      await call(c,'/address',{code,previous:url},400)
    }
    await register(a,'client')
    await register(b,'friend')
    const {d,rows:[who]}=await call(a,'/state')
    const base={day:d,id:who.id}
    const report={...base,rev:0,action:'report',values:[1800,120,70,200],note:'Ужин',images:[]}
    await call(a,'/save',report)
    const plan={...base,action:'plan',rev:1,ex:['Жим'],title:'Грудь',goal:[2100,140,80,205]}
    await call(c,'/save',plan)
    await call(a,'/save',{...base,action:'tick',i:0,rev:2})
    const after=(await call(a,'/state')).rows[0]
    assert.deepEqual(after.done,[0])
    assert.equal(after.reportGoal[0],2400)
    assert.equal(after.goal[0],2100)
    await call(b,'/save',{...report,rev:3},403)
    await call(b,'/image/'+who.id+'/'+d+'/absent',null,403)
    await call(a,'/state?day=2026-02-31',null,400)
    await c.reload()
    await act(c,'filter:На проверке')
    await act(c,'select:'+who.id)
    await c.waitForSelector('#reply')
    const path='/program/'+who.id
    const programme=await call(c,path)
    await call(b,path,null,403)
    await call(c,path,{stamp:programme.stamp,sessions:[...programme.sessions,{date:'2026-12-17',title:'Ноги',ex:['Жим ногами']}]})
    assert.equal((await call(a,'/state')).rows[0].upcoming.title,'Ноги')
    const update=require('node:events').once(child,'message')
    child.send('advance')
    await update
    await c.waitForFunction(()=>document.querySelector('#day')?.value==='2026-12-17')
    if(!await c.locator('.tabs').isVisible())await act(c,'back')
    await c.waitForSelector('.tabs')
    assert.deepEqual((await call(a,'/state')).rows[0].goal,plan.goal)
    const tomorrow=(await call(a,'/state')).rows[0]
    assert.equal(tomorrow.title,'Ноги')
    assert.deepEqual(tomorrow.done,[])
    await call(a,'/save',{action:'tick',i:0,id:who.id,day:'2026-12-17',rev:tomorrow.rev})
    assert.deepEqual((await call(a,'/state')).rows[0].done,[0])
    await act(c,'previous')
    await c.waitForFunction(()=>document.querySelector('#day')?.value==='2026-12-16')
    await act(c,'select:'+who.id)
    await c.fill('#reply textarea','Вчерашний отчёт принят')
    await c.click('#reply .primary')
    await c.waitForSelector('#toast:has-text("Сохранено")')
    assert.equal((await call(a,'/state?day='+d)).rows[0].reply,'Вчерашний отчёт принят')
    console.log('PASS nutrition before training, isolation, midnight, previous reply, goals')
    const second=await page()
    await call(second,'/auth',credentials)
    await a.reload()
    await act(a,'security')
    await act(a,'revoke')
    await a.waitForSelector('[data-act=revoke]',{state:'detached'})
    await call(second,'/state',null,401)
    await act(a,'close')
    await call(c,'/access',{id:who.id,disabled:true})
    await call(a,'/state',null,401)
    await call(a,'/auth',credentials,400)
    await c.reload()
    await act(c,'security')
    c.once('dialog',dlg=>dlg.accept())
    await act(c,'enable')
    await c.waitForSelector('#toast:has-text("восстановлен")')
    await call(a,'/auth',credentials)
    const db=new DatabaseSync(root+'/pilot.db')
    const realClock=Date.now
    let key
    try {
      Date.now=()=>Date.parse('2026-12-16T21:05:00Z')
      key=require('./recovery.cjs').issue(db,'client')
    } finally {Date.now=realClock}
    db.close()
    await second.reload()
    await act(second,'recover')
    await act(second,'close')
    assert.equal(await second.locator('dialog').isVisible(),false)
    await act(second,'recover')
    const reset={code:key,password:'Different-Test-1234'}
    await second.fill('#recovery [name=code]',key)
    await second.fill('#recovery [name=password]',reset.password)
    await second.click('#recovery .primary')
    await second.waitForSelector('#toast:has-text("Пароль изменён")')
    await call(a,'/state',null,401)
    await call(a,'/reset',reset,400)
    await call(a,'/auth',credentials,400)
    await call(second,'/auth',{...credentials,password:reset.password})
    assert.deepEqual(errors,[])
    console.log('PASS sessions, suspend/enable, single-use recovery, password rotation')
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>child.kill())
