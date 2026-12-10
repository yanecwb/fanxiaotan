const { randomInt } = require('node:crypto')
const { fail, text, required, number, page, oneOf, idFor, nameKey, mustFind } = require('./validation')
const { videoCardDetails } = require('./bilibili')
const { validOffer } = require('./operations')
const { profileAvatarFileId } = require('./profiles')
const { available, byId, cityKey, getCityOverview, group, readyBlogger, readyShop, related, shopGraph } = require('./public-catalog')
const { isExternalImage, mapCoverKey } = require('./media')
const { districtOutline, geocode } = require('./tencent-location')
const { getShopCategories, shopCategoryFilter, shopCategoryPath } = require('./shop-categories')

const latestShops = [['publishedAt', 'desc'], ['_id', 'asc']]
const latestVideos = [['publishedAt', 'desc'], ['_id', 'asc']]
const recent = [['createdAt', 'desc'], ['_id', 'asc']]
const ordered = [['position', 'asc'], ['_id', 'asc']]

function publicBlogger({ id, name, platform, bio, avatarFileId }, urls) {
  return { id, name, platform, bio, avatar: urls[avatarFileId] || '' }
}
function publicShop({ id, name, city, cityCode, category, categoryId, address, lat, lng, avgPrice, verifyStatus }, cover = '') {
  return { id, name, city, cityCode, category, categoryId, address, lat, lng, avgPrice, verifyStatus, photo: cover }
}
function publicVideo(row, urls, blogger) {
  const { id, title, platform, summary, coverFileId } = row
  return { id, title, platform, summary, ...videoCardDetails(row),
    cover: urls[coverFileId] || '', coverFileId: isExternalImage(coverFileId) ? undefined : coverFileId, blogger }
}

async function coverUrls({ repo, media }, shops, extra = [], forMap = false) {
  const photos = byId(await related(repo, 'images', '_id', shops.map(({ coverImageId }) => coverImageId)))
  const mapCopies = forMap ? byId(await related(repo, 'settings', '_id', [...photos.values()].map(mapCoverKey))) : new Map()
  const file = (image) => mapCopies.get(mapCoverKey(image))?.fileId || image?.thumbFileId || ''
  const urls = await media.urls([...photos.values()].map(file).concat(extra))
  const thumbnail = (shop) => file(photos.get(shop.coverImageId))
  return { urls, thumbnail, photo: (shop) => urls[thumbnail(shop)] || '' }
}

async function eligiblePage(repo, collection, filter, sort, paging, filterRows) {
  const results = []
  const size = Math.max(30, paging.limit)
  let offset = paging.offset
  while (offset <= 10000) {
    const rows = await repo.list(collection, filter, { sort, offset, limit: size })
    const accepted = byId(await filterRows(rows))
    for (const row of rows) {
      offset += 1
      const eligible = accepted.get(row.id)
      if (!eligible) continue
      results.push(eligible)
      if (results.length === paging.limit) return { results, next: offset }
    }
    if (rows.length < size) break
  }
  return { results, next: null }
}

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
  const includeShop = await shopCategoryFilter(repo, input.categoryId)
  const appliedFilter = {
    ...(input.bloggerIds === undefined ? {} : { appliedBloggerIds: bloggerIds }),
    ...(includeShop ? { appliedCategoryId: input.categoryId } : {}),
  }
  if (layer === 'cities') return { ...appliedFilter, ...(await getCityOverview(repo, bloggerIds, includeShop)) }
  if (!input.bounds) return { ...appliedFilter, cities: [], shops: [], total: 0 }
  const { bounds } = input
  const range = {
    lat: [number(bounds.south, -90, 90, '南边界'), number(bounds.north, -90, 90, '北边界')],
    lng: [number(bounds.west, -180, 180, '西边界'), number(bounds.east, -180, 180, '东边界')],
  }
  if (range.lat[0] > range.lat[1] || range.lng[0] > range.lng[1]) return { ...appliedFilter, cities: [], shops: [], total: 0 }
  const selectedCode = text(input.cityCode, 6, '城市编号')
  const selectedName = cityKey(text(input.city, 30, '城市名称'))
  const match = selectedCode ? { ...available, cityCode: selectedCode } : available
  const compact = input.compact === true
  const filtered = await eligiblePage(repo, 'shops', { match, range }, latestShops, page(input, 60), async (rows) => {
    const cityRows = selectedName && !selectedCode ? rows.filter((shop) => !shop.cityCode && cityKey(shop.city) === selectedName) : rows
    const graph = await shopGraph(repo, includeShop ? cityRows.filter(includeShop) : cityRows, bloggerIds)
    if (compact) return graph.shops
    return graph.shops.map((shop) => {
      const authors = new Set(graph.videosFor(shop.id).map(({ bloggerId }) => bloggerId))
      return { ...shop, authors: [...authors].map((id) => graph.bloggers.get(id)) }
    })
  })
  const avatars = compact ? [] : filtered.results.flatMap(({ authors }) => authors.map(({ avatarFileId }) => avatarFileId))
  const { urls, photo, thumbnail } = await coverUrls(context, filtered.results, avatars, true)
  const shops = filtered.results.map((shop) => {
    const photoFileId = thumbnail(shop)
    return {
      ...publicShop(shop, photo(shop)), photoFileId: isExternalImage(photoFileId) ? undefined : photoFileId,
      bloggers: compact ? [] : shop.authors.map((blogger) => publicBlogger(blogger, urls)),
    }
  })
  return { ...appliedFilter, cities: [], shops, total: shops.length, next: filtered.next }
}

async function listBloggers(input, { repo, media }) {
  const keyword = nameKey(text(input.query, 60, '搜索词'))
  const result = await eligiblePage(repo, 'bloggers', {
    match: { status: 'active' }, ...(keyword ? { like: { nameKey: keyword } } : {}),
  }, [['name', 'asc'], ['_id', 'asc']], page(input, input.limit === 60 ? 60 : 20), async (rows) => rows.filter(readyBlogger))
  const urls = await media.urls(result.results.map(({ avatarFileId }) => avatarFileId))
  return { ...result, results: result.results.map((row) => publicBlogger(row, urls)) }
}

async function search(input, context) {
  const type = oneOf(input.type, ['shops', 'bloggers'], '搜索类型')
  const query = nameKey(required(input.query, 60, '搜索词'))
  if (type === 'bloggers') return listBloggers(input, context)
  const city = text(input.city, 30, '城市')
  const { repo } = context
  const includeShop = await shopCategoryFilter(repo, input.categoryId)
  const result = await eligiblePage(repo, 'shops', {
    match: { ...available, ...(city ? { city } : {}) }, like: { nameKey: query },
  }, latestShops, page(input), async (rows) => {
    const graph = await shopGraph(repo, includeShop ? rows.filter(includeShop) : rows)
    return graph.shops.map((row) => ({
      ...row, bloggerCount: new Set(graph.videosFor(row.id).map(({ bloggerId }) => bloggerId)).size,
    }))
  })
  const { photo } = await coverUrls(context, result.results)
  return { ...(includeShop ? { appliedCategoryId: input.categoryId } : {}), next: result.next, results: result.results.map((row) => ({
    ...publicShop(row, photo(row)), count: row.bloggerCount,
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
  const shop = mustFind(graph.shops[0], '店铺')
  const [images, offers, settings, comments, favorite, categoryPath] = await Promise.all([
    repo.list('images', { match: { shopId: shop.id } }, { limit: 9, sort: ordered }),
    repo.list('offers', { match: { shopId: shop.id, status: 'active' } }),
    repo.get('settings', 'app'),
    input.includeComments === true ? approvedComments(context, shop.id, page({})).catch(() => undefined) : undefined,
    input.includeFavorite === true && context.actor
      ? repo.get('favorites', idFor(idFor(context.actor), shop.id)).then(Boolean).catch((error) => {
        console.error('读取店铺收藏状态失败', { code: error.code || error.errCode })
      }) : undefined,
    shopCategoryPath(repo, shop),
  ])
  const videos = graph.videosFor(shop.id).slice(0, 20)
  const ratingsByVideo = new Map(graph.linksFor(shop.id).map(({ videoId, visitRatings }) => [videoId, visitRatings]))
  const activeOffers = settings?.meituan ? offers.filter((offer) => validOffer(offer, now)) : []
  const urls = await media.urls(images.map(({ fileId }) => fileId).concat(
    videos.map(({ coverFileId }) => coverFileId), [...graph.bloggers.values()].map(({ avatarFileId }) => avatarFileId),
    activeOffers.map(({ photoFileId }) => photoFileId),
  ))
  const album = images.map(({ fileId }) => urls[fileId]).filter(Boolean)
  const cover = images.find(({ id }) => id === shop.coverImageId)
  return {
    ...publicShop(shop, (cover && urls[cover.fileId]) || album[0]), phone: shop.phone, hours: shop.hours,
    verifyTime: shop.verifyTime, rating: shop.rating, images: album, categoryPath,
    ...(comments ? { comments } : {}),
    ...(typeof favorite === 'boolean' ? { favorite } : {}),
    videos: videos.map((video) => {
      const visitRatings = ratingsByVideo.get(video.id)
      return {
        ...publicVideo(video, urls, publicBlogger(graph.bloggers.get(video.bloggerId), urls)),
        ...(visitRatings ? { visitRatings } : {}),
      }
    }),
    ...(shop.platformShop?.path ? { platformShop: shop.platformShop } : {}),
    offers: activeOffers.map(({ photoUploadId, photoFileId, ...offer }) => ({
      ...offer,
      ...(photoFileId ? { photo: urls[photoFileId] || '', photoFileId: isExternalImage(photoFileId) ? undefined : photoFileId } : {}),
    })),
  }
}

async function publicVideoShops(repo, videos) {
  const links = await related(repo, 'links', 'videoId', videos.map(({ id }) => id), undefined, { sort: ordered })
  const shops = byId((await related(repo, 'shops', '_id', links.map(({ shopId }) => shopId), { match: available })).filter(readyShop))
  const byVideo = group(links.filter(({ shopId }) => shops.has(shopId)), 'videoId')
  return { shops, byVideo }
}

async function bloggerOverview(repo, bloggerId) {
  const videos = await related(repo, 'videos', 'bloggerId', [bloggerId], { match: available }, { fields: [] })
  const { shops, byVideo } = await publicVideoShops(repo, videos)
  const cities = new Map()
  for (const { city } of shops.values()) {
    if (!city) continue
    const key = cityKey(city)
    const entry = cities.get(key) || { name: city, count: 0 }
    entry.count += 1
    cities.set(key, entry)
  }
  return { cityShopCounts: [...cities.values()], eligibleVideoIds: new Set(byVideo.keys()) }
}

async function getBlogger(input, { repo, media }) {
  const blogger = await repo.get('bloggers', input.id)
  if (!readyBlogger(blogger)) fail('该博主暂不可查看', 'NOT_FOUND')
  const paging = page(input)
  const overview = paging.offset === 0 ? bloggerOverview(repo, blogger.id) : undefined
  const videoPage = eligiblePage(repo, 'videos', { match: { ...available, bloggerId: blogger.id } }, latestVideos, paging, async (rows) => {
    if (overview) {
      const { eligibleVideoIds } = await overview
      return rows.filter(({ id }) => eligibleVideoIds.has(id))
    }
    const { byVideo } = await publicVideoShops(repo, rows)
    return rows.filter((row) => byVideo.has(row.id))
  })
  const [result, profileOverview] = await Promise.all([videoPage, overview])
  const cityShopCounts = profileOverview?.cityShopCounts
  const urls = await media.urls([blogger.avatarFileId, ...result.results.map(({ coverFileId }) => coverFileId)])
  const profile = publicBlogger(blogger, urls)
  return {
    blogger: profile, videos: result.results.map((video) => publicVideo(video, urls, profile)), next: result.next,
    cities: cityShopCounts?.map(({ name }) => name) || [], cityShopCounts,
  }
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
    aid: video.bilibili?.aid ?? undefined,
    shops: relatedShops.map((shop) => ({ ...publicShop(shop, photo(shop)), phone: shop.phone })),
  }
}

async function publicBranch(repo, id) {
  const shop = mustFind(await repo.get('shops', id), '店铺')
  return mustFind((await shopGraph(repo, [shop])).shops[0], '店铺')
}

async function approvedComments({ repo, media }, shopId, paging) {
  const rows = await repo.list('comments', { match: { shopId, status: 'approved' } }, { ...paging, limit: paging.limit + 1, sort: recent })
  const comments = rows.slice(0, paging.limit)
  const authors = byId(await related(repo, 'profiles', '_id', comments.map(({ actor }) => actor)))
  const urls = await media.urls([...authors.values()].map(profileAvatarFileId))
  return {
    rows: comments.map(({ id, body, createdAt, actor }) => {
      const profile = authors.get(actor)
      const comment = { id, body, createdAt }
      return profile ? {
        ...comment, author: { nickname: profile.nickname || '', avatar: urls[profileAvatarFileId(profile)] || '' },
      } : comment
    }),
    next: rows.length > paging.limit ? paging.offset + paging.limit : null,
  }
}

async function listComments(input, context) {
  const shop = await publicBranch(context.repo, input.shopId)
  return approvedComments(context, shop.id, page(input))
}

async function listMyActivity(input, context) {
  const { repo, actor } = context
  if (!actor) fail('无法识别微信账号，请重新打开小程序', 'UNAUTHORIZED')
  const kind = oneOf(input.kind, ['comments', 'feedback', 'request'], '记录类型')
  const { offset, limit } = page(input)
  const match = { actor: idFor(actor), ...(kind === 'comments' ? {} : { kind }) }
  const records = await repo.list(kind === 'comments' ? 'comments' : 'tasks', { match }, { offset, limit: limit + 1, sort: recent })
  const items = records.slice(0, limit)
  const accepted = (item) => item.status === 'done' && item.outcome === 'accepted'
  const linkedItems = kind === 'request' ? items.filter(accepted) : items
  const branches = await related(repo, 'shops', '_id', linkedItems.map(({ shopId }) => shopId), { match: available })
  const { shops } = await shopGraph(repo, branches)
  const { photo } = await coverUrls(context, shops)
  const shopsById = byId(shops.map((shop) => ({ id: shop.id, name: shop.name, photo: photo(shop) })))

  return {
    rows: items.map((item) => {
      const base = { id: item.id, kind, status: item.status, createdAt: item.createdAt }
      const shop = shopsById.get(item.shopId)
      const done = item.status === 'done'
      if (kind === 'request') return {
        ...base, name: item.name, city: item.city, source: item.source,
        ...(done ? { outcome: item.outcome, reply: item.publicReply || '', reviewedAt: item.reviewedAt } : {}),
        ...(shop && accepted(item) ? { shop } : {}),
      }
      return {
        ...base, shop: shop || { name: item.name || '店铺暂不可查看', photo: '' },
        ...(kind === 'feedback' ? { type: item.type, note: item.note || '', resolution: done ? item.resolution || '' : '' }
          : { body: item.body }),
      }
    }),
    next: records.length > limit && offset + limit <= 10000 ? offset + limit : null,
  }
}

function favoriteOwner(actor) {
  if (!actor) fail('无法识别微信账号，请重新打开小程序', 'UNAUTHORIZED')
  return idFor(actor)
}

async function setShopFavorite(input, { repo, actor, now }) {
  const owner = favoriteOwner(actor)
  const shopId = required(input.shopId, 80, '店铺编号')
  const { favorite } = input
  if (typeof favorite !== 'boolean') fail('收藏状态无效')
  const id = idFor(owner, shopId)
  const shop = favorite ? await publicBranch(repo, shopId) : undefined
  await repo.transaction(async (tx) => {
    const current = await tx.get('favorites', id)
    if (shop && !current) await tx.put('favorites', { id, actor: owner, shopId, name: shop.name, createdAt: now })
    if (!favorite && current) await tx.remove('favorites', id)
  })
  return { favorite }
}

async function listShopFavorites(input, context) {
  const { repo, actor } = context
  const owner = favoriteOwner(actor)
  const { offset, limit } = page(input)
  const records = await repo.list('favorites', { match: { actor: owner } }, { offset, limit: limit + 1, sort: recent })
  const favorites = records.slice(0, limit)
  const branches = await related(repo, 'shops', '_id', favorites.map(({ shopId }) => shopId), { match: available })
  const { shops } = await shopGraph(repo, branches)
  const { photo } = await coverUrls(context, shops)
  const shopsById = byId(shops)
  return {
    rows: favorites.map(({ shopId, name, createdAt }) => {
      const shop = shopsById.get(shopId)
      return shop ? { id: shopId, name: shop.name, address: shop.address, photo: photo(shop), createdAt, available: true }
        : { id: shopId, name, address: '', photo: '', createdAt, available: false }
    }),
    next: records.length > limit && offset + limit <= 10000 ? offset + limit : null,
  }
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
    ...base, kind: 'request', name: required(input.name, 100, '店铺名称'), city: required(input.city, 30, '城市'), source: required(input.source, 500, '信息来源'),
  }
  else if (action === 'submitComment') {
    const shop = await publicBranch(repo, input.shopId)
    record = { ...base, shopId: shop.id, name: shop.name, body: required(input.body, 300, '评论内容') }
  } else {
    const type = oneOf(input.type, ['address', 'phone', 'closed', 'other'], '反馈类型')
    const note = type === 'other' ? required(input.note, 500, '反馈说明') : text(input.note, 500, '补充说明')
    const shop = await publicBranch(repo, input.shopId)
    record = { ...base, kind: 'feedback', shopId: shop.id, name: shop.name, type, note }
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
  getShopCategories,
  getMap, listBloggers, search, recommendations, getShopDetail, getBlogger, getVideo, listComments, listMyActivity,
  setShopFavorite, listShopFavorites,
  locateCity: (input, { poiKey }) => geocode(input, poiKey),
  getCityOutline: (input, { poiKey }) => districtOutline(input, poiKey),
  submitComment: (input, context) => submit('submitComment', input, context),
  submitFeedback: (input, context) => submit('submitFeedback', input, context),
  submitShopRequest: (input, context) => submit('submitShopRequest', input, context),
}

module.exports = { catalog }
