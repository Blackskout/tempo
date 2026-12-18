'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { day, token, transaction } = require('../common.cjs')

process.umask(0o077)
const privateDir = path.resolve(__dirname, '../../.pilot-private')
fs.mkdirSync(privateDir, { recursive: true, mode: 0o700 })
const root = fs.mkdtempSync(path.join(privateDir, 'showcase-'))
const db = new DatabaseSync(path.join(root, 'roles.sqlite'))

const today = day()
const dateAt = offset => new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10)
const images = ['01', '02'].map(id =>
  'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, 'food-' + id + '.jpg'), 'base64')
)

const training = {
  full: ['Всё тело', ['Жим гантелей · 3 × 10', 'Тяга верхнего блока · 3 × 12', 'Жим ногами · 3 × 12']],
  legs: ['Ноги', ['Присед с гантелью · 3 × 10', 'Румынская тяга · 3 × 10', 'Сгибание ног · 3 × 12']],
  upper: ['Верх тела', ['Жим гантелей · 3 × 10', 'Тяга гантели · 3 × 12', 'Подъём гантелей в стороны · 3 × 15']]
}

const clients = [
  {name:'Саша', workout:'full', goal:[2300,150,72,263], done:[]},
  {name:'Лера М.', workout:'upper', goal:[1900,120,62,216], done:[0,1,2], values:[1870,122,61,208], reply:'Отлично, держим этот режим.'},
  {name:'Антон К.', workout:'legs', goal:[2400,160,80,260], done:[0,1,2], values:[2720,168,104,278], note:'Вечером ужинал в кафе.'},
  {name:'Марина Д.', workout:'full', goal:[1850,120,62,203], done:[0], values:[1810,76,62,237], note:'Обед был на ходу, не успела поесть как обычно.'},
  {name:'Илья П.', workout:'legs', goal:[2500,160,82,281], done:[0,1]},
  {name:'Олег С.', workout:'upper', goal:[2200,140,72,248], values:[null,null,null,null], images:[images[0]], note:'Приложил дневник, итог посчитаю вечером.'},
  {name:'Настя Б.', rest:true, required:false, goal:[1900,120,60,220]},
  {name:'Миша Л.', rest:true, required:true, goal:[2300,150,72,263], values:[2295,151,71,263], note:'Сегодня выходной от зала.'},
  {name:'Даша Н.', workout:'full', goal:[2100,135,65,244], values:[2070,136,66,233]},
  {name:'Кирилл В.', workout:'upper', goal:[2500,165,83,273], done:[0,1,2], values:[2520,163,85,276], reply:'Отчёт посмотрел, отлично.'},
  {name:'Аня Р.', goal:[1950,125,65,216]},
  {name:'Павел Т.', workout:'legs', goal:[2400,155,78,270], done:[0]}
]

try {
  require('../demo.cjs').prepare(db)
  const store = require('../store.cjs').init(db)
  const { enrol } = require('../reporting.cjs')
  const insert = db.prepare('INSERT INTO users(name,coach) VALUES(?,?)')
  const role = db.prepare('INSERT INTO demo_roles VALUES(?,?,?)')
  let coach, sasha
  transaction(db, () => {
    coach = insert.run('Костя', null).lastInsertRowid
    role.run('coach', coach, token())
    for (const [index, client] of clients.entries()) {
      client.id = insert.run(client.name, coach).lastInsertRowid
      enrol(db, client.id)
      if (index === 0) {
        sasha = client.id
        role.run('client', sasha, token())
        db.prepare('UPDATE enrolment SET since=? WHERE uid=?').run(dateAt(-7), sasha)
      }
    }
  })

  for (const c of clients) {
    const [title, ex] = c.rest ? ['День отдыха', []] : training[c.workout] ?? ['', []]
    store.save(c.id, today, {
      ...store.load(c.id,today), title, ex, goal:c.goal, done:c.done ?? [],
      rest:c.rest, required:c.required, values:c.values ?? null, note:c.note ?? '',
      reply:c.reply ?? '', sent:c.values ? Date.now() : 0, images:c.images ?? []
    })
  }
  for (const [offset, kind] of [[2,'upper'],[4,'legs'],[7,'full']]) {
    const date = dateAt(offset)
    const [title, ex] = training[kind]
    store.save(sasha, date, {...store.load(sasha,date),title,ex})
  }

  const yesterday = dateAt(-1)
  const original = {
    ...store.load(sasha,yesterday), goal:clients[0].goal,
    values:[2200,140,68,257], note:'Отправил дневник.', reply:'Добавь, пожалуйста, перекус после зала.',
    sent:Date.now()-86400000, images:[images[0]]
  }
  store.save(sasha,yesterday,original)
  const previous = store.load(sasha,yesterday)
  store.save(sasha,yesterday,{
    ...previous, values:[2320,148,72,270], images, note:'Добавил перекус и второй снимок.',
    sent:Date.now()-300000, reply:'', archive:{
      values:original.values,note:original.note,reply:original.reply,sent:original.sent
    }
  })
} finally {
  db.close()
}
console.log(root)
