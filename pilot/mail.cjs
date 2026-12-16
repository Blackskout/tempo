'use strict'
const nodemailer = require('nodemailer')
const { fail } = require('./common.cjs')

function dnsName(value) {
  return typeof value === 'string' && value.length <= 253 &&
    value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
}

// Accept a single plain ASCII mailbox. No display names, lists or header syntax.
function normalizeEmail(value) {
  if (typeof value !== 'string' || /[^\x20-\x7e]/.test(value)) fail('Проверь адрес почты')
  const email = value.trim().toLowerCase()
  const [local, domain, extra] = email.split('@')
  if (email.length > 254 || local.length > 64 || extra !== undefined ||
      !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*$/.test(local) ||
      !dnsName(domain) || !/\.(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(domain))
    fail('Проверь адрес почты')
  return email
}

function createMailer(config = {}) {
  const { host, user, pass } = config
  const port = typeof config.port === 'string' && /^\d{1,5}$/.test(config.port)
    ? Number(config.port) : config.port
  if (!dnsName(host) || /^[\d.]+$/.test(host) ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      typeof user !== 'string' || !user.trim() || typeof pass !== 'string' || !pass.trim())
    throw Error('Проверь настройки SMTP')
  const from = normalizeEmail(config.from)
  const secure = port === 465
  const transport = nodemailer.createTransport({
    host, port, secure, requireTLS: !secure,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true, servername: host },
    auth: { user, pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false
  })
  return async function sendCode({ email, code, purpose }) {
    const to = normalizeEmail(email)
    if (typeof code !== 'string' || !/^[0-9]{8}$/.test(code)) throw Error('Нужен код из восьми цифр')
    if (purpose !== 'verify' && purpose !== 'reset') throw Error('Неизвестное назначение кода')
    const verify = purpose === 'verify'
    const subject = verify ? 'ТЕМП · Подтверждение почты' : 'ТЕМП · Сброс пароля'
    const text = [
      verify ? 'Чтобы подтвердить адрес почты, введи этот код в ТЕМП.'
        : 'Чтобы сбросить пароль, введи этот код в ТЕМП.',
      code,
      'Одноразовый код действует 15 минут. Никому его не сообщай.',
      'Если ты не запрашивал этот код, просто проигнорируй письмо.'
    ].join('\n\n')
    try {
      const result = await transport.sendMail({ from, to, subject, text })
      if (result.accepted?.length !== 1 || result.accepted[0] !== to) throw Error()
    } catch {
      // SMTP errors may contain account names, addresses or server responses.
      throw Error('Не удалось отправить письмо. Попробуй позже.')
    }
  }
}

module.exports = { createMailer, normalizeEmail }
