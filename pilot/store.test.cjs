const test = require('node:test')
const assert = require('node:assert/strict')
const {DatabaseSync} = require('node:sqlite')
const {init} = require('./store.cjs')

const today = '2026-12-16', tomorrow = '2026-12-17', yesterday = '2026-12-15'
const jpeg = n => Buffer.from([255, 216, 255, 224, 0, 3, n, 255, 217])
const photo = n => 'data:image/jpeg;base64,' + jpeg(n).toString('base64')
const goal = [2100, 120, 80, 225]
const report = {
  title: 'Ноги', ex: ['Приседания'], done: [0], goal,
  values: [2050, 118.5, 76, 222], note: 'Отчёт', reply: 'Принято',
  images: [photo(1), photo(2)], sent: 1797408000000
}

function database(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return db
}

function legacy(t) {
  const db = database(t)
  db.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY, login TEXT UNIQUE, pass TEXT, name TEXT, coach INTEGER, tol INTEGER DEFAULT 10);
    CREATE TABLE invites(key TEXT PRIMARY KEY, coach INTEGER, expires INTEGER);
    CREATE TABLE sessions(key TEXT PRIMARY KEY, uid INTEGER, expires INTEGER);
    CREATE TABLE daily(uid INTEGER, day TEXT, data TEXT, rev INTEGER, PRIMARY KEY(uid,day));
    INSERT INTO users (id,name,coach) VALUES (1,'Тренер',NULL),(2,'Клиент',1);
    INSERT INTO invites VALUES ('invite',1,100);
    INSERT INTO sessions VALUES ('session',2,100);
  `)
  db.prepare('INSERT INTO daily VALUES(?,?,?,?)').run(2, today, JSON.stringify(report), 7)
  return db
}

test('migrates daily once, keeps users, sessions, invitations, revisions and original JPEG bytes', t => {
  const db = legacy(t)
  const before = {...report, goal: [1800, 120, 60, 195], sent: 0, values: null, images: [], note: '', reply: ''}
  db.prepare('INSERT INTO daily VALUES(?,?,?,?)').run(2, yesterday, JSON.stringify(before), 2)
  const store = init(db)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1)
  assert.equal(db.prepare('SELECT count(*) n FROM daily_legacy_v0').get().n, 2)
  assert.equal(db.prepare('SELECT disabled FROM users WHERE id=2').get().disabled, 0)
  assert.equal(db.prepare('SELECT uid FROM sessions').get().uid, 2)
  assert.equal(db.prepare('SELECT coach FROM invites').get().coach, 1)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  const row = store.load(2, today)
  assert.deepEqual(row, {...report, images: row.images, reportGoal: goal, rev: 7})
  assert.equal(row.images.length, 2)
  row.images.forEach((url, i) => {
    assert.match(url, /^\/image\/2\/2026-12-16\/[a-f0-9]{32}$/)
    assert.deepEqual(store.image(2, today, url.split('/').pop()), jpeg(i + 1))
  })
  assert.deepEqual(store.load(2, yesterday), {...before, rev: 2})
  assert.deepEqual(init(db).load(2, today), row)
})

test('bad legacy JSON rolls back the entire schema change', t => {
  const db = legacy(t)
  db.prepare('INSERT INTO daily VALUES(?,?,?,?)').run(2, tomorrow, '{', 8)
  assert.throws(() => init(db))
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM daily').get().n, 2)
  assert.equal(db.prepare("SELECT count(*) n FROM pragma_table_info('users') WHERE name='disabled'").get().n, 0)
})

test('rejects unknown newer schema versions', t => {
  const db = database(t)
  db.exec('PRAGMA user_version=9')
  assert.throws(() => init(db))
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 9)
})

test('goals carry forward, plans and reports stay on their day, report goals are a snapshot', t => {
  const db = database(t), store = init(db)
  db.exec('INSERT INTO users (id) VALUES (2)')
  const blank = store.load(2, today)
  const nextStamp = store.stamp(2, tomorrow)
  assert.equal(store.save(2, today, {...blank, ...report}), 1)
  assert.notEqual(store.stamp(2, tomorrow), nextStamp)
  assert.deepEqual(store.load(2, tomorrow), {...blank, goal})
  assert.deepEqual(store.load(2, yesterday), blank)
  const newGoal = [2300, 140, 80, 255]
  const row = store.load(2, today)
  assert.equal(store.save(2, today, {...row, goal: newGoal}), 2)
  assert.deepEqual(store.load(2, today).reportGoal, goal)
  assert.deepEqual(store.load(2, tomorrow).goal, newGoal)
  assert.throws(() => store.save(2, today, row), {codeStatus: 409})
  assert.equal(store.load(2, today).rev, 2)
  assert.throws(() => store.save(3, today, blank), /FOREIGN KEY/)
})

test('keeps existing blobs intact, validates ownership, reorders and removes references atomically', t => {
  const db = legacy(t), store = init(db)
  const row = store.load(2, today)
  const [a, b] = row.images
  const key = a.split('/').pop()
  assert.equal(store.image(1, today, key), null)
  assert.equal(store.image(2, yesterday, key), null)
  db.exec("CREATE TRIGGER forbid_blob_update BEFORE UPDATE ON attachments BEGIN SELECT RAISE(ABORT,'blob rewritten'); END")
  store.save(2, today, {...row, images: [b, a], reply: 'Спасибо'})
  assert.deepEqual(store.load(2, today).images, [b, a])
  const fresh = store.load(2, today)
  assert.throws(() => store.save(2, today, {...fresh, images: [photo(3), a.replace('/2/', '/1/')]}), {codeStatus: 400})
  assert.deepEqual(store.load(2, today), fresh)
  assert.equal(db.prepare('SELECT count(*) n FROM attachments').get().n, 2)
  store.save(2, today, {...fresh, images: [b, photo(3)]})
  assert.equal(store.image(2, today, key), null)
  const [first, second] = store.load(2, today).images
  assert.equal(first, b)
  assert.deepEqual(store.image(2, today, second.split('/').pop()), jpeg(3))
})

test('polling, workout changes and replies never read or write attachments', t => {
  const db = legacy(t)
  init(db)
  const metadataOnly = init({
    exec: query => db.exec(query),
    prepare(query) {
      assert.doesNotMatch(query, /\battachments\b/i)
      return db.prepare(query)
    }
  })
  const stamp = metadataOnly.stamp(2, today)
  const row = metadataOnly.load(2, today)
  metadataOnly.save(2, today, {...row, done: []})
  const next = metadataOnly.load(2, today)
  metadataOnly.save(2, today, {...next, reply: 'Проверено'})
  assert.notEqual(metadataOnly.stamp(2, today), stamp)
  assert.deepEqual(metadataOnly.load(2, today).images, row.images)
})
