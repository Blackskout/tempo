'use strict'
const {hash, token}=require('./common.cjs')
const day=86400000

function sessions(db,{cookie,origin,yandexOnly}){
  db.exec(`CREATE TABLE IF NOT EXISTS session_policy(
    key TEXT PRIMARY KEY REFERENCES sessions(key) ON DELETE CASCADE,
    yandex_only INTEGER NOT NULL CHECK(yandex_only IN (0,1)),
    hard_expiry INTEGER NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS session_policy_cleanup AFTER DELETE ON sessions
    BEGIN DELETE FROM session_policy WHERE key=OLD.key; END;`)
  const mode=yandexOnly?1:0
  // Sessions issued before the migration belong to the password-based pilot.
  const source=`FROM sessions s LEFT JOIN session_policy p ON p.key=s.key
    JOIN users u ON u.id=s.uid
    WHERE coalesce(p.yandex_only,0)=? AND (p.yandex_only=1 OR u.pass IS NOT NULL)
    AND u.disabled=0 AND s.expires>? AND coalesce(p.hard_expiry,s.expires)>?`
  const read=db.prepare('SELECT u.id,u.name,u.coach,u.tol '+source+' AND s.key=?')
  const list=db.prepare('SELECT s.expires,s.key=? AS current '+source+' AND s.uid=? ORDER BY s.expires DESC')
  function raw(req){
    return req.headers.cookie?.split(/; */).find(item=>item.startsWith(cookie+'='))?.slice(cookie.length+1)||''
  }
  function user(sid){
    const now=Date.now()
    return read.get(mode,now,now,sid)
  }
  function currentSid(req){
    const sid=hash(raw(req))
    return user(sid)?sid:null
  }
  function setCookie(req,res,value,maxAge){
    res.cookie(cookie,value,{sameSite:'lax',httpOnly:true,secure:origin(req).startsWith('https://'),maxAge})
  }
  function issueSession(req,res,uid,remember=false){
    const value=token(), sid=hash(value), now=Date.now()
    const personal=yandexOnly && remember===true
    const age=personal?30*day:day
    // Signup or recovery may already have an enclosing transaction.
    db.exec('SAVEPOINT issue_session')
    try{
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sid,uid,now+age)
      db.prepare('INSERT INTO session_policy VALUES(?,?,?)').run(sid,mode,now+(personal?90*day:day))
      db.exec('RELEASE issue_session')
    }catch(error){
      db.exec('ROLLBACK TO issue_session; RELEASE issue_session')
      throw error
    }
    setCookie(req,res,value,age)
    return sid
  }
  function touch(req,res){
    if(!yandexOnly)return
    const now=Date.now()
    const policy=db.prepare(`SELECT s.expires,p.hard_expiry FROM sessions s JOIN session_policy p ON p.key=s.key
      WHERE s.key=? AND p.yandex_only=1 AND s.expires>? AND s.expires<p.hard_expiry`).get(req.sid,now)
    if(!policy)return
    const expires=Math.min(now+30*day,policy.hard_expiry)
    if(expires<=policy.expires)return
    db.prepare('UPDATE sessions SET expires=? WHERE key=?').run(expires,req.sid)
    setCookie(req,res,raw(req),expires-now)
  }
  function active(sid,uid){
    const now=Date.now()
    return list.all(sid,mode,now,now,uid)
  }
  return {issueSession,currentSid,user,touch,active,sid:req=>hash(raw(req))}
}
module.exports={sessions}
