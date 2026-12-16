'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const nodemailer = require('nodemailer')
const { createMailer, normalizeEmail } = require('./mail.cjs')

const config = {
  host: 'smtp.example.test', port: 465, user: 'test-user', pass: 'test-password',
  from: 'Tempo@Example.test'
}
const message = { email: 'Anna+gym@Example.test', code: '00123456', purpose: 'verify' }

function fakeTransport(t, send) {
  const options = [], messages = []
  t.mock.method(nodemailer, 'createTransport', settings => {
    options.push(settings)
    return {
      async sendMail(mail) {
        messages.push(mail)
        return send ? send(mail) : { accepted: [mail.to] }
      }
    }
  })
  return { options, messages }
}

test('Адрес приводится к нижнему регистру и не может быть списком или заголовком', () => {
  assert.equal(normalizeEmail('  M.A+Gym@Sub-Domain.Example.test '), 'm.a+gym@sub-domain.example.test')
  for (const address of [
    null, undefined, [], {}, 1, '', 'none', 'no@', '@domain.test', 'a@b@c.test',
    '.a@a.test', 'a.@a.test', 'a..b@a.test', 'a@a..test', 'a@-a.test', 'a@a-.test',
    'Name <a@b.test>', 'a@b.test,b@a.test', 'a@b.test; b@a.test',
    'a@b.test\r\nBcc: other@b.test', 'a@b.test\n', 'a@b.test\0', 'a b@b.test',
    'a@127.0.0.1', 'a@localhost', 'а@b.test', 'a'.repeat(65) + '@b.test',
    'a@' + 'b'.repeat(64) + '.test', 'a@' + 'b.'.repeat(126) + 'test'
  ]) assert.throws(() => normalizeEmail(address), { codeStatus: 400 })
})

test('Оба письма адресованы одному человеку и сохраняют ведущие нули', async t => {
  const { options, messages } = fakeTransport(t)
  const send = createMailer(config)
  await send(message)
  await send({ ...message, purpose: 'reset' })
  assert.equal(options.length, 1)
  assert.equal(messages.length, 2)
  assert.match(messages[0].subject, /Подтверждение почты/)
  assert.match(messages[1].subject, /Сброс пароля/)
  for (const mail of messages) {
    assert.deepEqual(Object.keys(mail).sort(), ['from', 'subject', 'text', 'to'])
    assert.equal(mail.from, 'tempo@example.test')
    assert.equal(mail.to, 'anna+gym@example.test')
    assert.ok(!mail.subject.includes(message.code))
    assert.equal(mail.text.split(message.code).length, 2)
    assert.match(mail.text, /Одноразовый код действует 15 минут/)
    assert.doesNotMatch(mail.text, /test-password/)
  }
})

test('Для 465 используется TLS, на остальных портах STARTTLS обязателен', t => {
  const { options } = fakeTransport(t)
  for (const port of ['465', 587, 2525]) {
    createMailer({ ...config, port })
    const cfg = options.at(-1)
    assert.equal(cfg.port, Number(port))
    assert.equal(cfg.secure, Number(port) === 465)
    assert.equal(cfg.requireTLS, Number(port) !== 465)
    assert.equal(cfg.tls.rejectUnauthorized, true)
    assert.equal(cfg.tls.servername, config.host)
    assert.equal(cfg.tls.minVersion, 'TLSv1.2')
    assert.deepEqual(cfg.auth, { user: config.user, pass: config.pass })
    assert.equal(cfg.debug, false)
    assert.equal(cfg.logger, false)
  }
})

test('Плохие параметры и коды не передаются в SMTP', async t => {
  const { options, messages } = fakeTransport(t)
  for (const bad of [
    { host: 'smtp://example.test' }, { host: '127.0.0.1' }, { user: '' }, { pass: '' },
    { from: 'x@a.test,y@b.test' }, { port: 0 }, { port: 65536 }, { port: '587x' }
  ]) assert.throws(() => createMailer({ ...config, ...bad }))
  assert.equal(options.length, 0)
  const send = createMailer(config)
  for (const bad of [
    { email: 'a@a.test,b@b.test' }, { email: ['a@a.test'] }, { purpose: 'other' },
    { code: '1234567' }, { code: '012345678' }, { code: 12345678 }, { code: 'a1234567' }
  ]) await assert.rejects(send({ ...message, ...bad }))
  assert.equal(messages.length, 0)
})

test('Отказ сервера и ошибка отправки не раскрывают код и настройки', async t => {
  let tries = 0
  fakeTransport(t, () => {
    if (!tries++) return { accepted: [], rejected: [message.email] }
    throw Error(config.pass + ' ' + message.code + ' ' + message.email)
  })
  const send = createMailer(config)
  for (let i = 0; i < 2; i++) {
    await assert.rejects(send(message), { message: 'Не удалось отправить письмо. Попробуй позже.' })
  }
})
