'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { spawnSync } = require('node:child_process')
const { create, verify, restore } = require('./backup.cjs')
const { init } = require('./store.cjs')

test('Снимок живой БД, полная проверка и безопасное восстановление', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempo-test-backup-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = name => path.join(dir, name)
  const src = file('pilot.db'), arc = file('snapshot.tempo'), dest = file('new.db')
  const password = 'Synthetic test passphrase #1'
  const db = new DatabaseSync(src)
  const legacyReport = JSON.stringify({
    title: 'План', ex: ['Разминка'], done: [], goal: [1800, 100, 70, 180],
    note: 'private synthetic report', sent: 123, values: [1730, 100, 65, 182], reply: '', images: []
  })
  try {
    db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE users(id INTEGER PRIMARY KEY, login TEXT UNIQUE, pass TEXT, name TEXT, coach INTEGER, tol INTEGER DEFAULT 10);
      CREATE TABLE daily(uid INTEGER, day TEXT, data TEXT, rev INTEGER, PRIMARY KEY(uid,day));
      CREATE TABLE sessions(key TEXT PRIMARY KEY, uid INTEGER, expires INTEGER);
      CREATE TABLE invites(key TEXT PRIMARY KEY, coach INTEGER, expires INTEGER);
      CREATE TABLE password_resets(uid INTEGER PRIMARY KEY, key TEXT UNIQUE, expires INTEGER);
      INSERT INTO users VALUES (1, 'sample', 'synthetic', 'Тренер', NULL, 10), (2, 'client', 'synthetic', 'Клиент', 1, 10);
      INSERT INTO sessions VALUES ('fake-session', 2, 1);
      CREATE TABLE session_policy(key TEXT PRIMARY KEY REFERENCES sessions(key), yandex_only INTEGER, hard_expiry INTEGER);
      INSERT INTO session_policy VALUES ('fake-session', 1, 1);
      CREATE TABLE coach_backup(uid INTEGER PRIMARY KEY, digest TEXT UNIQUE);
      INSERT INTO coach_backup VALUES (1,'fake-digest');
      INSERT INTO invites VALUES ('fake-invite', 1, 1);
      INSERT INTO password_resets VALUES (2, 'fake-reset', 1);
    `)
    db.prepare('INSERT INTO daily VALUES (?,?,?,?)').run(2, '2026-01-01', legacyReport, 42)
    await create(src, arc, password)
    const bytes = fs.readFileSync(arc)
    assert.equal(bytes.includes(Buffer.from('private synthetic report')), false)
    assert.equal(fs.statSync(arc).mode & 0o077, 0)
    await verify(arc, password)
    await assert.rejects(restore(arc, dest, password + 'typo'), /пароль|повреждена/)
    assert.equal(fs.existsSync(dest), false)
    const damaged = file('damaged.tempo')
    const copy = Buffer.from(bytes)
    copy[Math.floor(copy.length / 2)] ^= 1
    fs.writeFileSync(damaged, copy)
    await assert.rejects(restore(damaged, dest, password), /пароль|повреждена/)
    assert.equal(fs.existsSync(dest), false)
    fs.writeFileSync(damaged, bytes.subarray(0, 20))
    await assert.rejects(verify(damaged, password), /формат/)
    await assert.rejects(create(src, arc, password), { code: 'EEXIST' })
    assert.deepEqual(fs.readFileSync(arc), bytes)
    await assert.rejects(restore(arc, src, password), /служебных|EEXIST/)
    const cli = spawnSync(process.execPath, [path.join(__dirname, 'backup.cjs'), 'restore', arc, dest],
      { input: password + '\n', encoding: 'utf8' })
    assert.equal(cli.status, 0, cli.stderr)
    assert.equal(fs.statSync(dest).mode & 0o077, 0)
    await assert.rejects(restore(arc, dest, password), { code: 'EEXIST' })
    const restored = new DatabaseSync(dest, { readOnly: true })
    try {
      assert.equal(restored.prepare('SELECT login FROM users WHERE id=1').get().login, 'sample')
      assert.equal(restored.prepare('PRAGMA user_version').get().user_version, 0)
      assert.equal(restored.prepare('SELECT data FROM daily WHERE rev=42').get().data, legacyReport)
      for (const table of ['sessions', 'invites', 'password_resets', 'session_policy', 'coach_backup']) {
        assert.equal(restored.prepare('SELECT 1 FROM ' + table).get(), undefined)
        assert.ok(db.prepare('SELECT 1 FROM ' + table).get())
      }
    } finally { restored.close() }
    const migrated = new DatabaseSync(dest)
    try {
      const row = init(migrated).load(2, '2026-01-01')
      assert.equal(row.note, 'private synthetic report')
      assert.equal(row.rev, 42)
    } finally { migrated.close() }
    db.exec('DROP TABLE password_resets')
    await create(src, file('legacy.tempo'), password)
    await assert.rejects(create(src, file('short.tempo'), 'short'), /16/)
    await assert.rejects(create(file('missing.db'), file('bad.tempo'), password))
    assert.equal(fs.existsSync(file('missing.db')), false)
    db.exec("UPDATE daily SET data='{'")
    await assert.rejects(create(src, file('invalid-report.tempo'), password), /миграц/)
    assert.equal(fs.existsSync(file('invalid-report.tempo')), false)
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0)
    db.exec('ALTER TABLE sessions DROP COLUMN uid')
    await assert.rejects(create(src, file('invalid-session.tempo'), password), /sessions/)
    db.exec('DROP TABLE users')
    await assert.rejects(create(src, file('bad.tempo'), password), /users/)
    assert.equal(fs.existsSync(file('bad.tempo')), false)
    assert.equal(fs.readdirSync(dir).some(x => x.startsWith('.tempo-backup-')), false)
  } finally { db.close() }
})

test('Схема v1, цели, тренировка, отчёт, снимок и отзыв ключей черновиков', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempo-test-v1-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const src = path.join(dir,'pilot.db'), arc = path.join(dir,'v1.tempo'), dest = path.join(dir,'restored.db')
  const password = 'Synthetic test passphrase #2'
  const day = '2026-02-02'
  const jpeg = Buffer.from([255, 216, 255, 217])
  const db = new DatabaseSync(src)
  try {
    const store = init(db)
    db.exec(`
      INSERT INTO users (id,login,pass,name,coach) VALUES
        (1,'coach','sample','Coach',NULL), (2,'client','sample','Client',1);
      CREATE TABLE IF NOT EXISTS draft_scopes(uid INTEGER PRIMARY KEY REFERENCES users(id), scope TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS password_resets(uid INTEGER PRIMARY KEY REFERENCES users(id), key TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
      INSERT INTO sessions VALUES ('fake', 2, 1);
      INSERT INTO invites VALUES ('fake', 1, 1);
      INSERT INTO draft_scopes VALUES (2,'fake');
      INSERT INTO password_resets VALUES (2,'fake',1);
    `)
    store.save(2, day, {
      rev: 0, title: 'Training', ex: ['Test'], done: [0], goal: [1800, 100, 70, 180],
      values: [1800, 90, 60, 170], sent: 123, note: 'fixture', reply: 'answer',
      images: ['data:image/jpeg;base64,' + jpeg.toString('base64')]
    })
    await create(src, arc, password)
    await restore(arc, dest, password)
    const result = new DatabaseSync(dest)
    try {
      assert.equal(result.prepare('PRAGMA user_version').get().user_version, 1)
      const loaded = init(result)
      const row = loaded.load(2, day)
      assert.deepEqual(row, store.load(2, day))
      assert.deepEqual(loaded.image(2, day, row.images[0].split('/').pop()), jpeg)
      for (const table of ['draft_scopes', 'password_resets', 'invites', 'sessions']) {
        assert.equal(result.prepare('SELECT 1 FROM ' + table).get(), undefined)
        assert.ok(db.prepare('SELECT 1 FROM ' + table).get())
      }
    } finally { result.close() }
    db.exec('DELETE FROM attachments')
    await assert.rejects(create(src, path.join(dir, 'missing.tempo'), password), /снимок/)
  } finally { db.close() }
})

test('Отклоняет несовместимые версии, неполные схемы и перестановку полей с позиционной вставкой', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempo-schema-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  const src = path.join(dir, 'pilot.db'), arc = path.join(dir, 'invalid.tempo')
  const db = new DatabaseSync(src)
  try {
    init(db)
    const reject = async (change, message) => {
      db.exec(change)
      await assert.rejects(create(src, arc, 'Synthetic test passphrase #3'), message)
      assert.equal(fs.existsSync(arc), false)
    }
    await reject('PRAGMA user_version=9', /версия/)
    await reject('PRAGMA user_version=1; CREATE TABLE password_resets(uid INTEGER, key TEXT)', /password_resets/)
    await reject('DROP TABLE password_resets; DROP TABLE invites; CREATE TABLE invites(key TEXT, expires INTEGER, coach INTEGER)', /invites/)
    await reject('DROP TABLE invites; CREATE TABLE invites(key TEXT, coach INTEGER, expires INTEGER); ALTER TABLE users DROP COLUMN disabled', /users/)
  } finally { db.close() }
})
