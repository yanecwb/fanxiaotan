const { randomUUID } = require('node:crypto')
const { fail, text, required, oneOf, number, url, day, page, idFor, nameKey, mustFind, contentStates } = require('./validation')
const { poi } = require('./tencent-location')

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

function readyShop(shop) { return shop?.status === 'published' && Boolean(shop.coverImageId) }
function readyBlogger(blogger) { return blogger?.status === 'active' && Boolean(blogger.ownContent || blogger.evidence) }

function shopFields(input, previous, repo, now) {
  const lat = number(input.lat, -90, 90, '纬度')
  const lng = number(input.lng, -180, 180, '经度')
  const city = required(input.city, 30, '城市')
  const cityCode = text(input.cityCode, 6, '城市编码')
  if (cityCode && !/^\d{6}$/.test(cityCode)) fail('城市编码无效')
  const status = oneOf(input.status, contentStates, '发布状态')
  const checks = Array.from({ length: 4 }, (_, index) => input.checks?.[index] === true)
  const verifyStatus = input.verifyStatus === 'suspect' ? 'suspect' : checks[0] && checks[3] ? 'verified' : 'pending'
  const name = required(input.name, 100, '门店名称')
  const address = required(input.address, 200, '地址')
  const phone = text(input.phone, 30, '电话')
  const hours = text(input.hours, 120, '营业时间')
  const changed = !previous || input.recheck === true || previous.verifyStatus !== verifyStatus || previous.address !== address ||
    previous.lat !== lat || previous.lng !== lng || previous.phone !== phone || previous.hours !== hours ||
    checks.some((value, index) => value !== Boolean(previous.checks?.[index]))
  return {
    ...previous, id: previous?.id || randomUUID(), name, nameKey: nameKey(name), city, cityCode,
    category: text(input.category, 40, '品类'), address, lat, lng, location: repo.point(lng, lat), phone, hours,
    avgPrice: price(input.avgPrice, '人均消费'), poiId: text(input.poiId, 128, 'POI 编号'),
    status, checks, verifyStatus, verifyTime: changed ? now : previous?.verifyTime,
    publishedAt: status === 'published' ? (previous?.status === status ? previous.publishedAt || now : now) : '',
    updatedAt: now,
  }
}

async function saveShop(input, { repo, media, operator, now }) {
  if (!Array.isArray(input.photos) || input.photos.length > 9) fail('每家门店最多添加 9 张图片')
  const previous = input.id ? mustFind(await repo.get('shops', input.id), '门店') : null
  revision(previous, input)
  const shop = shopFields(input, previous, repo, now)
  const before = previous ? await repo.list('images', { match: { shopId: shop.id } }, { limit: 10, sort: sortOrder }) : []
  const unique = new Set(input.photos.map((image) => image?.uploadId))
  if (unique.size !== input.photos.length || unique.has(undefined)) fail('请检查图片顺序和重复项')
  if (shop.status === 'published' && !input.photos.length) fail('发布门店前请上传至少一张图片')
  const after = await Promise.all(input.photos.map(async (image, position) => {
    const existing = before.find(({ uploadId }) => uploadId === image.uploadId)
    const full = await media.asset(image.uploadId, 'shop', operator, existing?.uploadId)
    const thumb = await media.asset(image.thumbUploadId, 'thumb', operator, existing?.thumbUploadId)
    return { id: idFor(shop.id, full.id), shopId: shop.id, uploadId: full.id, thumbUploadId: thumb.id, fileId: full.fileId, thumbFileId: thumb.fileId, position, updatedAt: now }
  }))
  const claimId = shop.poiId ? idFor('poi', shop.poiId) : null
  const oldClaimId = previous?.poiId && previous.poiId !== shop.poiId ? idFor('poi', previous.poiId) : null
  await repo.transaction(async (tx) => {
    if (previous) revision(mustFind(await tx.get('shops', shop.id), '门店'), input)
    if (claimId) {
      const occupied = await tx.get('settings', claimId)
      if (occupied && occupied.shopId !== shop.id) fail('该地图点位已有门店，请编辑原记录', 'CONFLICT')
    }
    for (const row of before) if (!after.some(({ id }) => id === row.id)) await tx.remove('images', row.id)
    for (const row of after) await tx.put('images', row)
    if (oldClaimId) await tx.remove('settings', oldClaimId)
    if (claimId) await tx.put('settings', { id: claimId, shopId: shop.id })
    await tx.put('shops', { ...shop, coverImageId: after[0]?.id || '' })
    await audit(tx, 'shop.save', shop.id, operator, now, shop.verifyStatus)
  })
  return { id: shop.id }
}

async function saveBlogger(input, { repo, media, operator, now }) {
  const previous = input.id ? mustFind(await repo.get('bloggers', input.id), '博主') : null
  const name = required(input.name, 80, '博主昵称')
  const status = oneOf(input.status, statuses.bloggers, '博主状态')
  const evidence = text(input.evidence, 1000, '授权凭证')
  if (status === 'active' && input.ownContent !== true && !evidence) fail('请填写第三方内容授权凭证')
  const avatar = input.avatarUploadId ? await media.asset(input.avatarUploadId, 'avatar', operator, previous?.avatarUploadId) : null
  const item = {
    id: previous?.id || randomUUID(), name, nameKey: nameKey(name), status, ownContent: input.ownContent === true, evidence,
    platform: required(input.platform, 40, '来源平台'), bio: text(input.bio, 500, '简介'), profile: url(input.profile, '主页'),
    avatarUploadId: avatar?.id || '', avatarFileId: avatar?.fileId || '', updatedAt: now,
  }
  await repo.transaction(async (tx) => {
    if (previous) revision(mustFind(await tx.get('bloggers', item.id), '博主'), input)
    await tx.put('bloggers', item)
    await audit(tx, 'blogger.save', item.id, operator, now)
  })
  return { id: item.id }
}

async function saveVideo(input, { repo, media, operator, now }) {
  const previous = input.id ? mustFind(await repo.get('videos', input.id), '视频') : null
  const status = oneOf(input.status, contentStates, '发布状态')
  const title = required(input.title, 150, '视频标题')
  const sourceUrl = url(input.sourceUrl, '原视频链接', true)
  const appId = text(input.appId, 40, '目标 AppID')
  const path = text(input.path, 1000, '目标页面路径')
  if ((appId || path) && (!/^wx[a-f0-9]{16}$/i.test(appId) || !path)) fail('请填写有效的 AppID 和视频页面路径')
  if (!Array.isArray(input.shopIds) || input.shopIds.length > 12 || input.shopIds.some((id) => typeof id !== 'string' || !id)) fail('请选择最多 12 家关联门店')
  const shopIds = [...new Set(input.shopIds)]
  if (status === 'published' && !shopIds.length) fail('发布视频前请至少关联一家门店')
  const cover = await media.asset(input.coverUploadId, 'video', operator, previous?.coverUploadId)
  const video = {
    id: previous?.id || randomUUID(), title, summary: text(input.summary, 500, '视频简介'), status, bloggerId: input.bloggerId,
    platform: required(input.platform, 40, '视频平台'), sourceUrl, appId, path, visitDate: day(input.visitDate, '探店日期'),
    coverUploadId: cover.id, coverFileId: cover.fileId, updatedAt: now,
    publishedAt: status === 'published' ? (previous?.status === status ? previous.publishedAt || now : now) : '',
  }
  const before = previous ? await repo.list('links', { match: { videoId: video.id } }, { limit: 15, sort: sortOrder }) : []
  await repo.transaction(async (tx) => {
    if (previous) revision(mustFind(await tx.get('videos', video.id), '视频'), input)
    const blogger = mustFind(await tx.get('bloggers', video.bloggerId), '博主')
    const shops = await Promise.all(shopIds.map(async (id) => mustFind(await tx.get('shops', id), '关联门店')))
    if (status === 'published' && (!readyBlogger(blogger) || shops.some((shop) => !readyShop(shop)))) fail('请确认博主授权，并先发布所有关联门店')
    for (const row of before) if (!shopIds.includes(row.shopId)) await tx.remove('links', row.id)
    for (const [position, shopId] of shopIds.entries()) {
      await tx.put('links', { id: idFor(video.id, shopId), videoId: video.id, shopId, position, updatedAt: now })
    }
    await tx.put('videos', video)
    await audit(tx, 'video.save', video.id, operator, now)
  })
  return { id: video.id }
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

async function saveOffer(input, { repo, operator, now }) {
  const item = offerFields(input, now)
  await repo.transaction(async (tx) => {
    if (input.id) revision(mustFind(await tx.get('offers', input.id), '套餐'), input)
    mustFind(await tx.get('shops', item.shopId), '门店')
    await tx.put('offers', item)
    await audit(tx, 'offer.save', item.id, operator, now)
  })
  return { id: item.id }
}

async function importOffers(input, { repo, operator, now }) {
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 20) fail('每批请提交 1–20 个套餐')
  const entries = input.rows.map((row) => offerFields({ ...row, id: idFor('offer', row.shopId, row.title), status: 'paused' }, now))
  await repo.transaction(async (tx) => {
    for (const shopId of new Set(entries.map(({ shopId }) => shopId))) mustFind(await tx.get('shops', shopId), '门店')
    for (const item of entries) await tx.put('offers', item)
    await audit(tx, 'offer.import', 'meituan', operator, now, String(entries.length))
  })
  return { count: entries.length }
}

async function reviewTask(input, { repo, operator, now }) {
  const status = oneOf(input.status, ['working', 'done'], '处理状态')
  const resolution = status === 'done' ? required(input.resolution, 500, '处理说明') : text(input.resolution, 500, '处理说明')
  await repo.transaction(async (tx) => {
    const task = mustFind(await tx.get('tasks', input.id), '待办')
    if (task.status === 'done') fail('这条待办已经处理', 'CONFLICT')
    if (status === 'done' && task.shopId && input.shopUpdate) {
      const existing = mustFind(await tx.get('shops', task.shopId), '门店')
      const patch = input.shopUpdate
      revision(existing, patch)
      const shop = shopFields({ ...existing, address: patch.address, phone: patch.phone, lat: patch.lat, lng: patch.lng,
        status: patch.archive === true ? 'archived' : existing.status, checks: patch.checks, verifyStatus: patch.verifyStatus, recheck: true }, existing, tx, now)
      await tx.put('shops', shop)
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

async function adminList(input, { repo }) {
  const section = oneOf(input.section, Object.keys(statuses), '管理模块')
  const paging = page(input)
  const status = input.status ? oneOf(input.status, statuses[section], '状态') : undefined
  const filter = status ? { match: { status } } : {}
  const query = text(input.query, 60, '查询词')
  const field = { shops: 'name', bloggers: 'name', videos: 'title', offers: 'title', tasks: 'name', comments: 'body' }[section]
  if (query) filter.like = { [field]: query }
  const rows = await repo.list(section, filter, { ...paging, limit: paging.limit + 1, sort: section === 'tasks' || section === 'comments' ? createdOrder : undefined })
  return { rows: rows.slice(0, paging.limit), next: rows.length > paging.limit ? paging.offset + paging.limit : null }
}

async function adminRecord(input, { repo, media }) {
  const section = oneOf(input.section, Object.keys(statuses), '管理模块')
  const item = mustFind(await repo.get(section, input.id), '记录')
  if (section === 'shops') {
    const photos = await repo.list('images', { match: { shopId: item.id } }, { sort: sortOrder, limit: 10 })
    const links = await media.urls(photos.map(({ thumbFileId }) => thumbFileId))
    return { ...item, photos: photos.map(({ uploadId, thumbUploadId, thumbFileId }) => ({ uploadId, thumbUploadId, url: links[thumbFileId] || '' })) }
  }
  if (section === 'videos') {
    const links = await repo.list('links', { match: { videoId: item.id } }, { sort: sortOrder, limit: 15 })
    return { ...item, shopIds: links.map(({ shopId }) => shopId), coverUrl: (await media.urls([item.coverFileId]))[item.coverFileId] || '' }
  }
  if (section === 'bloggers') return { ...item, avatar: (await media.urls([item.avatarFileId]))[item.avatarFileId] || '' }
  return item
}

const operations = {
  adminList, adminRecord, adminSaveShop: saveShop, adminSaveBlogger: saveBlogger, adminSaveVideo: saveVideo,
  adminSaveOffer: saveOffer, adminImportOffers: importOffers, adminReviewTask: reviewTask, adminReviewComment: reviewComment,
  async adminOptions(input, { repo }) {
    const type = oneOf(input.type, ['shops', 'bloggers'], '候选类型')
    const paging = page(input, 40)
    const query = text(input.query, 60, '名称')
    const rows = await repo.list(type, query ? { like: { name: query } } : {}, { ...paging, limit: paging.limit + 1, sort: [['name', 'asc'], ['_id', 'asc']] })
    return { rows: rows.slice(0, paging.limit).map(({ id, name, city, platform }) => ({ id, name, city, platform })), next: rows.length > paging.limit ? paging.offset + paging.limit : null }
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
  adminPrepareUpload: (input, { media, operator }) => media.prepare(input, operator),
  adminCompleteUpload: ({ id }, { media, operator }) => media.complete(id, operator),
}

module.exports = { operations, readyShop, readyBlogger, validOffer }
