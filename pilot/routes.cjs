const {fail,text,hash,day,dateKey} = require('./common.cjs')
function nutrients(values,min,photo=false) {
  if(!Array.isArray(values)||values.length!==4||values.some(n=>!(photo&&n===null)&&(!Number.isFinite(n)||n<min||n>99999)))
    fail('Проверь КБЖУ')
  return values
}
// Match equal lines by occurrence, so one tick never completes two identical exercises.
function revise(row,title,ex) {
  const available=ex.map((name,i)=>({name,i}))
  const removed=[],done=[]
  row.ex.forEach((name,i)=>{
    const at=available.findIndex(x=>x.name===name)
    const match=at<0?null:available.splice(at,1)[0]
    if(!row.done.includes(i))return
    if(match)done.push(match.i)
    else removed.push(name)
  })
  if(removed.length)row.archive={title:row.title,removed}
  Object.assign(row,{title,ex,done})
}
function edit(row,b,coach) {
  if(coach && b.action==='plan') {
    if(!Array.isArray(b.ex)||b.ex.length>40)fail('До 40 упражнений')
    const ex=b.ex.map(x=>text(x,160)).filter(Boolean)
    const changed=JSON.stringify(ex)!==JSON.stringify(row.ex)||row.title!==text(b.title,100)
    if(changed && row.done.length && b.confirm!==true)fail('Клиент уже начал тренировку')
    if(changed)revise(row,text(b.title,100),ex)
    if(row.rest&&ex.length)row.rest=false
    if(b.mask!==undefined){
      if(!Number.isInteger(b.mask)||b.mask<0||b.mask>127)fail('Проверь дни отчётов')
      row.maskChange=b.mask
    }
    row.goal=nutrients(b.goal,1)
  } else if(coach && b.action==='reply' && row.sent) {
    const reply=text(b.reply,800)
    if(!reply)fail('Добавь ответ')
    if(row.reply!==reply){
      if(row.reply)archiveReply(row)
      row.reply=reply
      row.answered=Date.now()
    }
  } else if(!coach && b.action==='tick') {
    if(!Number.isInteger(b.i)||!row.ex[b.i])fail('Отметка недоступна')
    row.done=row.done.includes(b.i)?row.done.filter(i=>i!==b.i):[...row.done,b.i]
  } else if(!coach && b.action==='ticks') {
    if(!Array.isArray(b.marks)||!b.marks.length||b.marks.length>row.ex.length||b.marks.some(mark=>
      !Number.isInteger(mark?.i)||!row.ex[mark.i]||typeof mark.done!=='boolean'))fail('Отметка недоступна')
    const done=new Set(row.done)
    for(const mark of b.marks){
      if(mark.done)done.add(mark.i)
      else done.delete(mark.i)
    }
    row.done=[...done]
  } else if(!coach && b.action==='report') {
    if(!Array.isArray(b.images)||b.images.length>4)fail('Проверь снимки')
    for(const src of b.images){
      if(typeof src!=='string'||src.length>920000)fail('Проверь снимки')
      if(row.images.includes(src))continue
      if(!src.startsWith('data:image/jpeg;base64,/9j/'))fail('Ожидается JPEG')
      const jpeg=Buffer.from(src.slice(23),'base64')
      if(jpeg.length<4||jpeg.at(-2)!==255||jpeg.at(-1)!==217)fail('Снимок повреждён')
    }
    const values=nutrients(b.values,0,b.images.length>0),note=text(b.note,800)
    if(row.sent && note===row.note &&
      JSON.stringify(values)===JSON.stringify(row.values) &&
      JSON.stringify(b.images)===JSON.stringify(row.images)) return false
    if(row.reply)archiveReply(row)
    Object.assign(row,{images:b.images,values,note,sent:Date.now(),reply:''})
  } else fail('Действие недоступно',403)
}
function archiveReply(row){
  row.archive={reply:row.reply,values:row.values,note:row.note,sent:row.sent}
}
function routes(app,{db,store}) {
  const reports=require('./reporting.cjs').reporting(db)
  const people=db.prepare(`SELECT u.id,u.name FROM users u LEFT JOIN enrolment e ON e.uid=u.id
    WHERE u.coach=? AND u.disabled=0 AND coalesce(e.since,?)<=? ORDER BY u.id`)
  const member=db.prepare('SELECT 1 FROM users WHERE id=? AND coach=? AND disabled=0')
  function access(u,id) {
    if(!Number.isSafeInteger(id) || (u.coach ? id!==u.id : !member.get(id,u.id)))fail('Нет доступа',403)
  }
  require('./program.cjs').program(app,{db,store,access,revise})
  const upcoming=db.prepare("SELECT day,title FROM workouts WHERE uid=? AND day>? AND exercises<>'[]' ORDER BY day LIMIT 1")
  // Retain a bounded set of lightweight revision maps, never full reports or pictures.
  const versions=new Map()
  app.get('/state',(req,res)=>{
    const u=req.user,today=day(),d=dateKey(req.query.day??today)
    const since=u.coach?reports.since(u.id):'2020-01-01'
    if(d<since)fail('Эта дата раньше начала работы с тренером')
    const list=u.coach?[{id:u.id,name:u.name}]:people.all(u.id,today,d)
    const queue=u.coach?[]:reports.pending(u.id)
    const pastReplies=u.coach&&d===today?reports.pastReplies(u.id,today):[]
    if(d===today)for(const p of list)p.upcoming=upcoming.get(p.id,today)
    const map=new Map(list.map(p=>[p.id,JSON.stringify([p.name,store.stamp(p.id,d),p.upcoming])]))
    const stamp=hash(JSON.stringify([u.scope,u.tol,today,d,queue,pastReplies,[...map]]))
    const prior=req.headers['x-version']
    if(prior===stamp)return res.status(204).end()
    const base=versions.get(prior)
    const delta=!!(req.headers['x-tempo-delta']==='1'&&base&&base.scope===u.scope&&base.d===d)
    const rows=list.filter(p=>!delta||base.map.get(p.id)!==map.get(p.id))
      .map(p=>{
        const row=store.load(p.id,d)
        return {...p,...row,...reports.schedule(p.id,d,row)}
      })
    versions.set(stamp,{scope:u.scope,d,map})
    if(versions.size>128)versions.delete(versions.keys().next().value)
    res.json({u,rows,d,today,since,queue,pastReplies,stamp,delta,ids:delta?[...map.keys()]:undefined})
  })
  app.get('/clients/:id/reports',(req,res)=>{
    const u=req.user,id=Number(req.params.id)
    if(u.coach)fail('Нет доступа',403)
    access(u,id)
    res.json({reports:reports.recent(id,day())})
  })
  app.get('/image/:id/:date/:key',(req,res)=>{
    const id=Number(req.params.id)
    access(req.user,id)
    const jpeg=store.image(id,dateKey(req.params.date),req.params.key)
    if(!jpeg)return res.sendStatus(404)
    res.type('image/jpeg').send(jpeg)
  })
  app.post('/save',(req,res)=>{
    const u=req.user,b=req.body,d=dateKey(b.day)
    if(!u.coach&&b.action==='tol'&&Number.isInteger(b.tol)&&b.tol>=0&&b.tol<=50) {
      db.prepare('UPDATE users SET tol=? WHERE id=?').run(b.tol,u.id)
      return res.json({})
    }
    access(u,b.id)
    if(d<reports.since(b.id))fail('Эта дата раньше начала работы с тренером')
    if(d!==day()&&!['reply','report'].includes(b.action))
      fail('Открой сегодняшний день для изменения тренировки',409)
    const row=store.load(b.id,d)
    if(row.rev!==b.rev)fail('Данные изменились. Проверь обновления перед повтором.',409)
    if(edit(row,b,!u.coach)===false)return res.json({rev:row.rev})
    const rev=store.save(b.id,d,row)
    res.json(b.action==='ticks'?{rev,done:row.done}:{rev})
  })
}
module.exports={routes}
