const https = require('node:https')
const { fail, number, required, text } = require('./validation')

const searchErrors = {
  110: '腾讯地图 Key 未授权当前请求来源，请核对 WebService API 的授权设置',
  111: '腾讯地图要求签名校验，请核对当前 Key 的签名设置',
  112: '腾讯地图未授权云函数的出口 IP，请核对 Key 的 IP 白名单',
  113: '当前腾讯地图 Key 未开通地点搜索权限',
  120: '腾讯地图搜索调用过于频繁，请稍后再试',
  121: '腾讯地图地点搜索今日额度已用完',
  190: '腾讯地图 Key 无效，请核对云函数环境变量',
  199: '请在腾讯位置服务控制台为当前 Key 启用 WebService API',
  311: '腾讯地图 Key 格式有误，请核对云函数环境变量',
}

function cityCodeFor(value) {
  const code = String(value ?? '')
  if (!/^\d{6}$/.test(code)) return ''
  return code.slice(2, 4) === '90' ? code : code.slice(0, 4) + '00'
}

function requestMap(endpoint) {
  return new Promise((resolve, reject) => {
    const request = https.get(endpoint, (response) => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error('地图请求失败')); return }
      response.setEncoding('utf8')
      let body = ''
      response.on('data', (chunk) => { body += chunk })
      response.on('error', reject)
      response.on('end', () => { try { resolve(JSON.parse(body)) } catch (error) { reject(error) } })
    })
    request.setTimeout(2100, () => request.destroy(new Error('地图请求超时')))
    request.on('error', reject)
  })
}

async function geocode(input, key) {
  const lat = number(input.lat, -90, 90, '纬度')
  const lng = number(input.lng, -180, 180, '经度')
  if (!key) return { city: '', cityCode: '' }
  const query = new URLSearchParams({ key, location: [lat, lng].join(',') })
  const data = await requestMap('https://apis.map.qq.com/ws/geocoder/v1/?' + query)
  if (data.status !== 0) return { city: '', cityCode: '' }
  const city = data.result?.address_component?.city || ''
  return { city, cityCode: cityCodeFor(data.result?.ad_info?.adcode) }
}

async function poi(input, key, request = requestMap) {
  const keyword = required(input.keyword, 96, '店名')
  if (Buffer.byteLength(keyword, 'utf8') > 96) fail('店名搜索词太长，请缩短后重试')
  const city = text(input.city, 30, '搜索城市')
  if (/[(),]/.test(city)) fail('请选择有效的搜索城市')
  const pageIndex = input.pageIndex ?? 1
  if (!Number.isInteger(pageIndex) || pageIndex < 1 || pageIndex > 10) fail('地图搜索页码无效')
  if (!key?.trim()) fail('请先为 explore 云函数配置 TENCENT_MAP_KEY', 'UNAVAILABLE')
  const pageSize = 20
  const boundary = city && city !== '全国' ? 'region(' + city + ',0)' : 'region(全国)'
  const query = new URLSearchParams({ key: key.trim(), keyword, boundary, page_size: String(pageSize), page_index: String(pageIndex) })
  const data = await request('https://apis.map.qq.com/ws/place/v1/search?' + query)
  if (data.status !== 0 && ![347, 393].includes(data.status)) {
    fail(searchErrors[data.status] || '腾讯地图地点搜索暂不可用', 'TENCENT_MAP_' + data.status)
  }

  const rows = []
  for (const point of Array.isArray(data.data) ? data.data : []) {
    if (typeof point.id !== 'string' || !point.id || !point.title || !point.address ||
      !Number.isFinite(point.location?.lat) || !Number.isFinite(point.location?.lng)) continue
    const area = point.ad_info
    const code = String(area?.adcode ?? '')
    const cityName = area?.city || (code.slice(2, 4) === '90' ? area?.district : area?.province) || point.region?.title || city
    rows.push({
      id: point.id, name: point.title, address: point.address, lat: point.location.lat, lng: point.location.lng,
      city: cityName, cityCode: cityCodeFor(code), district: area?.district,
      category: point.category?.split(':').at(-1), phone: point.tel,
    })
  }
  if (input.pageIndex === undefined) return rows
  const cities = (Array.isArray(data.cluster) ? data.cluster : [])
    .filter(({ title, count }) => title && Number.isFinite(count))
    .map(({ title, count }) => ({ name: title, count }))
  const next = !cities.length && pageIndex * pageSize < Math.min(data.count, 200) ? pageIndex + 1 : null
  return { rows, cities, next }
}

module.exports = { geocode, poi }
