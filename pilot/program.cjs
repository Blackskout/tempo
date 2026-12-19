const {day,dateKey,text,hash,fail}=require('./common.cjs')

function programWindow(today=day()){
  return {today,last:new Date(Date.parse(today)+180*86400000).toISOString().slice(0,10)}
}

function validateSessions(sessions,{today,last}){
  if(!Array.isArray(sessions)||sessions.length>60)fail('До 60 занятий в программе')
  const next=new Map()
  for(const s of sessions){
    const date=dateKey(s?.date,last)
    if(date<today||next.has(date))fail('Выбери разные даты, начиная с сегодняшнего дня')
    if(s.rest===true){
      if(typeof s.required!=='boolean'||s.ex?.length)fail('Проверь параметры отдыха')
      next.set(date,{title:'День отдыха',ex:[],rest:true,required:s.required})
      continue
    }
    if(!Array.isArray(s.ex)||s.ex.length>40)fail('До 40 упражнений за занятие')
    const title=text(s.title,100),ex=s.ex.map(x=>text(x,160)).filter(Boolean)
    if(!title||!ex.length)fail('Укажи название и упражнения для каждого занятия')
    next.set(date,{title,ex})
  }
  return next
}

function program(app,{db,store,access,revise}){
  const query=db.prepare(`SELECT day,title,exercises,completed,required FROM workouts LEFT JOIN rest_days USING(uid,day)
    WHERE uid=? AND day>=? AND (required IS NOT NULL OR title<>'' OR exercises<>'[]') ORDER BY day`)
  function read(id){
    const {today,last}=programWindow()
    const sessions=query.all(id,today).map(r=>({
      date:r.day,...(r.required===null?{}:{rest:true,required:Boolean(r.required)}),title:r.title,ex:JSON.parse(r.exercises),done:JSON.parse(r.completed)
    }))
    return {today,last,sessions,stamp:hash(JSON.stringify([id,today,sessions]))}
  }
  app.get('/program/:id',(req,res)=>{
    const id=Number(req.params.id)
    access(req.user,id)
    res.json(read(id))
  })
  app.post('/program/:id',(req,res)=>{
    const id=Number(req.params.id),body=req.body
    if(req.user.coach)fail('Только для тренера',403)
    store.batch(id,()=>{
      access(req.user,id)
      const current=read(id)
      if(body.stamp!==current.stamp)fail('Расписание или отметки изменились. Открой программу заново и сверь занятия.',409)
      const next=validateSessions(body.sessions,current)
      const dates=new Set([...next.keys(),...current.sessions.map(s=>s.date)])
      const updates=[]
      for(const date of dates){
        const row=store.load(id,date)
        const {title,ex,rest=false,required}=next.get(date)??{title:'',ex:[]}
        if(Boolean(row.rest)===rest&&row.required===required&&row.title===title&&JSON.stringify(row.ex)===JSON.stringify(ex))continue
        if(row.done.length&&!body.confirm)fail('Подтверди изменение начатой тренировки')
        revise(row,title,ex)
        Object.assign(row,{rest,required})
        updates.push([date,row])
      }
      return updates
    })
    res.json({saved:true})
  })
}

module.exports={program,programWindow,validateSessions}
