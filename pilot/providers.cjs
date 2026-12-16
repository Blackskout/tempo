'use strict'
const {createHash} = require('node:crypto')
const {createRemoteJWKSet, customFetch, jwtVerify} = require('jose')

const telegramIssuer = 'https://oauth.telegram.org'
const yandexIssuer = 'https://oauth.yandex.ru'
const text = value => typeof value === 'string' && value.trim().length > 0

function createProvider(name, config, dependencies = {}) {
  const telegram = name === 'telegram'
  if (!telegram && name !== 'yandex') throw Error('Неизвестный провайдер входа')
  const {clientId, clientSecret} = config || {}
  if (!text(clientId) || !text(clientSecret) || /[:\s]/.test(clientId))
    throw Error('Проверь настройки входа')

  const request = dependencies.fetch ?? globalThis.fetch
  const issuer = telegram ? telegramIssuer : yandexIssuer
  const keys = telegram && createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer), {
    [customFetch]: request, timeoutDuration: 8000
  })

  function checkFlow({redirect, verifier, nonce}) {
    if (!text(redirect) || !text(verifier) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
        (telegram && !text(nonce))) throw Error('Неверные параметры входа')
  }

  function authorize(flow) {
    checkFlow(flow)
    const {redirect, state, verifier, nonce} = flow
    if (!text(state)) throw Error('Отсутствует состояние входа')
    const url = new URL(telegram ? '/auth' : '/authorize', issuer)
    url.search = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: redirect, state,
      scope: telegram ? 'openid' : 'login:info',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256'
    })
    if (telegram) url.searchParams.set('nonce', nonce)
    return url.href
  }

  async function json(url, options) {
    const res = await request(url, {...options, redirect: 'error', signal: AbortSignal.timeout(8000)})
    if (!res.ok) throw Error()
    const value = await res.json()
    if (!value || value.error) throw Error()
    return value
  }

  async function exchange(flow) {
    checkFlow(flow)
    const {redirect, code, verifier, nonce} = flow
    if (!text(code)) throw Error('Отсутствует код входа')
    try {
      const body = new URLSearchParams({
        grant_type: 'authorization_code', code, code_verifier: verifier
      })
      if (telegram) {
        body.set('client_id', clientId)
        body.set('redirect_uri', redirect)
      }
      const tokens = await json(issuer + '/token', {
        method: 'POST', body,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64')
        }
      })
      if (telegram) {
        if (!text(tokens.id_token)) throw Error()
        const {payload} = await jwtVerify(tokens.id_token, keys, {
          algorithms: ['RS256'], issuer, audience: clientId, requiredClaims: ['exp', 'sub', 'nonce']
        })
        if (payload.nonce !== nonce || payload.aud !== clientId ||
            (payload.azp !== undefined && payload.azp !== clientId) ||
            !text(payload.sub) || !/^[!-~]{1,255}$/.test(payload.sub)) throw Error()
        return payload.sub
      }
      if (!text(tokens.access_token)) throw Error()
      const profile = await json('https://login.yandex.ru/info?format=json', {
        method: 'GET', headers: {Authorization: 'OAuth ' + tokens.access_token}
      })
      if (profile.client_id !== clientId || !text(profile.id) || !/^[0-9]{1,255}$/.test(profile.id))
        throw Error()
      return profile.id
    } catch {
      // Provider replies and transport errors may contain credentials or personal data.
      throw Error('Не удалось подтвердить вход')
    }
  }

  return {authorize, exchange}
}

module.exports = {createProvider}
