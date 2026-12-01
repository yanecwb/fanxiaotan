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

function outlineRing(ring, center) {
  if (!Array.isArray(ring)) return []
  const pairs = Array.isArray(ring[0]) ? ring : Array.from({ length: Math.floor(ring.length / 2) }, (_, index) => ring.slice(index * 2, index * 2 + 2))
  if (!pairs.length || pairs.some(([a, b]) => !Number.isFinite(a) || !Number.isFinite(b))) return []
  const [first, second] = pairs[0]
  const latitudeFirst = Math.abs(first - center.lat) + Math.abs(second - center.lng) < Math.abs(second - center.lat) + Math.abs(first - center.lng)
  const points = pairs.map(([a, b]) => latitudeFirst ? { latitude: a, longitude: b } : { latitude: b, longitude: a })
  return points.every(({ latitude, longitude }) => Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) ? points : []
}

async function districtOutline(input, key, request = requestMap) {
  if (!key?.trim()) return null
  const cityCode = text(input.cityCode, 6, '城市编号')
  const name = text(input.name, 30, '城市名称')
  const find = (keyword, includePolygon = false) => {
    const query = new URLSearchParams({ key: key.trim(), keyword })
    if (includePolygon) query.set('get_polygon', '1')
    return request('https://apis.map.qq.com/ws/district/v1/search?' + query)
  }
  const municipalities = /^(11|12|31|50)\d{4}$/
  let code = /^\d{6}$/.test(cityCode) ? cityCode.replace(municipalities, (_, province) => province + '0000') : ''
  if (!code && name) {
    const result = await find(name)
    const normalized = name.replace(/市$/, '')
    if (result.status === 0) code = String(result.result?.[0]?.find((item) =>
      [item.name, item.fullname?.replace(/市$/, '')].includes(normalized))?.id || '')
  }
  if (!/^\d{6}$/.test(code || '')) return null
  const result = await find(code, true)
  if (result.status !== 0) return null
  const district = result.result?.[0]?.find((item) => String(item.id) === code)
  if (!Array.isArray(district?.polygon) || !Number.isFinite(district.location?.lat) || !Number.isFinite(district.location?.lng)) return null
  const rings = district.polygon.map((ring) => outlineRing(ring, district.location)).filter((ring) => ring.length >= 3)
  if (!rings.length) return null
  const bounds = { north: -90, south: 90, east: -180, west: 180 }
  for (const ring of rings) {
    for (const { latitude, longitude } of ring) {
      bounds.north = Math.max(bounds.north, latitude)
      bounds.south = Math.min(bounds.south, latitude)
      bounds.east = Math.max(bounds.east, longitude)
      bounds.west = Math.min(bounds.west, longitude)
    }
  }
  return { bounds, rings }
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

module.exports = { districtOutline, geocode, poi }
