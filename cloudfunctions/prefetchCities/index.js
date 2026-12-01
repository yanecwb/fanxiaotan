const wx = require('wx-server-sdk')
const { createDatabase } = require('./generated-database')
const { getCityOverview } = require('./generated-public-catalog')

wx.init({ env: wx.DYNAMIC_CURRENT_ENV })
const repo = createDatabase(wx.database())

exports.main = async (event = {}) => {
  const path = typeof event?.path === 'string' ? event.path.replace(/^\//, '') : ''
  if (path && path !== 'pages/map/index') return ''
  try {
    const { total, cities } = await getCityOverview(repo)
    const snapshot = JSON.stringify({ version: 1, generatedAt: Date.now(), total, cities })
    return Buffer.byteLength(snapshot) <= 256 * 1024 ? snapshot : ''
  } catch (error) {
    console.error('城市概览预拉取失败', { code: error.code || error.errCode, name: error.name })
    return ''
  }
}
