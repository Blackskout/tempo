'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { DatabaseSync, backup } = require('node:sqlite')
const { init } = require('./store.cjs')

// v1: magic, salt (16), nonce (12), ciphertext, authentication tag (16).
const magic = Buffer.from('TEMPOBK1')
const headerSize = magic.length + 16 + 12
const tagSize = 16
function cipherFor(header, passphrase, decrypt = false) {
  if (typeof passphrase !== 'string' || passphrase.trim().length < 16 || /[\r\n]/.test(passphrase))
    throw Error('Нужна одна строка пароля длиной от 16 символов')
  const salt = header.subarray(magic.length, magic.length + 16)
  const key = crypto.scryptSync(passphrase, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 128 * 1024 * 1024 })
  try {
    const make = decrypt ? crypto.createDecipheriv : crypto.createCipheriv
    return make('aes-256-gcm', key, header.subarray(-12), { authTagLength: tagSize }).setAAD(header)
  } finally { key.fill(0) }
}

async function staging(parent, fn) {
  const dir = fs.mkdtempSync(path.join(parent, '.tempo-backup-'))
  try { return await fn(path.join(dir, 'stage')) }
  finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

// Publish a closed, complete file. link fails if another writer already published it.
function publish(file, out) {
  const fd = fs.openSync(file, 'r+')
  try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  fs.linkSync(file, out)
}

function checkColumns(db, version) {
  const expected = {
    users: 'id login pass name coach tol' + (version === 1 ? ' disabled' : ''),
    sessions: 'key uid expires',
    invites: 'key coach expires',
    ...(version === 0 ? {daily: 'uid day data rev'} : {
      goals: 'uid day goal',
      workouts: 'uid day title exercises completed rev',
      nutrition: 'uid day nutrients report_goal note reply sent image_keys',
      attachments: 'uid day key jpeg'
    })
  }
  // accounts.cjs creates these two on first start. Existing tables must be usable.
  const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
  if (table.get('password_resets')) expected.password_resets = 'uid key expires'
  if (table.get('draft_scopes')) expected.draft_scopes = 'uid scope'
  if (table.get('identities')) expected.identities = 'uid provider subject'
  if (table.get('session_policy')) expected.session_policy = 'key yandex_only hard_expiry'
  if (table.get('coach_backup')) expected.coach_backup = 'uid digest'
  if (table.get('reply_activity')) expected.reply_activity = 'uid day answered'
  const columns = db.prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid')
  for (const [name, required] of Object.entries(expected)) {
    if (!table.get(name)) throw Error('Нет таблицы ТЕМП ' + name)
    const names = columns.all(name).map(row => row.name)
    // These INSERTs in accounts.cjs and app.cjs use positional VALUES.
    const positional = ['sessions', 'invites', 'draft_scopes'].includes(name)
    if (positional ? names.join(' ') !== required : required.split(' ').some(field => !names.includes(field)))
      throw Error('Несовместимые столбцы таблицы ТЕМП ' + name)
  }
}

function validateAndRevoke(file) {
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON')
    const check = () => {
      if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
          db.prepare('PRAGMA foreign_key_check').get()) throw Error('Ошибка целостности SQLite')
    }
    check()
    const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    const version = db.prepare('PRAGMA user_version').get().user_version
    if (version !== 0 && version !== 1) throw Error('Неизвестная версия базы ТЕМП')
    checkColumns(db, version)
    db.exec('BEGIN IMMEDIATE')
    for (const name of ['draft_scopes', 'password_resets', 'session_policy', 'sessions', 'invites', 'coach_backup']) {
      if (table.get(name)) db.exec('DELETE FROM ' + name)
    }
    db.exec('COMMIT')
    check()
    // Run the real startup path. Migrate v0 only on a second disposable file
    // inside staging, so a restored legacy database still has its original format.
    const probeFile = file + '.probe'
    if (version === 0) db.prepare('VACUUM INTO ?').run(probeFile)
    const probe = version === 0 ? new DatabaseSync(probeFile) : db
    try {
      probe.exec('PRAGMA trusted_schema=OFF')
      try { init(probe) } catch (cause) {
        throw Error('Проверка миграции базы ТЕМП не пройдена', {cause})
      }
      if (version === 0) checkColumns(probe, 1)
      if (probe.prepare(`SELECT 1 FROM nutrition n, json_each(n.image_keys) k
        LEFT JOIN attachments a ON a.uid=n.uid AND a.day=n.day AND a.key=k.value
        WHERE a.jpeg IS NULL LIMIT 1`).get()) throw Error('В отчёте отсутствует снимок')
    } finally { if (probe !== db) probe.close() }
  } finally { db.close() }
}

async function unpack(archive, target, passphrase) {
  const fd = fs.openSync(archive, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const header = Buffer.alloc(headerSize), tag = Buffer.alloc(tagSize)
    if (size <= headerSize + tagSize ||
        fs.readSync(fd, header, 0, headerSize, 0) !== headerSize ||
        !header.subarray(0, magic.length).equals(magic) ||
        fs.readSync(fd, tag, 0, tagSize, size - tagSize) !== tagSize)
      throw Error('Неверный формат копии ТЕМП')
    const decipher = cipherFor(header, passphrase, true).setAuthTag(tag)
    try {
      await pipeline(
        fs.createReadStream(archive, { fd, autoClose: false, start: headerSize, end: size - tagSize - 1 }),
        decipher, fs.createWriteStream(target, { flags: 'wx', mode: 0o600 })
      )
    } catch (e) {
      if (e.code) throw e
      throw Error('Неверный пароль или копия повреждена')
    }
  } finally { fs.closeSync(fd) }
  // No SQLite parsing or publication until GCM authentication succeeds.
  validateAndRevoke(target)
}

async function verify(archive, passphrase) {
  await staging(os.tmpdir(), file => unpack(archive, file, passphrase))
}

async function create(source, archive, passphrase) {
  const header = Buffer.concat([magic, crypto.randomBytes(28)])
  const cipher = cipherFor(header, passphrase)
  await staging(path.dirname(archive), async encrypted => {
    fs.writeFileSync(encrypted, header, { flag: 'wx', mode: 0o600 })
    await staging(os.tmpdir(), async snapshot => {
      const db = new DatabaseSync(path.resolve(source), { readOnly: true })
      try { await backup(db, snapshot) } finally { db.close() }
      await pipeline(fs.createReadStream(snapshot), cipher, fs.createWriteStream(encrypted, { flags: 'a' }))
      fs.appendFileSync(encrypted, cipher.getAuthTag())
    })
    await verify(encrypted, passphrase)
    publish(encrypted, archive)
  })
}

async function restore(archive, destination, passphrase) {
  await staging(path.dirname(destination), async file => {
    await unpack(archive, file, passphrase)
    for (const suffix of ['-wal', '-shm', '-journal']) {
      if (fs.existsSync(destination + suffix)) throw Error('Нужен новый путь без служебных файлов SQLite')
    }
    publish(file, destination)
  })
}

module.exports = { create, verify, restore }
if (require.main === module) {
  process.umask(0o077)
  const [action, ...args] = process.argv.slice(2)
  const op = Object.hasOwn(module.exports, action) && module.exports[action]
  if (!op || args.length !== op.length - 1 || process.stdin.isTTY) {
    console.error('node backup.cjs create БД КОПИЯ | verify КОПИЯ | restore КОПИЯ НОВАЯ_БД\nПароль передаётся строкой через stdin. См. OPERATIONS.md.')
    process.exitCode = 2
  } else {
    const passphrase = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '')
    op(...args, passphrase).then(() => console.log('ТЕМП · ' + action + ' · OK')).catch(e => {
      console.error(e.message)
      process.exitCode = 1
    })
  }
}
