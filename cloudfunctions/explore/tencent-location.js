const https = require('node:https')
const { fail, number, required } = require('./validation')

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
  const adcode = String(data.result?.ad_info?.adcode || '')
  return { city, cityCode: /^\d{6}$/.test(adcode) ? adcode.slice(0, 4) + '00' : '' }
}

async function poi(input, key) {
  const keyword = required(input.keyword, 70, '关键词')
  const city = required(input.city, 30, '城市')
  if (!key) fail('腾讯地点搜索待配置，可使用地图选点', 'UNAVAILABLE')
  const query = new URLSearchParams({ key, keyword, boundary: 'region(' + city + ',0)', page_size: '10' })
  const data = await requestMap('https://apis.map.qq.com/ws/place/v1/search?' + query)
  if (data.status !== 0) fail('地图地点查询失败，请稍后重试', 'UNAVAILABLE')
  return data.data.map((point) => ({ id: point.id, name: point.title, address: point.address, lat: point.location.lat, lng: point.location.lng, phone: point.tel }))
}

module.exports = { geocode, poi }
