const crypto = require('node:crypto')
function fail(message, codeStatus=400, failureCode) {
  throw Object.assign(new Error(message), {codeStatus,failureCode})
}
function text(value, max) {
  if (typeof value !== 'string' || value.length > max) fail('Проверь длину поля')
  return value.trim()
}
const hash = value => crypto.createHash('sha256').update(value).digest('hex')
const token = () => crypto.randomBytes(32).toString('hex')
const day = () => new Date(Date.now()+10800000).toISOString().slice(0,10)
function dateKey(value, latest=day()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value < '2020-01-01' || value > latest || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0,10) !== value) fail('Проверь дату')
  return value
}
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
module.exports = {fail,text,hash,token,day,dateKey,transaction}
