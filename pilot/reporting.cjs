const {day}=require('./common.cjs')

function setup(db){
  db.exec(`CREATE TABLE IF NOT EXISTS enrolment(
    uid INTEGER PRIMARY KEY REFERENCES users(id), since TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS report_weeks(
    uid INTEGER REFERENCES users(id), start TEXT NOT NULL, mask INTEGER NOT NULL CHECK(mask BETWEEN 0 AND 127),
    PRIMARY KEY(uid,start));
    CREATE TABLE IF NOT EXISTS rest_days(
    uid INTEGER, day TEXT, required INTEGER NOT NULL CHECK(required IN (0,1)),
    PRIMARY KEY(uid,day),FOREIGN KEY(uid,day) REFERENCES workouts(uid,day));
  CREATE TABLE IF NOT EXISTS reply_activity(
    uid INTEGER, day TEXT, answered INTEGER NOT NULL,
    PRIMARY KEY(uid,day),FOREIGN KEY(uid,day) REFERENCES nutrition(uid,day));
    CREATE INDEX IF NOT EXISTS unanswered ON nutrition(uid,day) WHERE reply=''`)
  // Old installations did not record the registration date.
  db.prepare(`INSERT OR IGNORE INTO enrolment(uid,since)
    SELECT id,coalesce((SELECT min(day) FROM workouts WHERE uid=u.id AND day<=?),?)
    FROM users u WHERE coach IS NOT NULL`).run(day(),day())
}
function enrol(db,id){
  db.prepare('INSERT INTO enrolment(uid,since) VALUES(?,?)').run(id,day())
}
function reporting(db){
  const joined=db.prepare('SELECT since FROM enrolment WHERE uid=?')
  const weeks=db.prepare('SELECT mask FROM report_weeks WHERE uid=? AND start<=? ORDER BY start DESC LIMIT 1')
  const pending=db.prepare(`SELECT u.id,u.name,n.day,n.sent,
    EXISTS (SELECT 1 FROM day_history h WHERE h.uid=n.uid AND h.day=n.day
      AND json_extract(h.entry,'$.reply')<>'') AS corrected
    FROM nutrition n JOIN users u ON n.uid=u.id
    WHERE n.reply='' AND u.coach=? AND u.disabled=0 ORDER BY n.sent,n.day,u.id`)
  const pastReplies=db.prepare(`SELECT n.day,n.reply FROM nutrition n LEFT JOIN reply_activity a USING(uid,day)
    WHERE n.uid=? AND n.day>=? AND n.day<? AND n.reply<>''
    ORDER BY coalesce(a.answered,n.sent) DESC,n.day DESC LIMIT 5`)
  const recent=db.prepare(`SELECT day,reply<>'' AS answered FROM nutrition
    WHERE uid=? AND day>=? AND day<=? AND sent>0 ORDER BY day DESC LIMIT 5`)
  function since(id){return joined.get(id)?.since??day()}
  function week(id,d){return weeks.get(id,d)?.mask??127}
  function schedule(id,d,row){
    const mask=week(id,d)
    const weekday=(new Date(d+'T12:00Z').getUTCDay()+6)%7
    return {mask,expected:row.rest?row.required:Boolean(mask & (1<<weekday))}
  }
  return {since,schedule,pending:coach=>pending.all(coach).map(row=>({...row,corrected:Boolean(row.corrected)})),
    pastReplies:(id,today)=>pastReplies.all(id,since(id),today),
    recent:(id,today)=>recent.all(id,since(id),today).map(row=>({day:row.day,answered:Boolean(row.answered)}))}
}
module.exports={setup,enrol,reporting}
