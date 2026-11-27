const { randomInt } = require('node:crypto')
const { fail, text, required, number, page, oneOf, idFor, nameKey, mustFind, chinaDate } = require('./validation')
const { readyShop, readyBlogger, validOffer } = require('./operations')
const { isExternalImage } = require('./media')
const { geocode } = require('./tencent-location')

const latestShops = [['publishedAt', 'desc'], ['_id', 'asc']]
const latestVideos = [['publishedAt', 'desc'], ['_id', 'asc']]
const recent = [['createdAt', 'desc'], ['_id', 'asc']]
const stable = [['_id', 'asc']]
const ordered = [['position', 'asc'], ['_id', 'asc']]
const available = { status: 'published' }

async function all(repo, table, filter, sort = stable) {
  const result = []
  for (let offset = 0; ; offset += 80) {
    const rows = await repo.list(table, filter, { limit: 80, offset, sort })
    result.push(...rows)
    if (rows.length < 80) return result
  }
}

async function related(repo, table, key, values, filter = {}, sort) {
  const ids = [...new Set(values.filter(Boolean))]
  const work = []
  for (let offset = 0; offset < ids.length; offset += 20) {
    work.push(all(repo, table, { ...filter, ids: { ...filter.ids, [key]: ids.slice(offset, offset + 20) } }, sort))
  }
  return (await Promise.all(work)).flat()
}

function byId(rows) { return new Map(rows.map((entry) => [entry.id, entry])) }
function group(rows, key) {
  const groups = new Map()
  for (const entry of rows) {
    const list = groups.get(entry[key]) || []
    list.push(entry)
    groups.set(entry[key], list)
  }
  return groups
}
function publicBlogger({ id, name, platform, bio, avatarFileId }, urls) {
  return { id, name, platform, bio, avatar: urls[avatarFileId] || '' }
}
function publicShop({ id, name, city, cityCode, category, address, lat, lng, avgPrice, verifyStatus }, cover = '') {
  return { id, name, city, cityCode, category, address, lat, lng, avgPrice, verifyStatus, photo: cover }
}
function publicVideo({ id, title, platform, summary, visitDate, bilibili, coverFileId }, urls, blogger) {
  return { id, title, platform, summary, visitDate: chinaDate(bilibili?.publishedAt) || visitDate || '',
    cover: urls[coverFileId] || '', coverFileId: isExternalImage(coverFileId) ? undefined : coverFileId, blogger }
}

async function shopGraph(repo, shops, bloggerIds = []) {
  const ready = shops.filter(readyShop)
  const links = await related(repo, 'links', 'shopId', ready.map(({ id }) => id))
  const videos = await related(repo, 'videos', '_id', links.map(({ videoId }) => videoId), {
    match: available, ids: bloggerIds.length ? { bloggerId: bloggerIds } : undefined,
  })
  const bloggers = byId((await related(repo, 'bloggers', '_id', videos.map((video) => video.bloggerId), { match: { status: 'active' } })).filter(readyBlogger))
  const videoById = byId(videos.filter((item) => bloggers.has(item.bloggerId)))
  const linksByShop = group(links.filter(({ videoId }) => videoById.has(videoId)), 'shopId')
  return {
    shops: ready.filter(({ id }) => linksByShop.has(id)), bloggers,
    videosFor(shopId) {
      return (linksByShop.get(shopId) || []).map(({ videoId }) => videoById.get(videoId))
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id))
    },
  }
}

async function coverUrls({ repo, media }, shops, extra = []) {
  const photos = byId(await related(repo, 'images', '_id', shops.map(({ coverImageId }) => coverImageId)))
  const urls = await media.urls([...photos.values()].map(({ thumbFileId }) => thumbFileId).concat(extra))
  const thumbnail = (shop) => photos.get(shop.coverImageId)?.thumbFileId || ''
  return { urls, thumbnail, photo: (shop) => urls[thumbnail(shop)] || '' }
}

async function eligiblePage(repo, collection, filter, sort, paging, filterRows) {
  const results = []
  const size = 30
  let offset = paging.offset
  while (offset <= 10000) {
    const rows = await repo.list(collection, filter, { sort, offset, limit: size })
    const accepted = new Set((await filterRows(rows)).map(({ id }) => id))
    for (const row of rows) {
      offset += 1
      if (!accepted.has(row.id)) continue
      results.push(row)
      if (results.length === paging.limit) return { results, next: offset }
    }
    if (rows.length < size) break
  }
  return { results, next: null }
}

function cityKey(city) { return (city || '').replace(/市$/, '') }

function mapBloggerIds(input) {
  if (input.bloggerIds === undefined) {
    const id = text(input.bloggerId, 80, '博主编号')
    return id ? [id] : []
  }
  if (!Array.isArray(input.bloggerIds)) fail('博主列表格式不正确')
  if (input.bloggerIds.length > 3) fail('最多可选 3 位博主')
  return [...new Set(input.bloggerIds.map((id) => required(id, 80, '博主编号')))]
}

async function getMap(input, context) {
  const { repo } = context
  const layer = oneOf(input.layer, ['cities', 'shops'], '地图层级')
  const bloggerIds = mapBloggerIds(input)
  const appliedFilter = input.bloggerIds === undefined ? {} : { appliedBloggerIds: bloggerIds }
  if (layer === 'cities') {
    const cities = new Map()
    let total = 0
    // Stream shop summaries by page. Only relation and video rows for the current batch are read.
    for (let offset = 0; ; offset += 60) {
      const rows = await repo.list('shops', { match: available }, { offset, limit: 60, sort: stable })
      const { shops } = await shopGraph(repo, rows, bloggerIds)
      for (const shop of shops) {
        const key = shop.cityCode || cityKey(shop.city)
        const entry = cities.get(key) || { name: shop.city, cityCode: shop.cityCode, count: 0, lat: 0, lng: 0 }
        entry.count += 1
        entry.lat += shop.lat
        entry.lng += shop.lng
        cities.set(key, entry)
        total += 1
      }
      if (rows.length < 60) break
    }
    return { ...appliedFilter, total, cities: [...cities.values()].map((entry) => ({ ...entry, lat: entry.lat / entry.count, lng: entry.lng / entry.count })), shops: [] }
  }
  if (!input.bounds) return { ...appliedFilter, cities: [], shops: [], total: 0 }
  const { bounds } = input
  const range = {
    lat: [number(bounds.south, -90, 90, '南边界'), number(bounds.north, -90, 90, '北边界')],
    lng: [number(bounds.west, -180, 180, '西边界'), number(bounds.east, -180, 180, '东边界')],
  }
  if (range.lat[0] > range.lat[1] || range.lng[0] > range.lng[1]) return { ...appliedFilter, cities: [], shops: [], total: 0 }
  const filtered = await eligiblePage(repo, 'shops', { match: available, range }, latestShops, page(input, 60), async (rows) => (await shopGraph(repo, rows, bloggerIds)).shops)
  const graph = await shopGraph(repo, filtered.results, bloggerIds)
  const { urls, photo, thumbnail } = await coverUrls(context, graph.shops, [...graph.bloggers.values()].map(({ avatarFileId }) => avatarFileId))
  const shops = graph.shops.map((shop) => {
    const authors = new Set(graph.videosFor(shop.id).map(({ bloggerId }) => bloggerId))
    const photoFileId = thumbnail(shop)
    return {
      ...publicShop(shop, photo(shop)), photoFileId: isExternalImage(photoFileId) ? undefined : photoFileId,
      bloggers: [...authors].map((id) => publicBlogger(graph.bloggers.get(id), urls)),
    }
  })
  return { ...appliedFilter, cities: [], shops, total: shops.length, next: filtered.next }
}

async function listBloggers(input, { repo, media }) {
  const keyword = nameKey(text(input.query, 60, '搜索词'))
  const result = await eligiblePage(repo, 'bloggers', {
    match: { status: 'active' }, ...(keyword ? { like: { nameKey: keyword } } : {}),
  }, [['name', 'asc'], ['_id', 'asc']], page(input, 20), async (rows) => rows.filter(readyBlogger))
  const urls = await media.urls(result.results.map(({ avatarFileId }) => avatarFileId))
  return { ...result, results: result.results.map((row) => publicBlogger(row, urls)) }
}

async function search(input, context) {
  const type = oneOf(input.type, ['shops', 'bloggers'], '搜索类型')
  const query = nameKey(required(input.query, 60, '搜索词'))
  if (type === 'bloggers') return listBloggers(input, context)
  const city = text(input.city, 30, '城市')
  const { repo } = context
  const result = await eligiblePage(repo, 'shops', {
    match: { ...available, ...(city ? { city } : {}) }, like: { nameKey: query },
  }, latestShops, page(input), async (rows) => (await shopGraph(repo, rows)).shops)
  const graph = await shopGraph(repo, result.results)
  const { photo } = await coverUrls(context, graph.shops)
  return { next: result.next, results: graph.shops.map((row) => ({
    ...publicShop(row, photo(row)), count: new Set(graph.videosFor(row.id).map(({ bloggerId }) => bloggerId)).size,
  })) }
}

async function recommendations(input, context) {
  const { repo } = context
  const cityCode = text(input.cityCode, 6, '城市编码')
  const city = text(input.city, 30, '城市')
  let shops = []
  const match = cityCode ? { cityCode } : city ? { city } : null
  const load = async (filter, offset) => (await eligiblePage(repo, 'shops', { match: { ...available, ...filter } }, latestShops, { offset, limit: 12 }, async (rows) => (await shopGraph(repo, rows)).shops)).results
  if (match) shops = await load(match, 0)
  if (!shops.length && city) {
    const alternate = cityKey(city) === city ? city + '市' : cityKey(city)
    shops = await load({ city: alternate }, 0)
    if (!shops.length && cityCode) shops = await load({ city }, 0)
  }
  const local = shops.length > 0
  if (!local) {
    const count = await repo.total('shops', { match: available })
    const offset = Math.min(count > 12 ? randomInt(count - 11) : 0, 9900)
    shops = await load({}, offset)
    if (offset && shops.length < 12) {
      const used = new Set(shops.map(({ id }) => id))
      shops.push(...(await load({}, 0)).filter(({ id }) => !used.has(id)).slice(0, 12 - shops.length))
    }
    for (let index = shops.length - 1; index > 0; index--) {
      const other = randomInt(index + 1)
      const current = shops[index]
      shops[index] = shops[other]
      shops[other] = current
    }
  }
  const { photo } = await coverUrls(context, shops)
  return { city: local ? (city || shops[0].city) : '', shops: shops.map((shop) => publicShop(shop, photo(shop))) }
}

async function getShopDetail(input, context) {
  const { repo, media, now } = context
  const row = await repo.get('shops', input.id)
  const graph = await shopGraph(repo, row ? [row] : [])
  const shop = mustFind(graph.shops[0], '门店')
  const [images, offers, settings] = await Promise.all([
    repo.list('images', { match: { shopId: shop.id } }, { limit: 9, sort: ordered }),
    repo.list('offers', { match: { shopId: shop.id, status: 'active' } }),
    repo.get('settings', 'app'),
  ])
  const videos = graph.videosFor(shop.id).slice(0, 20)
  const urls = await media.urls(images.map(({ fileId }) => fileId).concat(
    videos.map(({ coverFileId }) => coverFileId), [...graph.bloggers.values()].map(({ avatarFileId }) => avatarFileId),
  ))
  return {
    ...publicShop(shop), phone: shop.phone, hours: shop.hours, verifyTime: shop.verifyTime,
    images: images.map(({ fileId }) => urls[fileId]).filter(Boolean),
    videos: videos.map((video) => publicVideo(video, urls, publicBlogger(graph.bloggers.get(video.bloggerId), urls))),
    offers: settings?.meituan ? offers.filter((offer) => validOffer(offer, now)) : [],
  }
}

async function publicVideoShops(repo, videos) {
  const links = await related(repo, 'links', 'videoId', videos.map(({ id }) => id), undefined, ordered)
  const shops = byId((await related(repo, 'shops', '_id', links.map(({ shopId }) => shopId), { match: available })).filter(readyShop))
  const byVideo = group(links.filter(({ shopId }) => shops.has(shopId)), 'videoId')
  return { shops, byVideo }
}

async function getBlogger(input, { repo, media }) {
  const blogger = await repo.get('bloggers', input.id)
  if (!readyBlogger(blogger)) fail('该博主暂不可查看', 'NOT_FOUND')
  const result = await eligiblePage(repo, 'videos', { match: { ...available, bloggerId: blogger.id } }, latestVideos, page(input), async (rows) => {
    const { byVideo } = await publicVideoShops(repo, rows)
    return rows.filter((row) => byVideo.has(row.id))
  })
  const { shops } = await publicVideoShops(repo, result.results)
  const urls = await media.urls([blogger.avatarFileId, ...result.results.map(({ coverFileId }) => coverFileId)])
  const profile = publicBlogger(blogger, urls)
  return { blogger: profile, videos: result.results.map((video) => publicVideo(video, urls, profile)), cities: [...new Set([...shops.values()].map(({ city }) => city))], next: result.next }
}

async function getVideo(input, context) {
  const { repo } = context
  const video = await repo.get('videos', input.id)
  if (video?.status !== 'published') fail('该视频暂不可查看', 'NOT_FOUND')
  const blogger = await repo.get('bloggers', video.bloggerId)
  if (!readyBlogger(blogger)) fail('该视频暂不可查看', 'NOT_FOUND')
  const { shops, byVideo } = await publicVideoShops(repo, [video])
  const relatedShops = (byVideo.get(video.id) || []).map(({ shopId }) => shops.get(shopId))
  if (!relatedShops.length) fail('该视频暂不可查看', 'NOT_FOUND')
  const { photo, urls } = await coverUrls(context, relatedShops, [video.coverFileId, blogger.avatarFileId])
  return {
    ...publicVideo(video, urls, publicBlogger(blogger, urls)), sourceUrl: video.sourceUrl, appId: video.appId, path: video.path,
    shops: relatedShops.map((shop) => ({ ...publicShop(shop, photo(shop)), phone: shop.phone })),
  }
}

async function publicBranch(repo, id) {
  const shop = mustFind(await repo.get('shops', id), '门店')
  return mustFind((await shopGraph(repo, [shop])).shops[0], '门店')
}

async function listComments(input, { repo }) {
  const shop = await publicBranch(repo, input.shopId)
  const paging = page(input)
  const rows = await repo.list('comments', { match: { shopId: shop.id, status: 'approved' } }, { ...paging, limit: paging.limit + 1, sort: recent })
  return { rows: rows.slice(0, paging.limit).map(({ id, body, createdAt }) => ({ id, body, createdAt })), next: rows.length > paging.limit ? paging.offset + paging.limit : null }
}

async function submit(action, input, { repo, actor, now }) {
  if (!actor) fail('无法识别微信账号，请重新打开小程序', 'UNAUTHORIZED')
  const requestId = required(input.requestId, 100, '请求编号')
  const identity = idFor(actor)
  const id = idFor(action, identity, requestId)
  const collection = action === 'submitComment' ? 'comments' : 'tasks'
  const base = { id, status: 'pending', actor: identity, createdAt: now, updatedAt: now }
  let record
  if (action === 'submitShopRequest') record = {
    ...base, kind: 'request', name: required(input.name, 100, '门店名称'), city: required(input.city, 30, '城市'), source: required(input.source, 500, '信息来源'),
  }
  else {
    const shop = await publicBranch(repo, input.shopId)
    record = action === 'submitComment' ? { ...base, shopId: shop.id, name: shop.name, body: required(input.body, 300, '评论内容') }
      : { ...base, kind: 'feedback', shopId: shop.id, name: shop.name, type: oneOf(input.type, ['address', 'phone', 'closed', 'other'], '反馈类型'), note: text(input.note, 500, '补充说明') }
  }
  const rateId = idFor('submit-rate', collection, identity)
  return repo.transaction(async (tx) => {
    if (await tx.get(collection, id)) return { id }
    const rate = await tx.get('settings', rateId)
    const windowStart = Date.parse(now) - 3600000
    const recentCount = rate && Date.parse(rate.startedAt) > windowStart ? rate.count : 0
    if (recentCount >= 12) fail('提交过于频繁，请稍后再试', 'RATE_LIMIT')
    await tx.put('settings', { id: rateId, startedAt: recentCount ? rate.startedAt : now, count: recentCount + 1 })
    await tx.put(collection, record)
    return { id }
  })
}

const catalog = {
  getMap, listBloggers, search, recommendations, getShopDetail, getBlogger, getVideo, listComments,
  locateCity: (input, { poiKey }) => geocode(input, poiKey),
  submitComment: (input, context) => submit('submitComment', input, context),
  submitFeedback: (input, context) => submit('submitFeedback', input, context),
  submitShopRequest: (input, context) => submit('submitShopRequest', input, context),
}

module.exports = { catalog }
