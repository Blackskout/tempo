'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const net = require('node:net')
const {once} = require('node:events')
const {spawn} = require('node:child_process')
const {setTimeout: delay} = require('node:timers/promises')
const {DatabaseSync} = require('node:sqlite')
const {init} = require('./store.cjs')
const {day, hash, token} = require('./common.cjs')

const clients = 50, rounds = 30, imageBytes = 128 * 1024
const host = '127.0.0.1'

async function unusedPort() {
  const listener = net.createServer().listen(0, host)
  await once(listener, 'listening')
  const {port} = listener.address()
  listener.close()
  await once(listener, 'close')
  return port
}

function seed(directory, sid, date) {
  const db = new DatabaseSync(path.join(directory, 'pilot.db'))
  try {
    const store = init(db)
    const user = db.prepare("INSERT INTO users(id,name,coach,pass) VALUES(?,?,?,'fixture')")
    user.run(1, 'Тренер', null)
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(sid), 1, Date.now() + 600000)
    // Opaque payloads stand in for photos. This benchmark never decodes an image.
    const images = Array.from({length: 4}, (_, i) =>
      'data:image/jpeg;base64,' + Buffer.alloc(imageBytes, i + 1).toString('base64'))
    for (let id = 2; id <= clients + 1; id++) {
      user.run(id, 'Клиент ' + id, 1)
      store.save(id, date, {
        ...store.load(id, date), title: 'Тренировка', ex: ['Разминка', 'Приседания', 'Выпады'],
        done: [0, 1], values: [2280, 145, 78, 250], note: 'Тестовый отчёт', sent: Date.now(), images
      })
    }
    const sizes = db.prepare('SELECT count(*) n, sum(length(jpeg)) bytes FROM attachments').get()
    assert.equal(sizes.n, clients * 4)
    assert.equal(sizes.bytes, sizes.n * imageBytes)
    return sizes
  } finally { db.close() }
}

async function start(t, directory, port) {
  const url = 'http://' + host + ':' + port
  const child = spawn(process.execPath, [path.join(__dirname, 'app.cjs'), directory, String(port)], {
    stdio: ['ignore', 'ignore', 'inherit']
  })
  const closed = once(child, 'close')
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await closed
  })
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null || child.signalCode !== null) throw Error('Тестовый сервер завершился')
    try {
      const res = await fetch(url + '/favicon.ico', {signal: AbortSignal.timeout(1000)})
      await res.arrayBuffer()
      if (res.ok) return url
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED') throw error
    }
    await delay(50)
  }
  throw Error('Тестовый сервер не ответил')
}

function summary(samples) {
  const times = samples.map(r => r.ms).sort((a, b) => a - b)
  const bytes = samples.map(r => r.bytes)
  const percentile = n => Number(times[Math.ceil(n * times.length) - 1].toFixed(2))
  return {bytes: [Math.min(...bytes), Math.max(...bytes)], medianMs: percentile(0.5), p95Ms: percentile(0.95)}
}

test('50 clients: full state, unchanged 204 and one changed report', async t => {
  const port = await unusedPort()
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tempo-load-'))
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}))
  const sid = token(), date = day()
  const attachments = seed(directory, sid, date)
  const origin = await start(t, directory, port)
  const cookie = 'tempo=' + sid
  const samples = {full: [], unchanged: [], delta: [], save: []}
  async function request(type, stamp, body) {
    const headers = {cookie, 'Accept-Encoding': 'identity'}
    if (stamp) Object.assign(headers, {'X-Version': stamp, 'X-Tempo-Delta': '1'})
    if (body) Object.assign(headers, {origin, 'Content-Type': 'application/json'})
    const startTime = performance.now()
    const res = await fetch(origin + (body ? '/save' : '/state'), {
      headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body), signal: AbortSignal.timeout(5000)
    })
    const data = await res.arrayBuffer()
    const ms = performance.now() - startTime
    samples[type].push({ms, bytes: data.byteLength})
    assert.equal(res.status, type === 'unchanged' ? 204 : 200)
    if (res.status === 204) {
      assert.equal(data.byteLength, 0)
      return
    }
    const text = Buffer.from(data).toString()
    assert.ok(!text.includes('data:image/'))
    return JSON.parse(text)
  }

  for (let i = 0; i < rounds; i++) {
    const full = await request('full')
    assert.equal(full.rows.length, clients)
    assert.ok(full.stamp)
    assert.ok(full.rows.every(r => r.images.length === 4 && r.images.every(url => url.startsWith('/image/'))))
    await request('unchanged', full.stamp)
    const {id, rev} = full.rows[i % clients]
    const reply = 'Проверено ' + i
    await request('save', null, {action: 'reply', day: date, id, rev, reply})
    const delta = await request('delta', full.stamp)
    assert.equal(delta.delta, true)
    assert.notEqual(delta.stamp, full.stamp)
    assert.deepEqual(delta.ids, full.rows.map(row => row.id))
    assert.equal(delta.rows.length, 1)
    assert.equal(delta.rows[0].id, id)
    assert.equal(delta.rows[0].rev, rev + 1)
    assert.equal(delta.rows[0].reply, reply)
    assert.ok(samples.delta[i].bytes < samples.full[i].bytes)
  }
  t.diagnostic(JSON.stringify({clients, rounds, attachments,
    ...Object.fromEntries(Object.entries(samples).map(([name, data]) => [name, summary(data)]))
  }))
})
