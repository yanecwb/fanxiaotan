const https = require('node:https')
const { chinaDate, fail, text, url } = require('./validation')

const platform = '哔哩哔哩'
const bvPattern = /^BV[0-9A-Za-z]{10}$/
const videoPath = /^\/video\/(BV[0-9A-Za-z]{10})(?:\/|$)/
const videoHosts = new Set(['www.bilibili.com', 'm.bilibili.com', 'bilibili.com'])
const imageHosts = new Set(['i0.hdslb.com', 'i1.hdslb.com', 'i2.hdslb.com', 'i3.hdslb.com'])
const sourceUrlFor = (bv) => 'https://www.bilibili.com/video/' + bv
const statFields = ['view', 'danmaku', 'reply', 'favorite', 'coin', 'share', 'like']

function parseSource(input) {
  const source = text(input, 1200, 'B站链接或BV号')
  if (bvPattern.test(source)) return { bv: source }
  const link = source.match(/https:\/\/[^\s<>，。]+/i)?.[0]
  try {
    const value = new URL(link || source)
    if (value.protocol !== 'https:' || value.port || value.username || value.password) return null
    const bv = videoHosts.has(value.hostname) && value.pathname.match(videoPath)?.[1]
    if (bv) return { bv }
    if (value.hostname === 'b23.tv' && /^\/[a-zA-Z0-9]+\/?$/.test(value.pathname)) return { short: value.href }
  } catch {}
  return null
}

function get(endpoint, limit, timeout) {
  return new Promise((resolve, reject) => {
    const request = https.get(endpoint, { headers: { Accept: '*/*', Referer: 'https://www.bilibili.com/' } }, (response) => {
      const { statusCode, headers } = response
      if (statusCode !== 200) { response.destroy(); resolve({ statusCode, headers }); return }
      const chunks = []
      let size = 0
      response.on('data', (chunk) => {
        size += chunk.length
        if (size > limit) { response.destroy(); reject(new Error('响应内容超出大小限制')); return }
        chunks.push(chunk)
      })
      response.on('error', reject)
      response.on('end', () => resolve({ statusCode, headers, body: Buffer.concat(chunks) }))
    })
    const timer = setTimeout(() => request.destroy(new Error('请求超时')), timeout)
    request.on('error', reject)
    request.on('close', () => clearTimeout(timer))
  })
}

async function resolveSource(input, request = get) {
  const parsed = parseSource(input)
  if (parsed?.bv) return parsed.bv
  if (!parsed?.short) fail('请输入B站视频链接或BV号')
  const { headers } = await request(parsed.short, 10 * 1024, 750)
  const bv = headers.location && parseSource(headers.location)?.bv
  if (!bv) fail('暂时无法展开B站短链接，请粘贴BV号或视频完整链接', 'UNAVAILABLE')
  return bv
}

function imageUrl(input) {
  try {
    const value = new URL(String(input || '').replace(/^http:/, 'https:'))
    if (value.protocol === 'https:' && imageHosts.has(value.hostname) && !value.port &&
      !value.username && !value.password && value.pathname.startsWith('/bfs/')) return value.href
  } catch {}
  return ''
}

const clipped = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null
const date = (value) => typeof value === 'string' && value.length <= 32 && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : ''
const unixDate = (seconds) => count(seconds) && seconds <= 253402300799 ? new Date(seconds * 1000).toISOString() : ''

function snapshot(input, bv) {
  if (!bv || input?.bv !== bv) return undefined
  const authorId = count(input.authorId)
  const stats = Object.fromEntries(statFields.flatMap((key) => {
    const value = count(input.stats?.[key])
    return value === null ? [] : [[key, value]]
  }))
  return {
    bv, sourceUrl: sourceUrlFor(bv), title: clipped(input.title, 250), summary: clipped(input.summary, 4000),
    coverUrl: imageUrl(input.coverUrl), author: clipped(input.author, 80), authorId,
    authorProfile: authorId ? 'https://space.bilibili.com/' + authorId : '', authorAvatarUrl: imageUrl(input.authorAvatarUrl),
    aid: count(input.aid), cid: count(input.cid), categoryId: count(input.categoryId), category: clipped(input.category, 80),
    durationSeconds: count(input.durationSeconds), partCount: count(input.partCount), copyright: count(input.copyright),
    publishedAt: date(input.publishedAt), submittedAt: date(input.submittedAt), fetchedAt: date(input.fetchedAt), stats,
  }
}

async function videoInfo(input, request = get, now = new Date().toISOString()) {
  try {
    const bv = await resolveSource(input.source, request)
    const response = await request('https://api.bilibili.com/x/web-interface/view?bvid=' + bv, 512 * 1024, 1600)
    if (response.statusCode !== 200) fail('B站暂时未返回资料，可先手动填写', 'UNAVAILABLE')
    const { code, data } = JSON.parse(response.body)
    if (code !== 0 || data?.bvid !== bv || !data.title) fail('B站未返回该视频的公开资料，可手动录入', 'UNAVAILABLE')
    return snapshot({
      bv, title: data.title, summary: data.desc, coverUrl: data.pic, author: data.owner?.name,
      authorId: data.owner?.mid, authorAvatarUrl: data.owner?.face, aid: data.aid, cid: data.cid,
      categoryId: data.tid, category: data.tname, durationSeconds: data.duration, partCount: data.videos,
      copyright: data.copyright, publishedAt: unixDate(data.pubdate), submittedAt: unixDate(data.ctime), fetchedAt: now, stats: data.stat,
    }, bv)
  } catch (error) {
    if (error.code === 'INVALID_INPUT' || error.code === 'UNAVAILABLE') throw error
    fail('B站暂时无法读取资料，可先手动填写', 'UNAVAILABLE')
  }
}

async function readCover(input, request = get) {
  const endpoint = imageUrl(input)
  if (!endpoint) fail('B站封面地址无效')
  try {
    const { statusCode, body } = await request(endpoint, 5 * 1024 * 1024, 1900)
    if (statusCode === 200 && body?.length) return body
  } catch {}
  fail('暂时无法导入B站封面，请从相册上传', 'UNAVAILABLE')
}

function normalizedSource(input) {
  const bv = parseSource(input)?.bv
  const sourceUrl = bv ? sourceUrlFor(bv) : url(input, '原视频链接', true)
  const parsed = new URL(sourceUrl)
  const douyin = (parsed.hostname === 'www.douyin.com' || parsed.hostname === 'm.douyin.com') &&
    parsed.pathname.match(/^\/video\/(\d+)\/?$/)?.[1]
  return { sourceUrl, key: bv ? 'bilibili:' + bv : douyin ? 'douyin:' + douyin : parsed.origin + parsed.pathname + parsed.search, bv, douyin }
}

function videoCardDetails({ visitDate, bilibili }) {
  const stats = Object.fromEntries(['view', 'like'].flatMap((key) => {
    const value = bilibili?.stats?.[key]
    return Number.isSafeInteger(value) && value >= 0 ? [[key, value]] : []
  }))
  return { visitDate: chinaDate(bilibili?.publishedAt) || visitDate || '', ...(Object.keys(stats).length ? { stats } : {}) }
}

module.exports = { platform, parseSource, normalizedSource, resolveSource, videoInfo, readCover, snapshot, videoCardDetails }
