const https = require('node:https')
const { fail, required } = require('./validation')

function exchangeCode(endpoint) {
  return new Promise((resolve, reject) => {
    const request = https.get(endpoint, (response) => {
      if (response.statusCode !== 200) {
        response.resume()
        reject(new Error('Unexpected login response'))
        return
      }
      response.setEncoding('utf8')
      let body = ''
      response.on('data', (chunk) => {
        body += chunk
        if (body.length > 8192) request.destroy(new Error('Login response too large'))
      })
      response.on('end', () => {
        try { resolve(JSON.parse(body)) }
        catch (error) { reject(error) }
      })
      response.on('error', reject)
    })
    request.on('error', reject)
    const timeout = setTimeout(() => request.destroy(new Error('Login request timed out')), 1200)
    request.on('close', () => clearTimeout(timeout))
  })
}

async function verifyLoginCode(input, { appId, appSecret, actor }, exchange = exchangeCode) {
  const code = required(input, 256, '微信登录凭证')
  if (!appSecret) return
  const endpoint = new URL('https://api.weixin.qq.com/sns/jscode2session')
  endpoint.search = new URLSearchParams({ appid: appId, secret: appSecret, js_code: code, grant_type: 'authorization_code' })
  const result = await exchange(endpoint).catch(() => fail('微信登录暂时不可用', 'UNAVAILABLE'))
  if (!result?.openid || result.errcode) fail('微信登录凭证无效，请重新打开小程序', 'UNAUTHORIZED')
  if (result.openid !== actor) fail('微信登录账号不一致，请重新打开小程序', 'UNAUTHORIZED')
}

module.exports = { verifyLoginCode }
