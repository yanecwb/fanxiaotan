const { randomUUID } = require('node:crypto')
const { fail, text, required, oneOf, number, url, imageLink, day, chinaDate, page, idFor, nameKey, mustFind, contentStates } = require('./validation')
const { isExternalImage, mapCoverKey } = require('./media')
const { poi } = require('./tencent-location')
const bili = require('./bilibili')
const { byId, readyBlogger, readyShop, related, shopGraph } = require('./public-catalog')
const { adminCreateShopCategory, findShopCategory } = require('./shop-categories')

const statuses = {
  shops: contentStates, bloggers: ['active', 'archived'], videos: contentStates,
  tasks: ['pending', 'working', 'done'], offers: ['active', 'paused'],
  comments: ['pending', 'approved', 'rejected', 'hidden'],
}
const audit = (tx, action, entityId, actor, now, note = '') => tx.put('logs', { id: randomUUID(), action, entityId, actor, createdAt: now, note })
const revision = (previous, input) => {
  if (previous && previous.updatedAt !== input?.updatedAt) fail('记录已有新修改，请返回刷新后重试', 'CONFLICT')
}
const price = (value, label) => value == null || value === '' ? undefined : number(value, 0, 100000, label)
const sortOrder = [['position', 'asc']]
const createdOrder = [['createdAt', 'desc'], ['_id', 'asc']]

function imageAsset({ media, operator }, uploadId, link, kind, existingId) {
  const externalUrl = imageLink(link)
  if (externalUrl && uploadId) fail('请选择上传图片或使用图片链接')
  if (externalUrl) return { fileId: externalUrl }
  return uploadId ? media.asset(uploadId, kind, operator, existingId) : null
}

function shopRating(value) {
  if (value == null || typeof value === 'string' && !value.trim()) return undefined
  if (typeof value !== 'number' && typeof value !== 'string') fail('店铺评分格式不正确')
  const rating = number(value, 0, 5, '店铺评分')
  if (!Number.isInteger(rating * 10)) fail('店铺评分最多保留一位小数')
  return rating
}

function platformShopTarget(input) {
  if (input === null) return null
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('平台店铺跳转信息格式不正确')
  const appId = required(input.appId, 40, '平台店铺 AppID')
  const path = required(input.path, 1000, '平台店铺页面路径或小程序链接')
  if (!/^wx[a-f0-9]{16}$/i.test(appId)) fail('平台店铺 AppID 格式不正确')
  return { appId, path }
}

function shopFields(input, previous, repo, now) {
  const lat = number(input.lat, -90, 90, '纬度')
  const lng = number(input.lng, -180, 180, '经度')
  const city = required(input.city, 30, '城市')
  const cityCode = text(input.cityCode, 6, '城市编码')
  if (cityCode && !/^\d{6}$/.test(cityCode)) fail('城市编码无效')
  const status = oneOf(input.status, contentStates, '发布状态')
  const checks = Array.from({ length: 4 }, (_, index) => input.checks?.[index] === true)
  const verifyStatus = input.verifyStatus === 'suspect' ? 'suspect' : checks[0] && checks[3] ? 'verified' : 'pending'
  const name = required(input.name, 100, '店铺名称')
  const address = required(input.address, 200, '地址')
  const phone = text(input.phone, 30, '电话')
  const hours = text(input.hours, 120, '营业时间')
  const changed = !previous || input.recheck === true || previous.verifyStatus !== verifyStatus || previous.address !== address ||
    previous.lat !== lat || previous.lng !== lng || previous.phone !== phone || previous.hours !== hours ||
    checks.some((value, index) => value !== Boolean(previous.checks?.[index]))
  return {
    ...previous, id: previous?.id || randomUUID(), name, nameKey: nameKey(name), city, cityCode,
    category: text(input.category, 40, '品类'), address, lat, lng, location: repo.point(lng, lat), phone, hours,
    avgPrice: number(input.avgPrice, 0, 100000, '人均消费'), poiId: text(input.poiId, 128, 'POI 编号'),
    rating: Object.hasOwn(input, 'rating') ? shopRating(input.rating) : previous?.rating,
    platformShop: input.platformShop === undefined ? previous?.platformShop : platformShopTarget(input.platformShop),
    status, checks, verifyStatus, verifyTime: changed ? now : previous?.verifyTime,
    publishedAt: status === 'published' ? (previous?.status === status ? previous.publishedAt || now : now) : '',
    updatedAt: now,
  }
}

async function prepareShop(input, context, loadedShop) {
  const { repo, media, operator, now } = context
  const previous = loadedShop ?? (input.id ? mustFind(await repo.get('shops', input.id), '店铺') : null)
  revision(previous, input)
  const shop = shopFields(input, previous, repo, now)
  const category = await findShopCategory(repo, input.categoryId ?? previous?.categoryId)
  shop.categoryId = category?.id
  if (category) shop.category = category.name
  const [before, offers] = await Promise.all([
    previous ? repo.list('images', { match: { shopId: shop.id } }, { limit: 10, sort: sortOrder }) : [],
    prepareShopOffers(input.offerChanges, shop.id, context),
  ])
  const photos = previous && input.photos === undefined ? before.map(shopPhotoSource) : input.photos
  if (!Array.isArray(photos) || photos.length > 9) fail('每家店铺最多添加 9 张图片')
  if (shop.status === 'published' && !photos.length) fail('发布店铺前请添加至少一张图片')
  const after = await Promise.all(photos.map(async (image, position) => {
    const externalUrl = imageLink(image?.externalUrl)
    if (!image || (externalUrl ? image.uploadId || image.thumbUploadId : !image.uploadId || !image.thumbUploadId)) fail('请检查店铺图片来源')
    const existing = before.find((row) => externalUrl ? row.fileId === externalUrl : row.uploadId === image.uploadId)
    if (existing && (externalUrl || existing.thumbUploadId === image.thumbUploadId)) {
      return existing.position === position ? existing : { ...existing, position, updatedAt: now }
    }
    if (externalUrl) {
      return { id: idFor(shop.id, 'external', externalUrl), shopId: shop.id, fileId: externalUrl, thumbFileId: externalUrl, position, updatedAt: now }
    }
    const full = await media.asset(image.uploadId, 'shop', operator, existing?.uploadId)
    const thumb = await media.asset(image.thumbUploadId, 'thumb', operator, existing?.thumbUploadId)
    return { id: idFor(shop.id, full.id), shopId: shop.id, uploadId: full.id, thumbUploadId: thumb.id, fileId: full.fileId, thumbFileId: thumb.fileId, position, updatedAt: now }
  }))
  if (new Set(after.map(({ id }) => id)).size !== after.length) fail('请移除重复图片')
  const claimId = shop.poiId ? idFor('poi', shop.poiId) : null
  const oldClaimId = previous?.poiId && previous.poiId !== shop.poiId ? idFor('poi', previous.poiId) : null
  return { shop: { ...shop, coverImageId: after[0]?.id || '' }, previous, input, before, after, claimId, oldClaimId, offers }
}

async function checkShop(tx, { shop, previous, input, claimId, offers }) {
  if (previous) revision(mustFind(await tx.get('shops', shop.id), '店铺'), input)
  const occupied = claimId && await tx.get('settings', claimId)
  if (occupied && occupied.shopId !== shop.id) fail('「' + shop.name + '」已收录，请选择已有店铺', 'CONFLICT')
  for (const offer of offers) await checkOffer(tx, offer)
}

async function writeShop(tx, { shop, before, after, claimId, oldClaimId, offers }, context) {
  const { operator, now } = context
  for (const row of before) {
    if (!after.some(({ id }) => id === row.id)) await tx.remove('images', row.id)
  }
  const unchanged = new Set(before)
  for (const row of after) if (!unchanged.has(row)) await tx.put('images', row)
  if (oldClaimId) await tx.remove('settings', oldClaimId)
  if (claimId) await tx.put('settings', { id: claimId, shopId: shop.id })
  await tx.put('shops', shop)
  for (const offer of offers) await writeOffer(tx, offer, context)
  await audit(tx, 'shop.save', shop.id, operator, now, shop.verifyStatus)
}

async function saveShop(input, context) {
  const requestId = text(input.inclusionRequestId, 100, '收录申请编号')
  if (requestId && input.id) fail('请从收录申请中关联已有店铺')
  const staged = await prepareShop(input, context)
  await context.repo.transaction(async (tx) => {
    const task = requestId ? await openShopRequest(tx, requestId) : null
    if (task?.shopId) fail('这条申请已有店铺，请返回申请核对', 'CONFLICT')
    await checkShop(tx, staged)
    await writeShop(tx, staged, context)
    if (task) await tx.put('tasks', { ...task, shopId: staged.shop.id, status: 'working', updatedAt: context.now })
  })
  return { id: staged.shop.id }
}

async function openShopRequest(repo, id) {
  const task = mustFind(await repo.get('tasks', id), '收录申请')
  if (task.kind !== 'request') fail('这条记录不是收录申请')
  if (task.status === 'done') fail('这条申请已经处理', 'CONFLICT')
  return task
}

function mainPlatform(value, previous) {
  const platform = text(value, 40, '来源平台')
  if (['哔哩哔哩', 'B站', 'B 站', 'bilibili'].includes(platform)) return bili.platform
  if (!platform) return previous?.platform || bili.platform
  if (platform === previous?.platform) return previous.platform
  fail('博主来源请选择哔哩哔哩')
}

function profileKey(profile) {
  if (!profile) return ''
  const address = new URL(profile)
  return address.origin + address.pathname.replace(/\/+$/, '')
}

async function prepareBlogger(input, { repo, media, operator, now }) {
  const previous = input.id ? mustFind(await repo.get('bloggers', input.id), '博主') : null
  const name = required(input.name, 80, '博主昵称')
  const status = oneOf(input.status, statuses.bloggers, '博主状态')
  const avatar = await imageAsset({ media, operator }, input.avatarUploadId, input.avatarLink, 'avatar', previous?.avatarUploadId)
  const item = {
    ...previous, id: previous?.id || randomUUID(), name, nameKey: nameKey(name), status,
    platform: mainPlatform(input.platform, previous), bio: text(input.bio, 500, '简介'), profile: url(input.profile, '主页'),
    avatarUploadId: avatar?.id || '', avatarFileId: avatar?.fileId || '', updatedAt: now,
  }
  const key = profileKey(item.profile)
  const oldKey = profileKey(previous?.profile)
  if (key && key !== oldKey) {
    const candidates = await repo.list('bloggers', { like: { profile: key } }, { limit: 40 })
    if (candidates.some((person) => person.id !== item.id && profileKey(person.profile) === key)) fail('该博主已收录，请选择已有博主', 'CONFLICT')
  }
  return { item, previous, input, claimId: key && idFor('blogger-profile', key), oldClaimId: oldKey && oldKey !== key && idFor('blogger-profile', oldKey) }
}

async function checkBlogger(tx, { item, previous, input, claimId, oldClaimId }) {
  if (previous) revision(mustFind(await tx.get('bloggers', item.id), '博主'), input)
  const claim = claimId && await tx.get('settings', claimId)
  if (claim && claim.bloggerId !== item.id) fail('该博主已收录，请选择已有博主', 'CONFLICT')
  const oldClaim = oldClaimId && await tx.get('settings', oldClaimId)
  return oldClaim?.bloggerId === item.id
}

async function writeBlogger(tx, { item, claimId, oldClaimId }, removeOldClaim, { operator, now }) {
  if (removeOldClaim) await tx.remove('settings', oldClaimId)
  if (claimId) await tx.put('settings', { id: claimId, bloggerId: item.id })
  await tx.put('bloggers', item)
  await audit(tx, 'blogger.save', item.id, operator, now)
}

async function saveBlogger(input, context) {
  const staged = await prepareBlogger(input, context)
  await context.repo.transaction(async (tx) => {
    const removeOldClaim = await checkBlogger(tx, staged)
    await writeBlogger(tx, staged, removeOldClaim, context)
  })
  return { id: staged.item.id }
}

async function duplicateVideo(repo, source, exclude) {
  const claim = await repo.get('settings', idFor('video-source', source.key))
  if (claim?.videoId && claim.videoId !== exclude) {
    const found = await repo.get('videos', claim.videoId)
    if (found) return found
  }
  const fragment = source.bv || source.douyin || source.sourceUrl.split('#')[0]
  const rows = await repo.list('videos', { like: { sourceUrl: fragment } }, { limit: 40 })
  return rows.find((row) => row.id !== exclude && bili.normalizedSource(row.sourceUrl).key === source.key)
}

async function prepareVideo(input, { repo, media, operator, now }) {
  const previous = input.id ? mustFind(await repo.get('videos', input.id), '视频') : null
  const status = oneOf(input.status, contentStates, '发布状态')
  const previousSource = previous && bili.normalizedSource(previous.sourceUrl)
  const rawSource = required(input.sourceUrl, 1200, '原视频链接或BV号')
  const source = rawSource === previousSource?.sourceUrl
    ? previousSource
    : bili.normalizedSource(await bili.resolveSource(rawSource))
  const title = status === 'draft' ? text(input.title, 150, '视频标题') : required(input.title, 150, '视频标题')
  const appId = text(input.appId, 40, '目标 AppID')
  const path = text(input.path, 1000, '目标页面路径')
  if ((appId || path) && (!/^wx[a-f0-9]{16}$/i.test(appId) || !path)) fail('请填写有效的 AppID 和视频页面路径')
  if (!Array.isArray(input.shopIds) || input.shopIds.length > 12 || input.shopIds.some((id) => typeof id !== 'string' || !id)) fail('请选择最多 12 家关联店铺')
  const shopIds = [...new Set(input.shopIds)]
  if (status === 'published' && !shopIds.length) fail('发布视频前请至少关联一家店铺')
  const cover = await imageAsset({ media, operator }, input.coverUploadId, input.coverLink, 'video', previous?.coverUploadId)
  if (status === 'published' && !cover) fail('发布前请添加视频封面')
  if (cover?.sourceBv && cover.sourceBv !== source.bv) fail('视频链接已更换，请重新读取视频封面')
  if (previousSource?.key !== source.key && await duplicateVideo(repo, source, previous?.id)) {
    fail('该视频已录入，请打开原记录继续编辑', 'CONFLICT')
  }
  const bilibili = bili.snapshot(input.bilibili, source.bv) || bili.snapshot(previous?.bilibili, source.bv)
  const previousDate = previousSource?.key === source.key ? previous.visitDate : ''
  const visitDate = chinaDate(bilibili?.publishedAt) || day(input.visitDate ?? previousDate, '视频发布日期')
  const video = {
    id: previous?.id || randomUUID(), title, summary: text(input.summary, 500, '视频简介'), status, bloggerId: input.bloggerId || '',
    platform: source.bv ? bili.platform : previous?.platform, sourceUrl: source.sourceUrl, appId, path, visitDate,
    coverUploadId: cover?.id || '', coverFileId: cover?.fileId || '', coverBv: cover?.sourceBv || '', updatedAt: now,
    bilibili,
    publishedAt: status === 'published' ? (previous?.status === status ? previous.publishedAt || now : now) : '',
  }
  const before = previous ? await repo.list('links', { match: { videoId: video.id } }, { limit: 15, sort: sortOrder }) : []
  const claimId = idFor('video-source', source.key)
  const oldClaimId = previousSource && previousSource.key !== source.key ? idFor('video-source', previousSource.key) : ''
  return { video, previous, input, before, shopIds, claimId, oldClaimId }
}

async function checkVideo(tx, staged, blogger, shops) {
  const { video, previous, input, claimId, oldClaimId } = staged
  if (previous) revision(mustFind(await tx.get('videos', video.id), '视频'), input)
  const claim = await tx.get('settings', claimId)
  if (claim && claim.videoId !== video.id) fail('该视频已录入，请打开原记录继续编辑', 'CONFLICT')
  if (video.status === 'published') {
    if (!readyBlogger(blogger)) fail('发布前请选择可公开的博主')
    const missingShop = shops.find((shop) => !readyShop(shop))
    if (missingShop) fail('请先为「' + missingShop.name + '」添加店铺封面并发布')
    for (const shop of shops) number(shop.avgPrice, 0, 100000, '「' + shop.name + '」的人均消费')
  }
  const oldClaim = oldClaimId && await tx.get('settings', oldClaimId)
  return oldClaim?.videoId === video.id
}

async function writeVideo(tx, { video, before, shopIds, claimId, oldClaimId }, removeOldClaim, { operator, now }, ratingsByShop) {
  if (removeOldClaim) await tx.remove('settings', oldClaimId)
  await tx.put('settings', { id: claimId, videoId: video.id })
  const previousLinks = new Map(before.map((link) => [link.shopId, link]))
  for (const row of before) {
    if (!shopIds.includes(row.shopId)) await tx.remove('links', row.id)
  }
  for (const [position, shopId] of shopIds.entries()) {
    const visitRatings = ratingsByShop?.get(shopId) ?? previousLinks.get(shopId)?.visitRatings
    await tx.put('links', { id: idFor(video.id, shopId), videoId: video.id, shopId, position, updatedAt: now,
      ...(visitRatings && Object.keys(visitRatings).length ? { visitRatings } : {}),
    })
  }
  await tx.put('videos', video)
  await audit(tx, 'video.save', video.id, operator, now)
}

async function saveVideo(input, context) {
  const staged = await prepareVideo(input, context)
  const { video, shopIds } = staged
  await context.repo.transaction(async (tx) => {
    const blogger = video.bloggerId ? mustFind(await tx.get('bloggers', video.bloggerId), '博主') : null
    const shops = []
    for (const id of shopIds) shops.push(mustFind(await tx.get('shops', id), '关联店铺'))
    const removeOldClaim = await checkVideo(tx, staged, blogger, shops)
    await writeVideo(tx, staged, removeOldClaim, context)
  })
  return { id: video.id }
}

function shopOption(shop) {
  const { id, name, city, address, status, coverImageId, poiId, avgPrice } = shop
  return { id, name, city, address, status, hasCover: Boolean(coverImageId), poiId, avgPrice }
}

async function matchShop(input, { repo }) {
  const poiId = text(input.poiId, 128, '地图点位编号')
  const claim = poiId && await repo.get('settings', idFor('poi', poiId))
  const existing = claim?.shopId && await repo.get('shops', claim.shopId)
  if (existing) return shopOption(existing)
  const name = required(input.name, 100, '店铺名称')
  const address = required(input.address, 200, '店铺地址')
  const city = text(input.city, 30, '城市')
  const [sameAddress] = await repo.list('shops', { match: { nameKey: nameKey(name), address, ...(city ? { city } : {}) } }, { limit: 1 })
  return sameAddress ? shopOption(sameAddress) : null
}

async function findVideo(input, { repo }) {
  const source = bili.normalizedSource(bili.parseSource(input.source)?.short ? await bili.resolveSource(input.source) : input.source)
  const found = await duplicateVideo(repo, source, text(input.id, 128, '视频编号'))
  return found ? { id: found.id, title: found.title || '未命名视频', status: found.status } : null
}

const visitShopFields = ['category', 'categoryId', 'phone', 'hours', 'avgPrice', 'rating', 'checks', 'verifyStatus']
const visitRatingLevels = [1, 2, 3, 4, 5]

function parseVisitRatings(ratings) {
  if (ratings === undefined) return undefined
  if (!ratings || typeof ratings !== 'object' || Array.isArray(ratings)) fail('探店评价格式无效')
  const result = {}
  if (Object.hasOwn(ratings, 'blogger')) result.blogger = oneOf(ratings.blogger, visitRatingLevels, '博主评价等级')
  if (Object.hasOwn(ratings, 'audience')) result.audience = oneOf(ratings.audience, visitRatingLevels, '网友评价等级')
  return result
}

function shopPhotoSource({ uploadId, thumbUploadId, fileId }) {
  return isExternalImage(fileId) ? { externalUrl: fileId } : { uploadId, thumbUploadId }
}

async function prepareVisitShop(row, visitStatus, context) {
  const { repo } = context
  const publishing = visitStatus === 'published'
  if (!row.id) {
    if (await matchShop(row, context)) fail('「' + row.name + '」已收录，请选择已有店铺', 'CONFLICT')
    const staged = await prepareShop({ ...row, status: row.status ?? (publishing ? 'published' : 'draft') }, context)
    return { id: staged.shop.id, staged }
  }

  const existing = mustFind(await repo.get('shops', row.id), '关联店铺')
  const details = row.details
  const edits = details !== undefined
  if (edits && (!details || typeof details !== 'object' || Array.isArray(details))) fail('店铺资料格式不正确')
  const hasDealChanges = Object.hasOwn(row, 'platformShop') || Object.hasOwn(row, 'offerChanges')
  if (edits || hasDealChanges) revision(existing, row)
  const status = details?.status ?? (publishing && existing.status === 'draft' ? 'published' : existing.status)
  if (publishing && status === 'archived') fail('「' + existing.name + '」已下架，请先恢复发布')
  const replacesPhotos = edits ? Object.hasOwn(row, 'photos') : Boolean(row.photos?.length)
  if (!edits && !hasDealChanges && !replacesPhotos && status === existing.status) return { id: existing.id }

  const photos = replacesPhotos ? row.photos : undefined
  const changes = Object.fromEntries(visitShopFields.filter((field) => details && Object.hasOwn(details, field)).map((field) => [field, details[field]]))
  const staged = await prepareShop({ ...existing, ...changes, status, photos, offerChanges: row.offerChanges,
    platformShop: row.platformShop,
  }, context, existing)
  return { id: existing.id, staged }
}

async function saveVisit(input, context) {
  const { repo, operator, now } = context
  const requestId = idFor('visit-submit', operator, required(input.requestId, 100, '录入请求编号'))
  const previousAttempt = await repo.get('settings', requestId)
  if (previousAttempt) return { id: previousAttempt.videoId }
  const status = oneOf(input.video?.status, ['draft', 'published', 'archived'], '录入状态')
  if (!Array.isArray(input.shops) || input.shops.length > 12) fail('请选择最多 12 家关联店铺')
  if (input.shops.some((row) => !row || typeof row !== 'object')) fail('请检查关联店铺')
  const linked = new Set(input.shops.filter((row) => row.id).map((row) => row.id))
  const requestedPlaces = new Set(input.shops.filter((row) => !row.id).map((row) => row.poiId))
  if (linked.size + requestedPlaces.size !== input.shops.length || requestedPlaces.has(undefined) || requestedPlaces.has('')) {
    fail('请检查重复店铺并从腾讯地图选择新增店铺')
  }
  const shopRatings = input.shops.map((row) => parseVisitRatings(row.visitRatings))
  const bloggerId = text(input.blogger?.id, 128, '博主编号')
  const [createdBlogger, shops] = await Promise.all([
    input.blogger && !bloggerId ? prepareBlogger({ ...input.blogger, status: 'active' }, context) : null,
    Promise.all(input.shops.map((row) => prepareVisitShop(row, status, context))),
  ])
  const video = await prepareVideo({ ...input.video, bloggerId: createdBlogger?.item.id || bloggerId, shopIds: shops.map(({ id }) => id) }, context)
  const ratingsByShop = new Map(shops.map(({ id }, index) => [id, shopRatings[index]]))
  return repo.transaction(async (tx) => {
    // 云数据库事务一次只处理一个请求，检查和写入都需等待上一条完成。
    const completed = await tx.get('settings', requestId)
    if (completed) return { id: completed.videoId }
    const removeOldProfile = createdBlogger && await checkBlogger(tx, createdBlogger)
    const blogger = createdBlogger?.item || (bloggerId ? mustFind(await tx.get('bloggers', bloggerId), '博主') : null)
    const references = []
    for (const { id, staged } of shops) {
      if (staged) await checkShop(tx, staged)
      references.push(staged ? staged.shop : mustFind(await tx.get('shops', id), '关联店铺'))
    }
    const removeOldClaim = await checkVideo(tx, video, blogger, references)
    if (createdBlogger) await writeBlogger(tx, createdBlogger, removeOldProfile, context)
    for (const { staged } of shops) {
      if (staged) await writeShop(tx, staged, context)
    }
    await writeVideo(tx, video, removeOldClaim, context, ratingsByShop)
    await tx.put('settings', { id: requestId, videoId: video.video.id, createdAt: now })
    return { id: video.video.id }
  })
}

function validOffer(offer, now) {
  return offer.status === 'active' && /^wx[a-f0-9]{16}$/i.test(offer.appId) && Boolean(offer.path) &&
    (!offer.expireAt || Date.parse(offer.expireAt + 'T23:59:59+08:00') > Date.parse(now))
}

function offerFields(input, now) {
  const item = {
    id: input.id || randomUUID(), shopId: input.shopId, platform: 'meituan',
    title: required(input.title, 100, '套餐名称'), price: number(input.price, 0, 100000, '现价'), originalPrice: price(input.originalPrice, '原价'),
    appId: text(input.appId, 40, '目标 AppID'), path: text(input.path, 1000, '套餐路径'),
    expireAt: day(input.expireAt, '有效期'), status: oneOf(input.status, statuses.offers, '套餐状态'), updatedAt: now,
  }
  if (item.status === 'active' && !validOffer(item, now)) fail('启用前请检查跳转信息和有效期')
  return item
}

async function prepareOffer(input, context, shopId) {
  const { repo, now } = context
  const item = offerFields(input, now)
  const previous = input.id ? mustFind(await repo.get('offers', input.id), '套餐') : null
  if (previous && shopId && previous.shopId !== shopId) fail('只能编辑当前店铺的套餐', 'CONFLICT')
  revision(previous, input)
  if (Object.hasOwn(input, 'photoUploadId') || Object.hasOwn(input, 'photoLink')) {
    const photo = await imageAsset(context, input.photoUploadId, input.photoLink, 'offer', previous?.photoUploadId)
    item.photoFileId = photo?.fileId || ''
    item.photoUploadId = photo?.id || ''
  } else if (previous?.photoFileId) {
    item.photoFileId = previous.photoFileId
    item.photoUploadId = previous.photoUploadId
  }
  if (!item.photoFileId) fail('请为「' + item.title + '」添加套餐图片')
  return { item, input }
}

async function prepareShopOffers(changes, shopId, context) {
  if (changes === undefined) return []
  if (!Array.isArray(changes) || changes.length > 20 || changes.some((offer) => !offer || typeof offer !== 'object' || Array.isArray(offer))) {
    fail('请检查套餐，一次最多保存 20 个套餐变更')
  }
  const existingIds = changes.flatMap(({ id }) => id ? [id] : [])
  if (new Set(existingIds).size !== existingIds.length) fail('请移除重复的套餐变更')
  return Promise.all(changes.map((offer) => prepareOffer({ ...offer, shopId }, context, shopId)))
}

async function checkOffer(tx, { item, input }) {
  if (input.id) revision(mustFind(await tx.get('offers', item.id), '套餐'), input)
}

async function writeOffer(tx, { item }, { operator, now }) {
  await tx.put('offers', item)
  await audit(tx, 'offer.save', item.id, operator, now)
}

async function saveOffer(input, context) {
  const { repo } = context
  const staged = await prepareOffer(input, context)
  await repo.transaction(async (tx) => {
    await checkOffer(tx, staged)
    mustFind(await tx.get('shops', staged.item.shopId), '店铺')
    await writeOffer(tx, staged, context)
  })
  return { id: staged.item.id }
}

async function importOffers(input, { repo, operator, now }) {
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 20) fail('每批请提交 1–20 个套餐')
  const entries = input.rows.map((row) => {
    const item = offerFields({ ...row, id: idFor('offer', row.shopId, row.title), status: 'paused' }, now)
    const photoFileId = imageLink(row.photoLink)
    if (!photoFileId) fail('请为「' + item.title + '」填写套餐图片链接')
    return { ...item, photoFileId, photoUploadId: '' }
  })
  await repo.transaction(async (tx) => {
    for (const shopId of new Set(entries.map(({ shopId }) => shopId))) mustFind(await tx.get('shops', shopId), '店铺')
    for (const item of entries) {
      const previous = await tx.get('offers', item.id)
      await tx.put('offers', { ...previous, ...item })
    }
    await audit(tx, 'offer.import', 'meituan', operator, now, String(entries.length))
  })
  return { count: entries.length }
}

async function reviewTask(input, context) {
  const { repo, operator, now } = context
  const status = oneOf(input.status, ['working', 'done'], '处理状态')
  const selectedShopId = text(input.shopId, 80, '店铺编号')
  let approvedShop
  if (status === 'done' && input.outcome === 'accepted') {
    const shop = mustFind(await repo.get('shops', required(selectedShopId, 80, '店铺编号')), '店铺')
    if (!(await shopGraph(repo, [shop])).shops.length) fail('请为店铺关联已发布的探店视频，并确认店铺可公开查看')
    approvedShop = shop
  }
  let stagedShop
  if (status === 'done' && input.shopUpdate) {
    const task = mustFind(await repo.get('tasks', input.id), '待办')
    if (task.status === 'done') fail('这条待办已经处理', 'CONFLICT')
    if (task.kind === 'feedback' && task.shopId) {
      const existing = mustFind(await repo.get('shops', task.shopId), '店铺')
      const patch = input.shopUpdate
      revision(existing, patch)
      const status = patch.archive === true ? 'archived' : patch.status ?? existing.status
      stagedShop = await prepareShop({ ...existing, ...patch, id: existing.id, status, recheck: true }, context, existing)
    }
  }
  await repo.transaction(async (tx) => {
    const task = mustFind(await tx.get('tasks', input.id), '待办')
    if (task.status === 'done') fail('这条待办已经处理', 'CONFLICT')
    if (input.updatedAt !== undefined) revision(task, input)
    if (task.kind === 'request' && (input.publicReply !== undefined || input.outcome !== undefined || selectedShopId)) {
      const outcome = status === 'done' ? oneOf(input.outcome, ['accepted', 'declined'], '收录结果') : undefined
      const publicReply = status === 'done' ? required(input.publicReply, 500, '给申请人的回复') : text(input.publicReply, 500, '给申请人的回复')
      if (selectedShopId) {
        const shop = mustFind(await tx.get('shops', selectedShopId), '店铺')
        if (approvedShop && shop.updatedAt !== approvedShop.updatedAt) fail('店铺已有修改，请重试', 'CONFLICT')
      }
      await tx.put('tasks', { ...task, shopId: selectedShopId || task.shopId, status, outcome, publicReply,
        reviewedAt: now, reviewedBy: operator, updatedAt: now })
      await audit(tx, 'task.review', task.id, operator, now, outcome || status)
      return
    }
    if (input.outcome !== undefined || selectedShopId) fail('请在收录申请中设置收录结果')
    const resolution = status === 'done' ? required(input.resolution, 500, '处理说明') : text(input.resolution, 500, '处理说明')
    if (stagedShop) {
      if (task.kind !== 'feedback' || task.shopId !== stagedShop.shop.id) fail('待办关联店铺已变化，请重新打开', 'CONFLICT')
      await checkShop(tx, stagedShop)
      await writeShop(tx, stagedShop, context)
    }
    await tx.put('tasks', { ...task, status, resolution, reviewedAt: now, reviewedBy: operator, updatedAt: now })
    await audit(tx, 'task.review', task.id, operator, now, resolution)
  })
  return { id: input.id }
}

async function reviewComment(input, { repo, operator, now }) {
  const status = oneOf(input.status, ['approved', 'rejected', 'hidden'], '审核状态')
  await repo.transaction(async (tx) => {
    const comment = mustFind(await tx.get('comments', input.id), '评论')
    revision(comment, input)
    await tx.put('comments', { ...comment, status, reviewedBy: operator, reviewedAt: now, updatedAt: now })
    await audit(tx, 'comment.review', comment.id, operator, now, status)
  })
  return { id: input.id }
}

const listFields = {
  shops: ['name', 'city', 'category', 'avgPrice', 'verifyStatus', 'status', 'coverImageId'],
  bloggers: ['name', 'status', 'avatarFileId'],
  videos: ['title', 'status', 'bloggerId', 'coverFileId', 'visitDate', 'bilibili'],
  offers: ['title', 'status', 'shopId', 'price', 'photoFileId'],
  tasks: ['name', 'city', 'status', 'kind', 'type', 'note', 'outcome'],
  comments: ['name', 'body', 'status'],
}

async function adminList(input, { repo, media }) {
  const section = oneOf(input.section, Object.keys(statuses), '管理模块')
  const paging = page(input)
  const status = input.status ? oneOf(input.status, statuses[section], '状态') : undefined
  const appliedFilters = {}
  if (section === 'shops' && input.verifyStatus) {
    appliedFilters.verifyStatus = oneOf(input.verifyStatus, ['pending', 'verified', 'suspect'], '核验状态')
  }
  if (section === 'videos' && input.bloggerId) appliedFilters.bloggerId = required(input.bloggerId, 128, '博主编号')
  const filter = { match: { ...(status ? { status } : {}), ...appliedFilters } }
  const query = text(input.query, 60, '查询词')
  const field = { shops: 'name', bloggers: 'name', videos: 'title', offers: 'title', tasks: 'name', comments: 'body' }[section]
  if (query) filter.like = { [field]: query }
  const rows = await repo.list(section, filter, {
    ...paging, limit: paging.limit + 1, sort: section === 'tasks' || section === 'comments' ? createdOrder : undefined,
    fields: input.compact === true ? listFields[section] : undefined,
  })
  const items = rows.slice(0, paging.limit)
  const next = rows.length > paging.limit ? paging.offset + paging.limit : null
  if (!items.length || !['shops', 'bloggers', 'videos', 'offers'].includes(section)) return { rows: items, next, appliedFilters }

  const covers = section === 'shops' ? byId(await related(repo, 'images', '_id', items.map(({ coverImageId }) => coverImageId))) : null
  const bloggers = section === 'videos' ? byId(await related(repo, 'bloggers', '_id', items.map(({ bloggerId }) => bloggerId))) : null
  const shops = section === 'offers' ? byId(await related(repo, 'shops', '_id', items.map(({ shopId }) => shopId))) : null
  const fileIds = items.map((row) => {
    if (section === 'bloggers') return row.avatarFileId
    if (section === 'videos') return row.coverFileId
    if (section === 'offers') return row.photoFileId
    const cover = covers.get(row.coverImageId)
    return cover?.thumbFileId || cover?.fileId
  })
  const urls = await media.urls(bloggers ? fileIds.concat(Array.from(bloggers.values(), ({ avatarFileId }) => avatarFileId)) : fileIds)
  return {
    rows: items.map((row, index) => {
      const fileId = fileIds[index]
      const thumbnail = fileId ? { thumbnail: urls[fileId] || '', thumbnailFileId: isExternalImage(fileId) ? undefined : fileId } : {}
      if (shops) return { ...row, ...thumbnail, shopName: shops.get(row.shopId)?.name || '' }
      if (!bloggers) return { ...row, ...thumbnail }
      const author = bloggers.get(row.bloggerId)
      const blogger = author ? {
        name: author.name, avatar: urls[author.avatarFileId] || '',
        avatarFileId: isExternalImage(author.avatarFileId) ? undefined : author.avatarFileId,
      } : null
      const { bilibili, ...record } = row
      return { ...record, ...thumbnail, ...bili.videoCardDetails({ visitDate: row.visitDate, bilibili }), blogger }
    }),
    next, appliedFilters,
  }
}

function managedOffer(item, urls) {
  return { ...item, photoLink: isExternalImage(item.photoFileId) ? item.photoFileId : '', photo: urls[item.photoFileId] || '' }
}

async function adminRecord(input, { repo, media }) {
  const section = oneOf(input.section, Object.keys(statuses), '管理模块')
  const item = mustFind(await repo.get(section, input.id), '记录')
  if (section === 'shops') {
    const [photos, offers] = await Promise.all([
      repo.list('images', { match: { shopId: item.id } }, { sort: sortOrder, limit: 10 }),
      input.includeOffers === true ? repo.list('offers', { match: { shopId: item.id } }, { limit: 100 }) : [],
    ])
    const links = await media.urls([...photos.map(({ thumbFileId }) => thumbFileId), ...offers.map(({ photoFileId }) => photoFileId)])
    return { ...item, photos: photos.map((row) => ({ ...shopPhotoSource(row), url: links[row.thumbFileId] || '' })),
      ...(input.includeOffers === true ? { offers: offers.map((offer) => managedOffer(offer, links)) } : {}),
    }
  }
  if (section === 'videos') {
    const links = await repo.list('links', { match: { videoId: item.id } }, { sort: sortOrder, limit: 15 })
    const coverLink = isExternalImage(item.coverFileId) ? item.coverFileId : ''
    const shopIds = links.map(({ shopId }) => shopId)
    const visit = input.includeVisitDetails === true
    const [urls, blogger, shops] = await Promise.all([
      media.urls([item.coverFileId]),
      visit && item.bloggerId ? repo.get('bloggers', item.bloggerId) : undefined,
      visit ? related(repo, 'shops', '_id', shopIds) : [],
    ])
    const result = { ...item, shopIds, coverLink, coverUrl: urls[item.coverFileId] || '' }
    if (!visit) return result
    const shopsById = byId(shops)
    const visitShops = links.flatMap(({ shopId, visitRatings }) => shopsById.has(shopId)
      ? [{ ...shopOption(shopsById.get(shopId)), ...(visitRatings ? { visitRatings } : {}) }] : [])
    return { ...result, visitBlogger: blogger, visitShops }
  }
  if (section === 'bloggers') {
    const avatarLink = isExternalImage(item.avatarFileId) ? item.avatarFileId : ''
    return { ...item, avatarLink, avatar: (await media.urls([item.avatarFileId]))[item.avatarFileId] || '' }
  }
  if (section === 'offers') {
    const [shop, urls] = await Promise.all([repo.get('shops', item.shopId), media.urls([item.photoFileId])])
    return { ...managedOffer(item, urls), shop: shop ? shopOption(shop) : undefined }
  }
  return item
}

const operations = {
  adminCreateShopCategory,
  adminList, adminRecord, adminSaveShop: saveShop, adminSaveBlogger: saveBlogger, adminSaveVideo: saveVideo,
  adminSaveOffer: saveOffer, adminImportOffers: importOffers, adminReviewTask: reviewTask, adminReviewComment: reviewComment,
  async adminOptions(input, { repo }) {
    const type = oneOf(input.type, ['shops', 'bloggers'], '候选类型')
    const paging = page(input, 40)
    const query = text(input.query, 60, '名称')
    const rows = await repo.list(type, query ? { like: { name: query } } : {}, {
      ...paging, limit: paging.limit + 1, sort: [['name', 'asc'], ['_id', 'asc']],
      fields: type === 'shops' ? ['name', 'city', 'address', 'status', 'coverImageId', 'poiId', 'avgPrice'] : ['name', 'platform', 'profile', 'status'],
    })
    return {
      rows: rows.slice(0, paging.limit).map((row) => type === 'shops' ? shopOption(row) : {
        id: row.id, name: row.name, platform: row.platform, profile: row.profile, status: row.status, authorized: readyBlogger(row),
      }),
      next: rows.length > paging.limit ? paging.offset + paging.limit : null,
    }
  },
  adminSaveVisit: saveVisit,
  adminFindVisit: findVideo,
  adminMatchPoi: matchShop,
  adminBiliVideo: (input, { now }) => bili.videoInfo(input, undefined, now),
  async adminBiliCover(input, { media, operator }) {
    const source = input.bv ? bili.parseSource(input.bv)?.bv : ''
    if (input.bv && !source) fail('B站视频编号无效')
    return media.importVideoCover(await bili.readCover(input.url), operator, source)
  },
  async adminReadBiliCover({ url }) {
    const image = await bili.readCover(url)
    // Base64 plus the response envelope must fit the mini program's 1 MB limit.
    if (image.length > 700 * 1024) fail('B站封面体积过大，请从相册添加')
    const extension = image[0] === 0xff ? 'jpg' : image[0] === 0x89 ? 'png' : 'webp'
    return { base64: image.toString('base64'), extension }
  },
  async adminSettings(_, { repo }) { return { meituan: (await repo.get('settings', 'app'))?.meituan === true } },
  async adminSetMeituan(input, { repo, operator, now }) {
    return repo.transaction(async (tx) => {
      const settings = await tx.get('settings', 'app')
      await tx.put('settings', { ...settings, id: 'app', meituan: input.enabled === true })
      await audit(tx, 'offer.platform', 'meituan', operator, now)
      return { enabled: input.enabled === true }
    })
  },
  adminPoi: (input, { poiKey }) => poi(input, poiKey),
  async adminCacheMapCover(input, { repo, media, now }) {
    const shop = await repo.get('shops', required(input.shopId, 80, '店铺编号'))
    if (!readyShop(shop)) fail('店铺尚未发布', 'NOT_FOUND')
    const image = await repo.get('images', shop.coverImageId)
    const id = mapCoverKey(image)
    if (!id || image.thumbFileId !== input.sourceUrl) fail('店铺封面已更换或来源不匹配', 'CONFLICT')
    const existing = await repo.get('settings', id)
    if (existing?.fileId) return { fileId: existing.fileId }
    const fileId = await media.storeMapCover(input.base64, id)
    await repo.put('settings', { id, fileId, updatedAt: now })
    return { fileId }
  },
  adminPrepareUpload(input, { media, operator }) {
    const sourceBv = input.sourceBv ? bili.parseSource(input.sourceBv)?.bv : ''
    if (input.sourceBv && (input.kind !== 'video' || !sourceBv)) fail('B站视频编号无效')
    return media.prepare({ ...input, sourceBv }, operator)
  },
  adminCompleteUpload: ({ id }, { media, operator }) => media.complete(id, operator),
}

module.exports = { operations, readyShop, readyBlogger, validOffer }
