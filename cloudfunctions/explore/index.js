const wx = require('wx-server-sdk')
const tcb = require('@cloudbase/node-sdk')
const { existsSync } = require('node:fs')
const { join } = require('node:path')
const { createDatabase } = require('./database')
const { createMedia, createOriginSigner } = require('./media')
const { catalog } = require('./catalog')
const { profiles, ensureMyProfile } = require('./profiles')
const { operations } = require('./operations')
const { AppError, fail, idFor, text } = require('./validation')
const { verifyLoginCode } = require('./wechat-login')

wx.init({ env: wx.DYNAMIC_CURRENT_ENV })
const repo = createDatabase(wx.database())
const cloudBase = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV })
const storage = {
  getUploadMetadata: (options) => cloudBase.getUploadMetadata(options),
  getTempFileURL: (options) => cloudBase.getTempFileURL(options),
  uploadFile: (options) => wx.uploadFile(options),
  deleteFile: (options) => wx.deleteFile(options),
}
const deploymentPath = join(__dirname, 'deployment.json')
const deployedAppId = existsSync(deploymentPath) ? require(deploymentPath).appid : undefined
const expectedApp = process.env.WECHAT_APP_ID || deployedAppId
const wechatAppSecret = process.env.WECHAT_APP_SECRET?.trim()
const configuredOperatorIds = new Set((process.env.WECHAT_OPERATOR_OPENIDS ?? '').split(',').map((id) => id.trim()).filter(Boolean))
const supports = (actions, action) => Object.prototype.hasOwnProperty.call(actions, action)

exports.main = async (event = {}, runtime = {}) => {
  try {
    if (event.version !== 2) fail('请更新小程序后继续操作', 'UPGRADE_REQUIRED')
    const { APPID, OPENID, ENV } = wx.getWXContext()
    const actor = APPID === expectedApp && OPENID
    if (!actor) fail('请从饭小探小程序打开', 'UNAUTHORIZED')
    const action = text(event.action, 35, '操作')
    const input = event.input ?? {}
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('参数无效')
    const media = createMedia(storage, repo, undefined, createOriginSigner(runtime, ENV || process.env.TCB_ENV || process.env.SCF_NAMESPACE))
    const context = { repo, media, actor, now: new Date().toISOString(), poiKey: process.env.TENCENT_MAP_KEY }
    if (supports(catalog, action)) return { ok: true, data: await catalog[action](input, context) }
    if (supports(profiles, action)) return { ok: true, data: await profiles[action](input, context) }

    const hash = idFor(actor)
    if (action === 'adminAccess' && input.loginCode !== undefined) {
      await verifyLoginCode(input.loginCode, { appId: APPID, appSecret: wechatAppSecret, actor })
      await ensureMyProfile(context).catch((error) => {
        console.error('微信登录建档失败', { code: error.code || error.errCode, name: error.name })
      })
    }
    const allowed = configuredOperatorIds.has(actor) || (await repo.get('operators', hash))?.active === true
    if (action === 'adminAccess') return { ok: true, data: { allowed } }
    if (!allowed) fail('请使用绑定的微信运营账号', 'UNAUTHORIZED')
    if (!supports(operations, action)) fail('操作不存在', 'NOT_FOUND')
    return { ok: true, data: await operations[action](input, { ...context, operator: 'wx:' + hash }) }
  } catch (error) {
    if (error instanceof AppError) return { ok: false, code: error.code, message: error.message }
    console.error('探店接口执行失败', { action: event.action, code: error.code || error.errCode, name: error.name })
    return { ok: false, code: 'UNAVAILABLE', message: '服务暂时不可用，请稍后重试' }
  }
}
