'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {generateKeyPairSync, sign} = require('node:crypto')
const {createProvider} = require('./providers.cjs')

const config = {clientId: '123456789', clientSecret: 'synthetic-only'}
const flow = {
  redirect: 'https://app.example/callback', code: 'code+123', state: 'test-state', nonce: 'test-nonce',
  verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
}
const telegram = 'https://oauth.telegram.org'
const yandex = 'https://oauth.yandex.ru'
const jwks = telegram + '/.well-known/jwks.json'
const info = 'https://login.yandex.ru/info?format=json'
const basic = 'Basic ' + Buffer.from(config.clientId + ':' + config.clientSecret).toString('base64')
const id = '1234123412341234123'
const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048})
const keySet = {keys: [{...publicKey.export({format: 'jwk'}), kid: 'sample', use: 'sig', alg: 'RS256'}]}
const claims = {
  sub: id, iss: telegram, aud: config.clientId, nonce: flow.nonce,
  exp: Math.floor(Date.now() / 1000) + 600, preferred_username: 'different'
}
function jwt(changes = {}, alg = 'RS256') {
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const input = encode({alg, kid: 'sample'}) + '.' + encode({...claims, ...changes})
  const signature = sign(alg === 'RS512' ? 'sha512' : 'sha256', Buffer.from(input), privateKey)
  return input + '.' + signature.toString('base64url')
}

function provider(name, responses) {
  const calls = []
  const api = createProvider(name, config, {
    async fetch(url, options) {
      calls.push({url: String(url), ...options})
      const body = responses[String(url)]
      if (body === undefined) throw Error('Нет тестового ответа')
      return body instanceof Response ? body : Response.json(body)
    }
  })
  return {...api, calls}
}

for (const name of ['telegram', 'yandex']) {
  test(name + ': минимальный scope, state и контрольный пример PKCE S256 из RFC 7636', () => {
    const api = provider(name, {})
    const url = new URL(api.authorize(flow))
    assert.equal(url.origin + url.pathname, name === 'telegram' ? telegram + '/auth' : yandex + '/authorize')
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      response_type: 'code', client_id: config.clientId, redirect_uri: flow.redirect,
      state: flow.state, scope: name === 'telegram' ? 'openid' : 'login:info',
      code_challenge_method: 'S256', code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      ...(name === 'telegram' ? {nonce: flow.nonce} : {})
    })
    assert.throws(() => api.authorize({...flow, state: ''}))
    assert.throws(() => api.authorize({...flow, verifier: 'short'}))
    assert.equal(api.calls.length, 0)
  })
}

function checkTokenRequest(call, origin) {
  assert.equal(call.url, origin + '/token')
  assert.equal(call.method, 'POST')
  assert.equal(call.redirect, 'error')
  assert.ok(call.signal)
  assert.equal(call.headers.Authorization, basic)
  assert.equal(call.headers['Content-Type'], 'application/x-www-form-urlencoded')
  assert.deepEqual(Object.fromEntries(call.body), {
    grant_type: 'authorization_code', code: flow.code, code_verifier: flow.verifier,
    ...(origin === telegram ? {client_id: config.clientId, redirect_uri: flow.redirect} : {})
  })
}

test('Telegram проверяет JWT по ключу из JWKS, возвращает строковый sub и кеширует ключи', async () => {
  const api = provider('telegram', {[telegram + '/token']: {id_token: jwt()}, [jwks]: keySet})
  assert.equal(await api.exchange(flow), id)
  checkTokenRequest(api.calls[0], telegram)
  assert.equal(api.calls[1].url, jwks)
  assert.equal(await api.exchange({...flow, code: 'second-code'}), id)
  assert.equal(api.calls.filter(req => req.url === jwks).length, 1)
  assert.throws(() => api.authorize({...flow, nonce: ''}))
})

test('Telegram отклоняет неверную подпись, алгоритм, получателя, издателя и неполные claims', async () => {
  const valid = jwt()
  const parts = valid.split('.')
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1)
  const invalid = [
    parts.join('.'), jwt({}, 'RS512'), jwt({iss: 'https://other.example'}),
    jwt({aud: 'other'}), jwt({aud: [config.clientId, 'other']}), jwt({azp: 'other'}),
    jwt({exp: 1}), jwt({exp: undefined}), jwt({nonce: 'other'}), jwt({nonce: undefined}),
    jwt({sub: ''}), jwt({sub: 23}), jwt({sub: undefined})
  ]
  for (const id_token of invalid) {
    const api = provider('telegram', {[telegram + '/token']: {id_token}, [jwks]: keySet})
    await assert.rejects(api.exchange(flow), /Не удалось подтвердить вход/)
  }
})

test('Яндекс проверяет client_id и возвращает id, не логин или адрес почты', async () => {
  const api = provider('yandex', {
    [yandex + '/token']: {access_token: 'synthetic-token'},
    [info]: {client_id: config.clientId, id, login: 'test-user', default_email: 'user@example.org'}
  })
  assert.equal(await api.exchange(flow), id)
  checkTokenRequest(api.calls[0], yandex)
  assert.equal(api.calls[1].url, info)
  assert.equal(api.calls[1].headers.Authorization, 'OAuth synthetic-token')
  assert.equal(api.calls[1].redirect, 'error')
  assert.equal(api.calls.length, 2)
})

test('Яндекс отклоняет неполный профиль, иной client_id и ошибку обмена', async () => {
  for (const profile of [{id}, {id, client_id: 'other'}, {client_id: config.clientId},
    {client_id: config.clientId, id: 100}, {client_id: config.clientId, id: ''}]) {
    const api = provider('yandex', {[yandex + '/token']: {access_token: 'test'}, [info]: profile})
    await assert.rejects(api.exchange(flow))
  }
  const api = provider('yandex', {
    [yandex + '/token']: Response.json({error: 'synthetic secret'}, {status: 400})
  })
  await assert.rejects(api.exchange(flow), {message: 'Не удалось подтвердить вход'})
  assert.equal(api.calls.length, 1)
})
