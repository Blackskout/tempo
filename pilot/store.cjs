const {randomBytes} = require('node:crypto')

const version = 1
const defaultGoal = '[2400,160,80,260]'
const jpegPrefix = 'data:image/jpeg;base64,'

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function createSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, login TEXT UNIQUE, pass TEXT, name TEXT, coach INTEGER, tol INTEGER DEFAULT 10);
    CREATE TABLE IF NOT EXISTS invites(key TEXT PRIMARY KEY, coach INTEGER, expires INTEGER);
    CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY, uid INTEGER, expires INTEGER);
    CREATE INDEX IF NOT EXISTS users_coach ON users(coach);
    CREATE INDEX IF NOT EXISTS sessions_uid ON sessions(uid);
    CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);
    CREATE INDEX IF NOT EXISTS invites_expires ON invites(expires);

    CREATE TABLE goals(
      uid INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL,
      goal TEXT NOT NULL CHECK(json_array_length(goal)=4),
      PRIMARY KEY(uid,day)
    );
    CREATE TABLE workouts(
      uid INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL,
      title TEXT NOT NULL, exercises TEXT NOT NULL, completed TEXT NOT NULL,
      rev INTEGER NOT NULL CHECK(rev>0),
      PRIMARY KEY(uid,day)
    );
    CREATE TABLE nutrition(
      uid INTEGER NOT NULL, day TEXT NOT NULL,
      nutrients TEXT NOT NULL CHECK(json_array_length(nutrients)=4),
      report_goal TEXT NOT NULL CHECK(json_array_length(report_goal)=4),
      note TEXT NOT NULL, reply TEXT NOT NULL, sent INTEGER NOT NULL,
      image_keys TEXT NOT NULL CHECK(json_array_length(image_keys)<=4),
      PRIMARY KEY(uid,day),
      FOREIGN KEY(uid,day) REFERENCES workouts(uid,day)
    );
    CREATE TABLE attachments(
      uid INTEGER NOT NULL, day TEXT NOT NULL, key TEXT NOT NULL, jpeg BLOB NOT NULL,
      PRIMARY KEY(uid,day,key),
      FOREIGN KEY(uid,day) REFERENCES nutrition(uid,day)
    );
  `)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='disabled'").get()) {
    db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0')
  }
}

function init(db) {
  db.exec('PRAGMA foreign_keys=ON')
  const statements = new Map()
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query))
    return statements.get(query)
  }
  const prefix = (id, day) => '/image/' + id + '/' + day + '/'
  const currentGoal = (id, day) => sql(
    'SELECT goal FROM goals WHERE uid=? AND day<=? ORDER BY day DESC LIMIT 1'
  ).get(id, day)?.goal ?? defaultGoal
  const revision = (id, day) => sql(
    'SELECT rev FROM workouts WHERE uid=? AND day=?'
  ).get(id, day)?.rev ?? 0

  function stamp(id, day) {
    return [id, revision(id, day), currentGoal(id, day)].join(':')
  }

  function load(id, day) {
    const row = sql(`SELECT w.*, n.nutrients, n.report_goal, n.note, n.reply, n.sent, n.image_keys
      FROM workouts w LEFT JOIN nutrition n USING(uid,day) WHERE w.uid=? AND w.day=?`).get(id, day)
    const data = {
      goal: JSON.parse(currentGoal(id, day)), title: row?.title ?? '',
      ex: JSON.parse(row?.exercises ?? '[]'), done: JSON.parse(row?.completed ?? '[]'),
      values: null, images: [], reply: '', note: '', sent: 0, rev: row?.rev ?? 0
    }
    if (row?.sent) {
      data.reportGoal = JSON.parse(row.report_goal)
      data.values = JSON.parse(row.nutrients)
      data.images = JSON.parse(row.image_keys).map(key => prefix(id, day) + key)
      data.reply = row.reply
      data.note = row.note
      data.sent = row.sent
    }
    const rest=sql('SELECT required FROM rest_days WHERE uid=? AND day=?').get(id,day)
    if(rest)Object.assign(data,{rest:true,required:Boolean(rest.required)})
    const history=sql('SELECT entry FROM day_history WHERE uid=? AND day=? ORDER BY rev DESC').all(id,day)
    if(history.length)data.history=history.map(r=>JSON.parse(r.entry))
    return data
  }

  function image(id, day, key) {
    const row = sql('SELECT jpeg FROM attachments WHERE uid=? AND day=? AND key=?').get(id, day, key)
    return row ? Buffer.from(row.jpeg) : null
  }

  function saveReport(id, day, row) {
    const previous = sql('SELECT report_goal, image_keys FROM nutrition WHERE uid=? AND day=?').get(id, day)
    const unused = new Set(JSON.parse(previous?.image_keys ?? '[]'))
    const additions = []
    const invalid = () => { throw Object.assign(Error('Проверь снимки'), {codeStatus: 400}) }
    if (!Array.isArray(row.images) || row.images.length > 4) invalid()
    const keys = row.images.map(value => {
      if (typeof value !== 'string') invalid()
      if (value.startsWith(prefix(id, day))) {
        const key = value.slice(prefix(id, day).length)
        if (!unused.delete(key)) invalid()
        return key
      }
      if (value.length > 920000 || !value.startsWith(jpegPrefix)) invalid()
      const base64 = value.slice(jpegPrefix.length)
      const jpeg = Buffer.from(base64, 'base64')
      if (!jpeg.length || jpeg.toString('base64') !== base64) invalid()
      const key = randomBytes(16).toString('hex')
      additions.push({key, jpeg})
      return key
    })

    // Keep the first submission's target even when a coach changes the plan.
    const snapshot = previous?.report_goal ?? JSON.stringify(row.reportGoal ?? row.goal)
    sql(`INSERT INTO nutrition(uid,day,nutrients,report_goal,note,reply,sent,image_keys) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(uid,day) DO UPDATE SET nutrients=excluded.nutrients, note=excluded.note,
        reply=excluded.reply, sent=excluded.sent, image_keys=excluded.image_keys`)
      .run(id, day, JSON.stringify(row.values), snapshot, row.note, row.reply, row.sent, JSON.stringify(keys))
    for (const {key, jpeg} of additions) {
      sql('INSERT INTO attachments(uid,day,key,jpeg) VALUES(?,?,?,?)').run(id, day, key, jpeg)
    }
    for (const key of unused) {
      sql('DELETE FROM attachments WHERE uid=? AND day=? AND key=?').run(id, day, key)
    }
  }

  function write(id, day, row, rev, migrating = false) {
    const goal = JSON.stringify(row.goal)
    // Every legacy record has an explicit daily target. Keep it even if two adjacent days match.
    if (migrating || goal !== currentGoal(id, day)) {
      sql(`INSERT INTO goals(uid,day,goal) VALUES(?,?,?)
        ON CONFLICT(uid,day) DO UPDATE SET goal=excluded.goal`).run(id, day, goal)
    }
    sql(`INSERT INTO workouts(uid,day,title,exercises,completed,rev) VALUES(?,?,?,?,?,?)
      ON CONFLICT(uid,day) DO UPDATE SET title=excluded.title, exercises=excluded.exercises,
        completed=excluded.completed, rev=excluded.rev`)
      .run(id, day, row.title, JSON.stringify(row.ex), JSON.stringify(row.done), rev)
    if(row.maskChange!==undefined){
      sql('INSERT INTO report_weeks VALUES(?,?,?) ON CONFLICT(uid,start) DO UPDATE SET mask=excluded.mask').run(id,day,row.maskChange)
    }
    if(row.rest){
      sql('INSERT INTO rest_days VALUES(?,?,?) ON CONFLICT(uid,day) DO UPDATE SET required=excluded.required').run(id,day,Number(row.required))
    }else if(row.rest===false)sql('DELETE FROM rest_days WHERE uid=? AND day=?').run(id,day)
    if (row.archive) {
      sql('INSERT INTO day_history VALUES(?,?,?,?)').run(id,day,rev,JSON.stringify(row.archive))
    }
    if (row.sent) saveReport(id, day, row)
    if (row.answered !== undefined) {
      sql(`INSERT INTO reply_activity(uid,day,answered) VALUES(?,?,?)
        ON CONFLICT(uid,day) DO UPDATE SET answered=excluded.answered`).run(id,day,row.answered)
    }
    return rev
  }

  function save(id, day, row) {
    return transaction(db, () => {
      if (row.rev !== revision(id, day)) {
        throw Object.assign(Error('Данные изменились. Проверь обновления перед повтором.'), {codeStatus: 409})
      }
      return write(id, day, row, row.rev + 1)
    })
  }

  transaction(db, () => {
    const current = db.prepare('PRAGMA user_version').get().user_version
    if (current === version) return
    if (current !== 0) throw Error('Неизвестная версия базы ТЕМП: ' + current)
    createSchema(db)
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='daily'").get()) {
      for (const {uid, day, data, rev} of db.prepare('SELECT uid, day, data, rev FROM daily').iterate()) {
        write(uid, day, JSON.parse(data), rev, true)
      }
      db.exec('ALTER TABLE daily RENAME TO daily_legacy_v0')
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('Нарушена целостность базы ТЕМП')
    db.exec('PRAGMA user_version=' + version)
  })

  db.exec(`CREATE TABLE IF NOT EXISTS day_history(
    uid INTEGER NOT NULL, day TEXT NOT NULL, rev INTEGER NOT NULL, entry TEXT NOT NULL,
    PRIMARY KEY(uid,day,rev), FOREIGN KEY(uid,day) REFERENCES workouts(uid,day)
  )`)
  // The caller reads and validates the whole schedule inside this transaction.
  function batch(id,changes) {
    return transaction(db,()=>{
      for(const [date,row] of changes()){
        if(row.rev!==revision(id,date))throw Object.assign(Error('Расписание изменилось'),{codeStatus:409})
        write(id,date,row,row.rev+1)
      }
    })
  }
  require('./reporting.cjs').setup(db)
  // Called in the same transaction that creates the client account.
  function initializeProgram(id,sessions) {
    for(const [date,session] of sessions)write(id,date,{...load(id,date),...session},1)
  }
  return {load, save, image, stamp, batch, initializeProgram}
}

module.exports = {init}
