const {DatabaseSync} = require('node:sqlite')
const {hash, token, transaction} = require('./common.cjs')
const fs = require('node:fs')
function issue(db, login) {
  return transaction(db, () => {
    const user = db.prepare('SELECT id FROM users WHERE login=? AND disabled=0').get(login.toLowerCase())
    if (!user) throw Error('Нет активного аккаунта с таким логином')
    const key = token()
    db.prepare('INSERT OR REPLACE INTO password_resets(uid,key,expires) VALUES (?,?,?)')
      .run(user.id, hash(key), Date.now()+900000)
    return key
  })
}
if (require.main === module) {
  process.umask(0o077)
  const [file,login] = process.argv.slice(2)
  if (!file || !login || !fs.existsSync(file) || !process.stdout.isTTY)
    throw Error('Запусти локально в Терминале: node recovery.cjs путь-к-базе логин')
  const db = new DatabaseSync(file)
  try {
    console.log('Одноразовый код на 15 минут. Передай только владельцу аккаунта после проверки личности.')
    console.log(issue(db, login))
  } finally { db.close() }
}
module.exports={issue}
