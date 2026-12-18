const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('fs'),cp=require('child_process')
const dir=fs.mkdtempSync('/tmp/tempo-test-'),port=18436,url='http://127.0.0.1:'+port+'/'
const lan=process.argv[2]||'',clientURL=lan?'http://'+lan+':'+port+'/':url
const server=cp.spawn(process.execPath,['app.cjs',dir,String(port),'0',lan],{stdio:'inherit'})
;(async()=>{
let b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'})
try{
async function page(mobile=false){
 const p=await b.newPage({viewport:mobile?{width:390,height:844}:{width:1400,height:920}})
 p.setDefaultTimeout(6000);p.on('pageerror',e=>console.log(e.message.slice(0,200)));p.on('console',e=>{if(e.type()==='error')console.log(e.text().slice(0,200))})
 return p
}
async function reg(p,link,login,name){
 await p.goto(link);await p.fill('[name=name]',name);await p.fill('[name=login]',login);await p.fill('[name=password]','Example-Tests1234');await p.click('#auth button');await p.waitForSelector('#account button')
}
async function invite(){await c.click('[data-act=invite]');let link=await c.inputValue('dialog[open] #link');await c.click('[data-act=close]');return link}
const c=await page(),a=await page(true),other=await page(true)
await reg(c,url+'#'+fs.readFileSync(dir+'/owner','utf8'),'kostya','Костя')
const link=await invite()
assert.ok(link.startsWith(clientURL+'#'))
await reg(a,link,'artur','Артур')
assert.equal(await other.evaluate(async()=>location.href),'about:blank')
await other.goto(clientURL)
assert.equal(await other.evaluate(async()=> (await fetch('/state')).status),401)
assert.equal(await other.evaluate(async code=>(await fetch('/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Абв',code,password:'example-123',login:'abc'})})).status,link.split('#')[1]),400)
await reg(other,await invite(),'anna','Анна')
await c.click('[data-act=plan]');await c.click('[data-act="sample:0"]');await c.click('#plan .primary')
assert.deepEqual(await a.evaluate(()=>extract('Жиры Углев Белк Ккал\n54,1 212 126,5 1840')),[1840,126.5,54.1,212])
let release
const slowFirstTick=new Promise(resolve=>{release=resolve})
await a.route('**/save',async route=>{
 if(route.request().postDataJSON().action==='ticks')await slowFirstTick
 await route.continue()
})
try{
 await a.click('[data-act="tick:0"]')
 const next=a.locator('[data-act="tick:1"]')
 await next.press('Space')
 assert.equal(await next.getAttribute('aria-pressed'),'true')
 assert.equal(await next.evaluate(button=>button===document.activeElement),true)
 await next.press('Space')
 await a.click('[data-act="tick:2"]')
 assert.match(await a.locator('.workout-count').innerText(),/2 из 3/)
 assert.equal(await a.locator('main').evaluate(el=>el.inert),false)
}finally{release()}
await a.waitForFunction(()=>!saving)
assert.deepEqual(await a.evaluate(async()=> (await (await fetch('/state')).json()).rows[0].done),[0,2])
await a.unroute('**/save')
async function shot(lines){
 const png=await a.evaluate(lines=>{
  const cv=document.createElement('canvas');cv.width=950;cv.height=600;const g=cv.getContext('2d');g.fillStyle='white';g.fillRect(0,0,950,600);g.fillStyle='black';g.font='44px Arial';lines.forEach((l,i)=>g.fillText(l,80,100+105*i));return cv.toDataURL().split(',')[1]
 },lines)
 return {name:'food.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}
}
await a.setInputFiles('#attach',[
 await shot(['Калории 2380','Белки 115','Жиры 79','Углеводы 245']),
 await shot(['Калории 2090','Белки 110'])
])
await a.click('.ocr')
await a.waitForSelector('dialog[open]',{timeout:30000}).catch(()=>console.log('ocr error',a.url().split('#')[0]))
console.log(await a.locator('dialog').innerText())
await a.locator('[data-act^="apply"]').first().click()
assert.deepEqual(await a.locator('.fields input').evaluateAll(ns=>ns.map(n=>n.value)),['2380','115','79','245'])
await a.click('.ocr')
await a.locator('[data-act^="apply"]').nth(1).click({timeout:30000})
assert.deepEqual(await a.locator('.fields input').evaluateAll(ns=>ns.map(n=>n.value)),['2090','110','',''])
await a.fill('textarea','Тестовый отчёт');await a.click('#report .primary')
await a.waitForSelector('#toast:has-text("получен")')
await c.waitForSelector('aside .shots img')
assert.equal(await c.locator('aside .shots img').count(),2)
assert.equal(await other.evaluate(async()=>{let {rows}=await (await fetch('/state')).json();return rows.length===1&&rows[0].name==='Анна'&&rows[0].images.length===0}),true)
assert.equal(await other.evaluate(async()=> (await fetch('/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reply',id:2,rev:3,day:state.d})})).status),403)
await c.click('[data-act="filter:Отклонения"]')
await c.waitForSelector('.line small:has-text("Белок")')
await c.click('[data-act="filter:Все"]')
for(const [p,n] of [[a,'a'],[c,'c']])await p.screenshot({path:'/tmp/pilot-'+n+'.png',fullPage:true})
await c.setViewportSize({width:390,height:664})
await c.click('[data-act=queue]')
await c.click('.review-row')
await c.waitForSelector('.review-report h2:focus')
assert.equal(await c.locator('.review-workout').getAttribute('open'),null)
assert.equal(await c.locator('.review-report .shots img').count(),2)
assert.ok(await c.locator('#reply textarea').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
await c.screenshot({path:'/tmp/tempo-review-mobile.png'})
await c.locator('[data-act^="phrase"]').first().click()
await c.click('#reply .primary')
await c.waitForSelector('.review-complete:has-text("Все отчёты проверены")')
await c.click('.review-complete button')
await c.waitForSelector('.review-complete',{state:'detached'})
await a.waitForSelector('.answer')
await a.reload();await a.waitForSelector('.answer')
await c.setViewportSize({width:375,height:812});await c.locator('button.line').first().click();await c.waitForSelector('#reply')
assert(await c.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
await a.click('[data-act=logout]')
await a.waitForSelector('#auth')
await a.fill('[name=login]','artur');await a.fill('[name=password]','Example-Tests1234');await a.click('#auth button')
await a.waitForSelector('.answer')
console.log('PASS')
}finally{await b.close();server.kill()}
})()
