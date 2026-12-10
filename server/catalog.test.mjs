import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import test from 'node:test'
import { chinaDate, chinaDateTime } from '../shared/domain.ts'
import { distanceInMeters, formatDistance } from '../shared/geo-distance.ts'
import { cameraFrame, cameraStops, fitMapBounds, placeCovers, projectMapPoint, viewportCamera } from '../shared/map-layout.ts'
import { catalog } from '../cloudfunctions/explore/catalog.js'
import { operations } from '../cloudfunctions/explore/operations.js'
import { ensureMyProfile, profiles } from '../cloudfunctions/explore/profiles.js'
import { idFor } from '../cloudfunctions/explore/validation.js'
import { verifyLoginCode } from '../cloudfunctions/explore/wechat-login.js'
import { createMedia } from '../cloudfunctions/explore/media.js'
import { districtOutline, poi } from '../cloudfunctions/explore/tencent-location.js'
import { normalizedSource, videoInfo } from '../cloudfunctions/explore/bilibili.js'
import { cityOverviewMaxAge, parseCitySnapshot } from '../src/lib/map-overview-prefetch.ts'
import { appTabBarHeight } from '../src/lib/layout.ts'
import { createMapDataLoader } from '../src/lib/map-data.ts'
import { createMapCoverQueue } from '../src/lib/map-cover.ts'

test('拖动后的相邻视野复用进行中的地图请求，切换分类或刷新不读旧数据', async () => {
  const requests = []
  const loader = createMapDataLoader((layer, filter, bounds) => {
    const { promise, resolve } = Promise.withResolvers()
    requests.push({ layer, filter, bounds, resolve })
    return promise
  })
  const mapReply = { shops: [], cities: [], next: null, total: 0 }
  const bounds = { north: 23.2, south: 23.1, west: 113.2, east: 113.3 }
  const adjacent = { ...bounds, west: 113.21, east: 113.31 }
  const query = { layer: 'shops', key: 'first', filterKey: 'all', filter: {}, bounds }
  const next = { ...query, key: 'second', bounds: adjacent }
  const filtered = { ...next, key: 'hotpot-second', filterKey: 'hotpot', filter: { categoryId: 'hotpot' } }
  let firstIsCurrent = true
  const firstResult = loader.load(query, true, () => firstIsCurrent)
  firstIsCurrent = false
  const nextResult = loader.load(next, true, () => true)
  assert.equal(requests.length, 1)

  const filteredResult = loader.load(filtered, true, () => false)
  assert.equal(requests.length, 2)
  requests[0].resolve(mapReply)
  const result = await nextResult
  assert.equal(await firstResult, result)
  assert.equal(loader.find(next), result)
  assert.equal(loader.find(filtered), undefined)

  loader.clear()
  requests[1].resolve(mapReply)
  await filteredResult
  assert.equal(loader.find(filtered), undefined)
})

test('密集区域的预取未完成时继续读取准确视野的门店分页', async () => {
  const bounds = { north: 23.2, south: 23.1, west: 113.2, east: 113.3 }
  const requests = []
  const loader = createMapDataLoader(async (_layer, _filter, area, cursor) => {
    requests.push({ area, cursor })
    if (area !== bounds) return { shops: Array.from({ length: 60 }, (_, id) => ({ id })), next: 60 }
    return cursor ? { shops: [{ id: 'second' }], next: null } : { shops: [{ id: 'first' }], next: 1 }
  })
  const result = await loader.load({ layer: 'shops', key: 'map', filterKey: 'all', filter: {}, bounds }, true, () => true)
  assert.deepEqual(result.shops.map(({ id }) => id), ['first', 'second'])
  assert.deepEqual(requests.map(({ cursor }) => cursor), [0, 0, 1])
  assert.ok(requests[0].area.east > bounds.east)
  assert.equal(requests[1].area, bounds)
  assert.equal(requests[2].area, bounds)
})

test('地图只下载可见封面，限制并发并重新下载读图失败的本地封面', async () => {
  const requests = []
  const paths = new Map()
  const queue = createMapCoverQueue(paths, (card) => {
    const { promise, resolve } = Promise.withResolvers()
    requests.push({ id: card.photoFileId, resolve })
    return promise
  })
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  const cards = Array.from({ length: 6 }, (_, id) => ({ photoFileId: 'photo-' + id }))
  queue.show(cards.slice(0, 4))
  assert.deepEqual(requests.map(({ id }) => id), ['photo-0', 'photo-1', 'photo-2'])

  queue.pause()
  requests[0].resolve('local-photo-0')
  await flush()
  assert.equal(requests.length, 3)
  queue.show([cards[0], cards[4]])
  assert.equal(requests[3].id, 'photo-4')
  requests[3].resolve('local-photo-4')
  await flush()
  queue.retry(cards[4], 'local-photo-4')
  assert.equal(requests[4].id, 'photo-4')
  requests[4].resolve('new-local-photo-4')
  await flush()
  assert.equal(queue.source(cards[4]), 'new-local-photo-4')
  queue.retry(cards[4], 'new-local-photo-4')
  assert.equal(requests.length, 5)
  queue.dispose()
  requests[1].resolve('local-photo-1')
  requests[2].resolve('local-photo-2')
  await flush()
  assert.equal(paths.has('photo-1'), false)
})

test('店铺距离在 1000 米切换单位，保留两位公里小数', () => {
  assert.equal(formatDistance(0), '0米')
  assert.equal(formatDistance(999.9), '999米')
  assert.equal(formatDistance(1000), '1.00公里')
  assert.equal(formatDistance(2920), '2.92公里')
  assert.equal(formatDistance(distanceInMeters({ lat: 30, lng: 120 }, { lat: 30, lng: 120 })), '0米')
  assert.equal(formatDistance(distanceInMeters({ lat: 30, lng: 120 }, { lat: 30.02625, lng: 120 })), '2.92公里')
})

test('底部导航根据窗口的实际下边缘计算安全区，小窗恢复时忽略过期的安全区', () => {
  const full = { screenHeight: 844, screenTop: 0, windowHeight: 844, safeArea: { bottom: 810 } }
  assert.equal(appTabBarHeight(full), 96)
  assert.equal(appTabBarHeight({ ...full, screenTop: 164, windowHeight: 384 }), 62)
  assert.equal(appTabBarHeight({ ...full, safeArea: { bottom: 548 } }), 62)
  assert.equal(appTabBarHeight(full), 96)
  assert.equal(appTabBarHeight({ ...full, screenTop: 190, windowHeight: 635 }), 77)
  assert.equal(appTabBarHeight({ ...full, screenTop: 36, windowHeight: 774 }), 62)
  assert.equal(appTabBarHeight({ ...full, safeArea: undefined }), 62)
})

function memory() {
  let state = {}
  function repository(read, apply) {
    return {
      async get(table, id) { return structuredClone(read()[table]?.[id] ?? null) },
      async put(table, row) { (read()[table] ??= {})[row.id] = structuredClone(row); return row },
      async remove(table, id) { delete read()[table]?.[id] },
      async list(table, { match = {}, ids = {}, range = {}, like = {} } = {}, { limit = 100, offset = 0, sort = [['updatedAt', 'desc']], fields } = {}) {
        return Object.values(read()[table] ?? {}).filter((row) =>
          Object.entries(match).every(([key, value]) => row[key] === value) &&
          Object.entries(ids).every(([key, options]) => options.includes(row[key === '_id' ? 'id' : key])) &&
          Object.entries(range).every(([key, [low, high]]) => row[key] >= low && row[key] <= high) &&
          Object.entries(like).every(([key, value]) => row[key]?.includes(value)),
        ).sort((a, b) => {
          for (const [field, direction] of sort) {
            const key = field === '_id' ? 'id' : field
            if (a[key] === b[key]) continue
            return (String(a[key]).localeCompare(String(b[key]))) * (direction === 'desc' ? -1 : 1)
          }
          return 0
        }).slice(offset, offset + limit).map((row) => structuredClone(fields
          ? Object.fromEntries(Object.entries(row).filter(([key]) => key === 'id' || fields.includes(key))) : row))
      },
      async total(table, filter) { return (await this.list(table, filter)).length },
      point(lng, lat) { return { lng, lat } },
      async transaction(work) {
        const original = read()
        const staged = structuredClone(original)
        const transaction = repository(() => staged, () => {})
        let busy = false
        const guarded = { ...transaction }
        for (const method of ['get', 'put', 'remove']) {
          guarded[method] = async (...args) => {
            if (busy) throw new Error('TransactionBusy')
            busy = true
            try {
              await new Promise((resolve) => setImmediate(resolve))
              return await transaction[method](...args)
            } finally {
              busy = false
            }
          }
        }
        const result = await work(guarded)
        if (read() !== original) return this.transaction(work)
        apply(staged)
        return result
      },
    }
  }
  return repository(() => state, (next) => { state = next })
}

function fixture() {
  return {
    repo: memory(), operator: 'ops', actor: 'visitor', now: '2026-11-23T02:00:00.000Z',
    media: {
      async asset(id, kind) {
        if (typeof id !== 'string' || !id.startsWith(kind + '-')) throw new Error('图片不可用')
        return { id, fileId: 'cloud://' + id }
      },
      async urls(ids) { return Object.fromEntries(ids.filter(Boolean).map((id) => [id, id.startsWith('https://') ? id : 'https://images.example/' + id.slice(8)])) },
    },
  }
}

const photo = (name) => ({ uploadId: 'shop-' + name, thumbUploadId: 'thumb-' + name })
const shopFields = { city: '成都', cityCode: '510100', name: '巷口面馆', address: '中心路 1 号', lat: 30.65, lng: 104.06, avgPrice: 28, status: 'published', photos: [photo('cover'), photo('inside')] }
const bloggerFields = { name: '食记', status: 'active' }

async function published(context) {
  const first = await operations.adminSaveShop(shopFields, context)
  const second = await operations.adminSaveShop({ ...shopFields, name: '巷口面馆东店', address: '建设路 2 号', lng: 104.09, photos: [photo('branch')] }, context)
  const author = await operations.adminSaveBlogger(bloggerFields, context)
  const nextAuthor = await operations.adminSaveBlogger({ ...bloggerFields, name: '饭点' }, context)
  const videoFields = { title: '两家店一起吃', bloggerId: author.id, sourceUrl: 'BV1FanXao001', coverUploadId: 'video-cover', shopIds: [first.id, second.id, first.id], status: 'published' }
  const firstVideo = await operations.adminSaveVideo(videoFields, context)
  const secondVideo = await operations.adminSaveVideo({ ...videoFields, sourceUrl: 'BV1FanXao002', bloggerId: nextAuthor.id, title: '巷口面馆试吃', shopIds: [first.id] }, context)
  return { first, second, author, nextAuthor, firstVideo, secondVideo }
}

test('自定义店铺分类可以复用，门店和探店共用分类且地图及店名搜索按 ID 筛选', async () => {
  const context = fixture()
  const { first, second, author, nextAuthor, firstVideo } = await published(context)
  const [child, duplicate] = await Promise.all([
    operations.adminCreateShopCategory({ name: '牛油火锅', parentId: 'hotpot', aliases: '老火锅，红油锅' }, context),
    operations.adminCreateShopCategory({ name: '牛油火锅', parentId: 'hotpot' }, context),
  ])
  assert.equal(child.id, duplicate.id)
  const categoryList = await catalog.getShopCategories({}, context)
  assert.equal(categoryList.filter((row) => row.id === child.id).length, 1)
  assert.equal(categoryList.filter((row) => !row.parentId).length, 15)
  const newRoot = await operations.adminCreateShopCategory({ name: '融合菜' }, context)
  assert.equal(newRoot.parentId, undefined)
  await assert.rejects(operations.adminCreateShopCategory({ name: '三级', parentId: child.id }, context), /请选择有效的大类/)

  const firstRecord = await context.repo.get('shops', first.id)
  await assert.rejects(operations.adminSaveShop({ ...firstRecord, categoryId: 'missing' }, context), /店铺分类不存在/)
  await operations.adminSaveShop({ ...firstRecord, categoryId: child.id, category: '应以分类 ID 为准' }, context)
  const firstUpdated = await context.repo.get('shops', first.id)
  assert.equal(firstUpdated.category, child.name)
  const secondRecord = await context.repo.get('shops', second.id)
  await context.repo.put('shops', { ...secondRecord, category: '美食:川菜' })
  assert.deepEqual((await catalog.getShopDetail({ id: first.id }, context)).categoryPath, ['火锅串串', '牛油火锅'])
  assert.deepEqual((await catalog.getShopDetail({ id: second.id }, context)).categoryPath, ['地方菜', '川菜'])

  const cities = await catalog.getMap({ layer: 'cities', categoryId: 'hotpot', bloggerId: nextAuthor.id }, context)
  assert.equal(cities.total, 1)
  assert.equal(cities.appliedCategoryId, 'hotpot')
  assert.deepEqual(cities.cities.map(({ name, count }) => [name, count]), [['成都', 1]])

  const bounds = { north: 31, south: 30, west: 103, east: 105 }
  const mapShops = await catalog.getMap({ layer: 'shops', bounds, categoryId: 'local-food', cityCode: '510100' }, context)
  assert.deepEqual(mapShops.shops.map(({ id }) => id), [second.id])
  const search = await catalog.search({ type: 'shops', query: '巷口', categoryId: child.id }, context)
  assert.deepEqual(search.results.map(({ id }) => id), [first.id])
  assert.equal(search.appliedCategoryId, child.id)

  await operations.adminSaveVisit({
    requestId: 'edit-shop-category', video: await context.repo.get('videos', firstVideo.id), blogger: { id: author.id },
    shops: [{ id: first.id }, { id: second.id, updatedAt: secondRecord.updatedAt, details: { categoryId: child.id } }],
  }, context)
  assert.equal((await context.repo.get('shops', second.id)).categoryId, child.id)
  assert.equal((await catalog.getMap({ layer: 'cities', categoryId: child.id }, context)).total, 2)
  const updatedShop = await context.repo.get('shops', second.id)
  await operations.adminSaveShop({ ...updatedShop, categoryId: 'hotpot' }, context)
  assert.deepEqual((await catalog.getShopDetail({ id: second.id }, context)).categoryPath, ['火锅串串'])
})

test('探店评价按视频和店铺分别保存，编辑可清除，旧客户端保存不会覆盖', async () => {
  const context = fixture()
  const { first, second, author, firstVideo, secondVideo } = await published(context)
  const visit = {
    requestId: 'rate-visit', video: await context.repo.get('videos', firstVideo.id), blogger: { id: author.id },
    shops: [
      { id: first.id, visitRatings: { blogger: 5, audience: 3 } },
      { id: second.id, visitRatings: { audience: 2 } },
    ],
  }
  await assert.rejects(operations.adminSaveVisit({
    ...visit, shops: [{ id: first.id, visitRatings: { blogger: 6 } }],
  }, context), /博主评价等级无效/)
  await operations.adminSaveVisit(visit, context)

  const detail = (id) => catalog.getShopDetail({ id }, context)
  const readVideo = () => operations.adminRecord({ section: 'videos', id: firstVideo.id, includeVisitDetails: true }, context)
  const savedVideo = await readVideo()
  assert.deepEqual(savedVideo.visitShops.map(({ visitRatings }) => visitRatings), [{ blogger: 5, audience: 3 }, { audience: 2 }])
  assert.deepEqual((await detail(first.id)).videos.find(({ id }) => id === firstVideo.id).visitRatings, { blogger: 5, audience: 3 })
  assert.equal((await detail(first.id)).videos.find(({ id }) => id === secondVideo.id).visitRatings, undefined)
  assert.deepEqual((await detail(second.id)).videos[0].visitRatings, { audience: 2 })

  await operations.adminSaveVideo({ ...savedVideo, title: '修改标题' }, context)
  assert.deepEqual((await readVideo()).visitShops[0].visitRatings, { blogger: 5, audience: 3 })
  await operations.adminSaveVisit({
    ...visit, requestId: 'clear-rating', video: await readVideo(),
    shops: [{ id: second.id }, { id: first.id, visitRatings: {} }],
  }, context)
  assert.deepEqual((await readVideo()).visitShops.map(({ visitRatings }) => visitRatings), [{ audience: 2 }, undefined])
  assert.equal((await detail(first.id)).videos.find(({ id }) => id === firstVideo.id).visitRatings, undefined)
})

test('博主页首屏显示全部城市的公开店铺数，多条视频关联同一家店时只计一次', async () => {
  const context = fixture()
  const { first, author, nextAuthor, firstVideo } = await published(context)
  const { repo } = context
  await repo.put('shops', { ...shopFields, id: 'beijing', city: '北京市', cityCode: '110100', coverImageId: 'cover' })
  await repo.put('shops', { ...shopFields, id: 'shanghai', city: '上海市', cityCode: '310100', coverImageId: 'cover' })
  await repo.put('shops', { ...shopFields, id: 'archived', status: 'archived', city: '广州市', coverImageId: 'cover' })

  const originalVideo = await repo.get('videos', firstVideo.id)
  for (let index = 0; index < 20; index += 1) {
    const videoId = 'recent-' + index
    await repo.put('videos', { ...originalVideo, id: videoId, publishedAt: '2026-12-01' })
    await repo.put('links', { id: videoId, videoId, shopId: first.id })
  }
  await repo.put('videos', { ...originalVideo, id: 'older', publishedAt: '2026-01-01' })
  await repo.put('links', { id: 'older', videoId: 'older', shopId: 'beijing' })
  await repo.put('links', { id: 'older-archived', videoId: 'older', shopId: 'archived' })
  await repo.put('videos', { ...originalVideo, id: 'draft', status: 'draft' })
  await repo.put('links', { id: 'draft', videoId: 'draft', shopId: 'shanghai' })
  await repo.put('videos', { ...originalVideo, id: 'other-author', bloggerId: nextAuthor.id })
  await repo.put('links', { id: 'other-author', videoId: 'other-author', shopId: 'shanghai' })

  const reads = []
  const list = repo.list
  repo.list = (table, filter, options) => {
    reads.push({ table, options, filter })
    return list(table, filter, options)
  }
  const firstPage = await catalog.getBlogger({ id: author.id }, context)
  assert.equal(firstPage.videos.length, 20)
  assert.ok(!firstPage.videos.some(({ id }) => id === 'older'))
  assert.deepEqual(Object.fromEntries(firstPage.cityShopCounts.map(({ name, count }) => [name, count])), {
    成都: 2,
    北京市: 1,
  })
  assert.equal(reads.filter(({ table }) => table === 'shops').length, 1)
  const linkIds = reads.filter(({ table }) => table === 'links').flatMap(({ filter }) => filter.ids.videoId)
  assert.equal(linkIds.length, new Set(linkIds).size)
  assert.ok(reads.some(({ table, options }) => table === 'videos' && options.fields?.length === 0))
  const nextPage = await catalog.getBlogger({ id: author.id, cursor: firstPage.next }, context)
  assert.ok(nextPage.videos.some(({ id }) => id === 'older'))
  assert.equal(nextPage.cityShopCounts, undefined)
})

test('发布店铺需要封面，视频草稿也需要原片链接', async () => {
  const context = fixture()
  await assert.rejects(operations.adminSaveShop({ ...shopFields, photos: [] }, context), /至少一张图片/)
  const shop = await operations.adminSaveShop({ ...shopFields, status: 'draft', photos: [] }, context)
  assert.equal((await context.repo.get('shops', shop.id)).coverImageId, '')
  await assert.rejects(operations.adminSaveVideo({ title: '缺原片', status: 'draft' }, context), /原视频链接/)
  assert.equal(await context.repo.total('videos'), 0)
})

test('录入店铺必须填写人均消费，已有无价格店铺仍能推荐，补录后可发布探店', async () => {
  const context = fixture()
  const { repo } = context
  await assert.rejects(operations.adminSaveShop({ ...shopFields, avgPrice: undefined }, context), /请填写人均消费/)
  await assert.rejects(operations.adminSaveShop({ ...shopFields, status: 'draft', avgPrice: -1 }, context), /人均消费超出范围/)
  const { first, author } = await published(context)
  const legacy = await repo.get('shops', first.id)
  await repo.transaction((tx) => tx.put('shops', { ...legacy, avgPrice: undefined }))

  const recommendations = () => catalog.recommendations({ cityCode: '510100' }, context).then(({ shops }) => shops.find(({ id }) => id === first.id))
  assert.equal((await recommendations()).avgPrice, undefined)
  const visit = {
    requestId: 'price-required', blogger: { id: author.id },
    video: { title: '面馆探店', sourceUrl: 'BV1FanXao003', coverUploadId: 'video-cover', status: 'published' },
    shops: [{ id: first.id }],
  }
  await assert.rejects(operations.adminSaveVisit(visit, context), /请填写「巷口面馆」的人均消费/)
  await operations.adminSaveVisit({ ...visit, shops: [{ id: first.id, updatedAt: legacy.updatedAt, details: { avgPrice: '0' } }] }, context)
  assert.equal((await recommendations()).avgPrice, 0)
})

test('统一录入可先建草稿，再一次发布视频、博主、店铺及关联', async () => {
  const context = fixture()
  const { repo } = context
  const bv = 'BV17x411w7KC'
  const draft = await operations.adminSaveVisit({ requestId: 'draft', video: { status: 'draft', sourceUrl: bv }, shops: [] }, context)
  const draftVideo = await repo.get('videos', draft.id)
  assert.equal(draftVideo.status, 'draft')
  const shop = await operations.adminSaveShop({ ...shopFields, status: 'draft', poiId: 'old-point' }, context)
  const hours = '10:30–14:00；17:00–02:00（次日）'
  const visit = {
    requestId: 'publish',
    video: { ...draftVideo, status: 'published', title: '两家面馆', coverUploadId: 'video-cover', bilibili: { bv, aid: 170001 } },
    blogger: { ...bloggerFields, platform: '哔哩哔哩', profile: 'https://space.bilibili.com/123/' },
    shops: [{ id: shop.id }, { ...shopFields, name: '第二家店', address: '中心路 2 号', poiId: 'new-point',
      category: '面馆', phone: '028-12345678', hours, avgPrice: '38.5', rating: '4.5', checks: [true, false, true, true], photos: [] }],
  }
  await assert.rejects(operations.adminSaveVisit(visit, context), /至少一张图片/)
  assert.equal(await repo.total('bloggers'), 0)
  assert.equal(await repo.total('shops'), 1)
  assert.equal(await repo.total('links'), 0)
  assert.equal((await repo.get('shops', shop.id)).status, 'draft')
  visit.shops[1].photos = [photo('second-shop')]
  assert.deepEqual(await operations.adminSaveVisit(visit, context), draft)
  assert.deepEqual(await operations.adminSaveVisit(visit, context), draft)
  assert.equal(await repo.total('bloggers'), 1)
  assert.equal(await repo.total('shops'), 2)
  assert.equal(await repo.total('videos'), 1)
  assert.equal(await repo.total('links'), 2)
  const videoDetail = await catalog.getVideo({ id: draft.id }, context)
  assert.equal(videoDetail.shops.length, 2)
  assert.equal(videoDetail.aid, 170001)
  const newShop = await operations.adminMatchPoi({ poiId: 'new-point' }, context)
  assert.equal(newShop.name, '第二家店')
  const savedShop = await operations.adminRecord({ section: 'shops', id: newShop.id }, context)
  assert.deepEqual([savedShop.category, savedShop.phone, savedShop.hours, savedShop.avgPrice], ['面馆', '028-12345678', hours, 38.5])
  assert.deepEqual(savedShop.checks, [true, false, true, true])
  assert.equal(savedShop.verifyStatus, 'verified')
  const shopDetail = await catalog.getShopDetail({ id: newShop.id }, context)
  assert.equal(shopDetail.rating, 4.5)
  assert.equal(shopDetail.hours, hours)
  const source = 'https://m.bilibili.com/video/' + bv + '/?share_source=copy_web'
  assert.equal((await operations.adminFindVisit({ source }, context)).id, draft.id)
  await assert.rejects(operations.adminSaveVisit({ requestId: 'duplicate', video: { status: 'draft', sourceUrl: source }, shops: [] }, context), /已录入/)
  await assert.rejects(operations.adminSaveBlogger({ ...visit.blogger, profile: 'https://space.bilibili.com/123?share=1' }, context), /博主已收录/)
})

test('探店草稿同步更新已有店铺，保留未编辑的照片并检查店铺版本', async () => {
  const context = fixture()
  const { id } = await operations.adminSaveShop({ ...shopFields, poiId: 'known-point', category: '简餐' }, context)
  const original = await operations.adminRecord({ section: 'shops', id }, context)
  context.now = '2026-11-24T02:00:00.000Z'
  const visit = {
    requestId: 'shop-details', video: { status: 'draft', sourceUrl: 'BV1FanXao004' },
    shops: [{ id, updatedAt: original.updatedAt, details: {
      category: '面馆', phone: '028-12345678', hours: '18:00–02:00', avgPrice: '36', rating: '4.2', checks: [true, true, true, false], verifyStatus: 'suspect',
    } }],
  }
  await operations.adminSaveVisit(visit, context)
  const updated = await operations.adminRecord({ section: 'shops', id }, context)
  assert.deepEqual([updated.category, updated.phone, updated.hours, updated.avgPrice], ['面馆', '028-12345678', '18:00–02:00', 36])
  assert.deepEqual(updated.checks, [true, true, true, false])
  assert.equal(updated.verifyStatus, 'suspect')
  assert.equal(updated.status, 'published')
  assert.equal(updated.rating, 4.2)
  assert.deepEqual(updated.photos, original.photos)
  await assert.rejects(operations.adminSaveVisit({ ...visit, requestId: 'stale', video: { ...visit.video, sourceUrl: 'BV1FanXao005' } }, context), /已有新修改/)

  const { photos } = await operations.adminRecord({ section: 'shops', id }, context)
  await operations.adminSaveVisit({ ...visit, requestId: 'draft-and-reorder', video: { ...visit.video, sourceUrl: 'BV1FanXao006' },
    shops: [{ id, updatedAt: updated.updatedAt, details: { status: 'draft' }, photos: [...photos].reverse() }] }, context)
  const draft = await operations.adminRecord({ section: 'shops', id }, context)
  assert.equal(draft.status, 'draft')
  assert.deepEqual(draft.photos, [...photos].reverse())
  assert.equal(draft.hours, '18:00–02:00')
})

test('B站短链接与BV号共用视频标识，解析返回公开资料', async () => {
  const bv = 'BV17x411w7KC'
  const sourceUrl = 'https://www.bilibili.com/video/' + bv
  const metadata = await videoInfo({ source: '分享 https://b23.tv/abc123' }, async (url) => {
    if (url === 'https://b23.tv/abc123') return { statusCode: 302, headers: { location: sourceUrl + '?share=1' } }
    assert.equal(url, 'https://api.bilibili.com/x/web-interface/view?bvid=' + bv)
    return { statusCode: 200, body: JSON.stringify({ code: 0, data: {
      bvid: bv, aid: 170001, cid: 456, title: '视频标题', desc: '视频简介', pic: 'http://i0.hdslb.com/bfs/archive/cover.jpg',
      tid: 76, tname: '美食', duration: 123, videos: 2, copyright: 1, pubdate: 1700000000, ctime: 1699999999,
      owner: { mid: 123, name: 'UP主', face: 'http://i0.hdslb.com/bfs/face/author.jpg' },
      stat: { view: 1234, danmaku: 3, reply: 0, favorite: 15, coin: 1, share: 2, like: 100, evaluation: 'ignored' },
    } }) }
  }, '2026-11-25T00:00:00.000Z')
  assert.deepEqual(metadata, {
    bv, sourceUrl, title: '视频标题', summary: '视频简介', coverUrl: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
    author: 'UP主', authorId: 123, authorProfile: 'https://space.bilibili.com/123', authorAvatarUrl: 'https://i0.hdslb.com/bfs/face/author.jpg',
    aid: 170001, cid: 456, categoryId: 76, category: '美食', durationSeconds: 123, partCount: 2, copyright: 1,
    publishedAt: '2023-11-14T22:13:20.000Z', submittedAt: '2023-11-14T22:13:19.000Z', fetchedAt: '2026-11-25T00:00:00.000Z',
    stats: { view: 1234, danmaku: 3, reply: 0, favorite: 15, coin: 1, share: 2, like: 100 },
  })
  assert.equal(normalizedSource(sourceUrl + '/?share=1').key, normalizedSource(bv).key)
})

test('新增探店统一使用B站，历史探店可保留原链接或改用BV号', async () => {
  const context = fixture()
  const { repo } = context
  const legacyUrl = 'https://www.douyin.com/video/1234567890'
  await assert.rejects(operations.adminSaveVisit({ requestId: 'new-douyin', video: { status: 'draft', sourceUrl: legacyUrl }, shops: [] }, context), /B站视频链接或BV号/)
  await assert.rejects(operations.adminSaveBlogger({ ...bloggerFields, platform: '抖音' }, context), /哔哩哔哩/)
  const { id } = await operations.adminSaveBlogger(bloggerFields, context)
  assert.equal((await repo.get('bloggers', id)).platform, '哔哩哔哩')

  const old = { id: 'old-video', status: 'draft', platform: '抖音', sourceUrl: legacyUrl, updatedAt: context.now }
  await repo.put('videos', old)
  await operations.adminSaveVideo({ ...old, title: '修改标题', shopIds: [] }, context)
  const saved = await repo.get('videos', old.id)
  assert.equal(saved.sourceUrl, legacyUrl)
  assert.equal(saved.platform, '抖音')

  await operations.adminSaveVideo({ ...saved, sourceUrl: 'BV1FanXao007', shopIds: [] }, context)
  const converted = await repo.get('videos', old.id)
  assert.equal(converted.platform, '哔哩哔哩')
  assert.equal(converted.sourceUrl, 'https://www.bilibili.com/video/BV1FanXao007')
  assert.equal((await operations.adminFindVisit({ source: 'BV1FanXao007' }, context)).id, old.id)
})

test('自动导入的B站封面和来源快照随视频保存，编辑时保留同一BV的快照', async () => {
  const context = fixture()
  const bv = 'BV17x411w7KC'
  const otherBv = 'BV1xx411c7m9'
  const fileId = 'cloud://test-cover'
  const media = createMedia({
    async uploadFile({ cloudPath, fileContent }) {
      assert.match(cloudPath, /^fanxao-media\/video\/.+\.jpg$/)
      assert.equal(fileContent[0], 255)
      return { fileID: fileId }
    },
  }, context.repo, undefined, () => 'https://images.example/cover.jpg')
  context.media = media
  const { id: coverUploadId } = await media.importVideoCover(Buffer.from([255, 216, 255, 225, 0, 24, 0, 0, 0, 0, 0, 0]), context.operator, bv)
  const input = { sourceUrl: bv, coverUploadId, status: 'draft', title: '运营标题', visitDate: '2026-11-26',
    bilibili: { bv, title: '原视频标题', publishedAt: '2023-11-14T22:13:20Z', stats: { view: 42, coin: -1 } }, shopIds: [] }
  const { id } = await operations.adminSaveVisit({ requestId: 'metadata', video: input, shops: [] }, context)
  const video = await context.repo.get('videos', id)
  assert.equal(video.title, '运营标题')
  assert.equal(video.bilibili.title, '原视频标题')
  assert.deepEqual(video.bilibili.stats, { view: 42 })
  assert.equal(video.coverFileId, fileId)
  assert.equal(video.coverBv, bv)
  assert.equal(video.visitDate, '2023-11-15')
  const edit = { ...input, id, updatedAt: video.updatedAt, bilibili: undefined, visitDate: undefined }
  await operations.adminSaveVideo(edit, context)
  assert.deepEqual((await context.repo.get('videos', id)).bilibili, video.bilibili)
  assert.equal((await context.repo.get('videos', id)).visitDate, '2023-11-15')
  await assert.rejects(operations.adminSaveVideo({ ...edit, sourceUrl: otherBv }, context), /重新读取视频封面/)
  await operations.adminSaveVideo({ ...edit, sourceUrl: otherBv, coverUploadId: '', bilibili: video.bilibili }, context)
  assert.equal((await context.repo.get('videos', id)).bilibili, undefined)
  assert.equal((await context.repo.get('videos', id)).visitDate, '')
})

test('视频两侧关系独立，博主和店铺筛选去重', async () => {
  const context = fixture()
  const { first, second, author, nextAuthor, firstVideo } = await published(context)
  assert.equal(await context.repo.total('links'), 3)
  const full = await catalog.getMap({ layer: 'cities' }, context)
  assert.equal(full.total, 2)
  assert.equal(full.cities[0].count, 2)
  assert.equal((await catalog.getMap({ layer: 'cities', bloggerId: nextAuthor.id }, context)).total, 1)
  const view = await catalog.getMap({ layer: 'shops', bloggerId: author.id, bounds: { south: 30, north: 31, west: 104, east: 104.07 } }, context)
  assert.equal(view.shops[0].id, first.id)
  assert.equal(view.shops[0].bloggers.length, 1)
  assert.equal(view.shops[0].photo, 'https://images.example/thumb-cover')
  const detail = await catalog.getShopDetail({ id: first.id }, context)
  assert.equal(detail.videos.length, 2)
  assert.deepEqual(detail.images, ['https://images.example/shop-cover', 'https://images.example/shop-inside'])
  const videoDetail = await catalog.getVideo({ id: firstVideo.id }, context)
  assert.deepEqual(videoDetail.shops.map(({ id }) => id), [first.id, second.id])
  assert.equal(videoDetail.aid, undefined)
})

test('运营列表批量返回卡片图片、视频日期和博主资料', async () => {
  const context = fixture()
  const { first, second, author, firstVideo } = await published(context)
  const avatar = 'https://images.example/blogger.jpg'
  const { id: bloggerId } = await operations.adminSaveBlogger({ ...bloggerFields, name: '有头像的博主', avatarLink: avatar }, context)
  const storedVideo = await context.repo.get('videos', firstVideo.id)
  await context.repo.put('videos', { ...storedVideo, bloggerId,
    bilibili: { publishedAt: '2023-11-14T22:13:20Z', stats: { view: 8750, like: 0, coin: 50 } } })
  const list = context.repo.list
  const urls = context.media.urls
  const imageReads = []
  const authorReads = []
  const signedPages = []
  context.repo.list = (table, filter, options) => {
    if (table === 'images') imageReads.push(filter)
    if (table === 'bloggers' && filter?.ids) authorReads.push(filter)
    return list(table, filter, options)
  }
  context.media.urls = (ids) => { signedPages.push(ids); return urls(ids) }

  const shops = await operations.adminList({ section: 'shops', query: '巷口' }, context)
  assert.equal(imageReads.length, 1)
  assert.equal(signedPages.length, 1)
  assert.equal(shops.rows.find(({ id }) => id === first.id).thumbnail, 'https://images.example/thumb-cover')
  assert.equal(shops.rows.find(({ id }) => id === second.id).thumbnail, 'https://images.example/thumb-branch')

  const bloggers = await operations.adminList({ section: 'bloggers' }, context)
  const withAvatar = bloggers.rows.find(({ id }) => id === bloggerId)
  assert.equal(withAvatar.thumbnail, avatar)
  assert.equal(withAvatar.thumbnailFileId, undefined)
  assert.equal(bloggers.rows.find(({ id }) => id === author.id).thumbnail, undefined)

  const beforeVideos = signedPages.length
  const videos = await operations.adminList({ section: 'videos', compact: true }, context)
  const video = videos.rows.find(({ id }) => id === firstVideo.id)
  assert.equal(authorReads.length, 1)
  assert.equal(signedPages.length, beforeVideos + 1)
  assert.ok(signedPages.at(-1).includes(avatar))
  assert.equal(video.thumbnail, 'https://images.example/video-cover')
  assert.equal(video.thumbnailFileId, 'cloud://video-cover')
  assert.deepEqual(video.blogger, { name: '有头像的博主', avatar, avatarFileId: undefined })
  assert.equal(video.visitDate, '2023-11-15')
  assert.deepEqual(video.stats, { view: 8750, like: 0 })
  assert.equal(video.bilibili, undefined)
  assert.equal(video.sourceUrl, undefined)
  assert.equal(await context.repo.get('videos', video.id).then(({ sourceUrl }) => sourceUrl), storedVideo.sourceUrl)

  context.media.urls = async () => ({})
  const missingImage = (await operations.adminList({ section: 'videos' }, context)).rows.find(({ id }) => id === firstVideo.id)
  assert.equal(missingImage.thumbnail, '')
  assert.equal(missingImage.thumbnailFileId, 'cloud://video-cover')
})

test('运营查询叠加筛选和关键词，在分页前按核验状态和博主过滤', async () => {
  const context = fixture()
  const { first, second, author, nextAuthor, firstVideo } = await published(context)
  const shop = await context.repo.get('shops', second.id)
  await context.repo.put('shops', { ...shop, verifyStatus: 'suspect' })
  const shops = await operations.adminList({ section: 'shops', status: 'published', verifyStatus: 'suspect', query: '巷口' }, context)
  assert.deepEqual(shops.rows.map(({ id }) => id), [second.id])
  assert.deepEqual(shops.appliedFilters, { verifyStatus: 'suspect' })
  const videos = await operations.adminList({ section: 'videos', status: 'published', bloggerId: author.id }, context)
  assert.deepEqual(videos.rows.map(({ id }) => id), [firstVideo.id])
  assert.deepEqual(videos.appliedFilters, { bloggerId: author.id })
  const empty = await operations.adminList({ section: 'videos', status: 'draft', bloggerId: nextAuthor.id }, context)
  assert.deepEqual(empty.rows, [])
  assert.deepEqual(empty.appliedFilters, { bloggerId: nextAuthor.id })
  const pending = await operations.adminList({ section: 'shops', verifyStatus: 'pending' }, context)
  assert.deepEqual(pending.rows.map(({ id }) => id), [first.id])
})

test('已发布的 R2 店铺封面可同步到云存储并供地图读取', async () => {
  const context = fixture()
  const { first } = await published(context)
  const shop = await context.repo.get('shops', first.id)
  const cover = await context.repo.get('images', shop.coverImageId)
  const link = 'https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/shop.jpg'
  const bytes = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1])
  const uploads = []
  const media = createMedia({
    async uploadFile({ cloudPath, fileContent }) {
      assert.deepEqual(fileContent, bytes)
      assert.match(cloudPath, /^fanxao-media\/thumb\/[a-f0-9-]{36}\.jpg$/)
      uploads.push(cloudPath)
      return { fileID: 'cloud://env.bucket/' + cloudPath }
    },
    async getTempFileURL({ fileList }) { return { fileList: fileList.map((fileID) => ({ fileID, tempFileURL: 'https://images.example/thumbnail.jpg' })) } },
  }, context.repo)
  await context.repo.put('images', { ...cover, thumbFileId: link })
  const input = { shopId: first.id, sourceUrl: link, base64: bytes.toString('base64') }
  const operation = (params) => operations.adminCacheMapCover(params, { ...context, media })
  await assert.rejects(operation({ ...input, base64: 'AAAA' }), /512 KB/)
  await assert.rejects(operation({ ...input, sourceUrl: 'https://other.example/shop.jpg' }), /来源不匹配/)
  const { fileId } = await operation(input)
  assert.deepEqual(await operation(input), { fileId })
  assert.equal(uploads.length, 1)
  const { shops } = await catalog.getMap({ layer: 'shops', bounds: { north: 31, south: 30, west: 104, east: 105 } }, { ...context, media })
  assert.equal(shops.find(({ id }) => id === first.id).photoFileId, fileId)
  assert.equal((await context.repo.get('images', cover.id)).thumbFileId, link)
  await context.repo.put('shops', { ...shop, status: 'archived' })
  await assert.rejects(operation(input), /尚未发布/)
})

test('外链图片支持发布、回显和编辑，并可与云存储店铺照片混用', async () => {
  const context = fixture()
  const uploadedPhoto = photo('inside')
  const externalUrl = 'https://images.example/store.jpg?size=large&v=1'
  const coverLink = 'https://images.example/cover.jpg'
  const avatarLink = 'https://images.example/avatar.png'
  const media = createMedia({
    async getTempFileURL({ fileList }) {
      assert.ok(fileList.every((fileID) => fileID.startsWith('cloud://')))
      return { fileList: fileList.map((fileID) => ({ fileID, tempFileURL: 'https://storage.example/' + fileID.slice(8) })) }
    },
  }, context.repo)
  context.media.urls = media.urls
  await assert.rejects(operations.adminSaveShop({ ...shopFields, photos: [{ externalUrl }, { externalUrl }] }, context), /重复图片/)
  await assert.rejects(operations.adminSaveBlogger({ ...bloggerFields, avatarLink: 'https://user@images.example/avatar.png' }, context), /HTTPS/)
  const shop = await operations.adminSaveShop({ ...shopFields, status: 'draft', photos: [{ externalUrl }, uploadedPhoto] }, context)
  const visit = await operations.adminSaveVisit({
    requestId: 'external-images',
    video: { status: 'published', sourceUrl: 'BV1FanXao008', title: '探店', coverLink },
    blogger: { ...bloggerFields, avatarLink },
    shops: [{ id: shop.id }],
  }, context)

  const detail = await catalog.getShopDetail({ id: shop.id }, context)
  assert.deepEqual(detail.images, [externalUrl, 'https://storage.example/shop-inside'])
  assert.equal(detail.videos[0].cover, coverLink)
  assert.equal(detail.videos[0].coverFileId, undefined)
  assert.equal(detail.videos[0].blogger.avatar, avatarLink)
  const map = await catalog.getMap({ layer: 'shops', bounds: { south: 30, north: 31, west: 104, east: 105 } }, context)
  assert.equal(map.shops[0].photo, externalUrl)
  assert.equal(map.shops[0].photoFileId, undefined)

  const record = await operations.adminRecord({ section: 'shops', id: shop.id }, context)
  assert.deepEqual(record.photos[0], { externalUrl, url: externalUrl })
  const video = await operations.adminRecord({ section: 'videos', id: visit.id }, context)
  assert.equal(video.coverLink, coverLink)
  const blogger = await operations.adminRecord({ section: 'bloggers', id: video.bloggerId }, context)
  assert.equal(blogger.avatarLink, avatarLink)
  await operations.adminSaveShop({ ...record, photos: record.photos.reverse() }, context)
  await operations.adminSaveVideo({ ...video, title: '更新标题' }, context)
  await operations.adminSaveBlogger({ ...blogger, name: '更新博主名' }, context)
  assert.deepEqual((await catalog.getShopDetail({ id: shop.id }, context)).images, ['https://storage.example/shop-inside', externalUrl])
  const editedVideo = await catalog.getVideo({ id: visit.id }, context)
  assert.equal(editedVideo.cover, coverLink)
  assert.equal(editedVideo.blogger.avatar, avatarLink)
  await operations.adminSaveVideo({ ...video, coverLink: '', coverUploadId: 'video-cover' }, context)
  assert.equal((await catalog.getVideo({ id: visit.id }, context)).coverFileId, 'cloud://video-cover')
})

test('地图按多位博主取店铺并集，重复店铺只计一次', async () => {
  const context = fixture()
  const { first, second, author, nextAuthor } = await published(context)
  const outside = await operations.adminSaveShop({ ...shopFields, name: '另一家店', lng: 104.12, photos: [photo('outside')] }, context)
  const outsideAuthor = await operations.adminSaveBlogger({ ...bloggerFields, name: '第三位博主' }, context)
  await operations.adminSaveVideo({ title: '另一家店试吃', bloggerId: outsideAuthor.id,
    sourceUrl: 'BV1FanXao009', coverUploadId: 'video-cover', shopIds: [outside.id], status: 'published' }, context)

  const bloggerIds = [author.id, nextAuthor.id]
  const cities = await catalog.getMap({ layer: 'cities', bloggerIds }, context)
  assert.deepEqual(cities.appliedBloggerIds, bloggerIds)
  assert.equal(cities.total, 2)
  assert.equal(cities.cities[0].count, 2)
  assert.equal((await catalog.getMap({ layer: 'cities', bloggerIds: [...bloggerIds, outsideAuthor.id] }, context)).total, 3)

  const emptyBloggerIds = ['no-public-shops-a', 'no-public-shops-b']
  const empty = await catalog.getMap({ layer: 'cities', bloggerIds: emptyBloggerIds }, context)
  assert.deepEqual(empty, { appliedBloggerIds: emptyBloggerIds, total: 0, cities: [], shops: [] })
  const bounds = { south: 30, north: 31, west: 104, east: 104.2 }
  const { shops, appliedBloggerIds } = await catalog.getMap({ layer: 'shops', bloggerIds, bounds }, context)
  assert.deepEqual(appliedBloggerIds, bloggerIds)
  assert.deepEqual(new Set(shops.map(({ id }) => id)), new Set([first.id, second.id]))
  assert.equal(shops.length, 2)
  assert.deepEqual((await catalog.getMap({ layer: 'shops', bloggerIds: emptyBloggerIds, bounds }, context)).shops, [])
  assert.deepEqual(new Set(shops.find(({ id }) => id === first.id).bloggers.map(({ id }) => id)), new Set(bloggerIds))
  await assert.rejects(catalog.getMap({ layer: 'cities', bloggerIds: [...bloggerIds, outsideAuthor.id, 'fourth'] }, context), /最多可选 3 位博主/)
})

test('店铺探店卡片显示来源发布日期与公开数据，签名失败时仍提供云端封面文件', async () => {
  const context = fixture()
  const { first, firstVideo, secondVideo } = await published(context)
  const row = await context.repo.get('videos', firstVideo.id)
  await context.repo.put('videos', { ...row, sourceUrl: 'https://www.bilibili.com/video/BV17x411w7KC',
    visitDate: '2026-11-23', bilibili: { bv: 'BV17x411w7KC', publishedAt: '2023-11-14T22:13:20.000Z', stats: { view: 775879, like: 0, coin: 747 } } })
  context.media.urls = async () => ({})
  const result = await catalog.getShopDetail({ id: first.id }, context)
  const imported = result.videos.find(({ id }) => id === firstVideo.id)
  const undated = result.videos.find(({ id }) => id === secondVideo.id)
  assert.equal(imported.visitDate, '2023-11-15')
  assert.deepEqual(imported.stats, { view: 775879, like: 0 })
  assert.equal(imported.cover, '')
  assert.equal(imported.coverFileId, row.coverFileId)
  assert.equal(undated.visitDate, '')
  assert.equal(undated.stats, undefined)
})

test('地图和店名搜索只查询一次店铺关联，轻量地图保留图钉和封面', async () => {
  const context = fixture()
  const { first, author } = await published(context)
  const originalList = context.repo.list.bind(context.repo)
  let linkReads = 0
  context.repo.list = async (table, ...args) => {
    if (table === 'links') linkReads++
    return originalList(table, ...args)
  }
  const bounds = { south: 30, north: 31, west: 104, east: 104.2 }
  const map = await catalog.getMap({ layer: 'shops', bounds, bloggerId: author.id, compact: true }, context)
  assert.equal(linkReads, 1)
  const shop = map.shops.find(({ id }) => id === first.id)
  assert.deepEqual(shop.bloggers, [])
  assert.ok(shop.photoFileId)
  linkReads = 0
  const { name } = await context.repo.get('shops', first.id)
  const search = await catalog.search({ type: 'shops', query: name }, context)
  assert.equal(linkReads, 1)
  assert.ok(search.results.find(({ id }) => id === first.id)?.count > 0)
})

test('预拉取接受微信返回的城市概览，拒绝过期或不完整的快照', async () => {
  const context = fixture()
  await published(context)
  const data = await catalog.getMap({ layer: 'cities' }, context)
  const now = Date.parse(context.now)
  const snapshot = { version: 1, generatedAt: now, total: data.total, cities: data.cities }
  const raw = JSON.stringify(snapshot)
  assert.deepEqual(parseCitySnapshot(raw, now), { loadedAt: now, data })
  assert.deepEqual(parseCitySnapshot(JSON.stringify(raw), now), { loadedAt: now, data })
  assert.equal(parseCitySnapshot(raw, now + cityOverviewMaxAge), undefined)
  assert.equal(parseCitySnapshot(JSON.stringify({ ...snapshot, total: snapshot.total + 1 }), now), undefined)
  assert.equal(parseCitySnapshot(JSON.stringify({ ...snapshot, cities: [{ ...data.cities[0], lat: 140 }] }), now), undefined)
})

test('店铺首屏合并查询评论，只返回审核通过的记录', async () => {
  const context = fixture()
  const { first } = await published(context)
  const records = [['public-comment', 'approved'], ['private-comment', 'pending']]
  for (const [id, status] of records) {
    await context.repo.put('comments', { id, status, shopId: first.id, body: status, createdAt: context.now })
  }
  const combined = await catalog.getShopDetail({ id: first.id, includeComments: true }, context)
  assert.deepEqual(combined.comments, await catalog.listComments({ shopId: first.id }, context))
  assert.deepEqual(combined.comments.rows.map(({ id }) => id), ['public-comment'])
  assert.equal((await catalog.getShopDetail({ id: first.id }, context)).comments, undefined)
})

test('公开评论读取作者当前的昵称和头像，旧评论随资料变更', async () => {
  const context = fixture()
  const { first } = await published(context)
  const authorId = idFor(context.actor)
  const original = { id: authorId, nickname: '饭团', avatarFileId: 'cloud://avatar-first' }
  await context.repo.put('profiles', original)
  const { id } = await catalog.submitComment({ shopId: first.id, requestId: 'current-profile', body: '这家店好好吃' }, context)
  await operations.adminReviewComment({ id, status: 'approved', updatedAt: context.now }, context)
  const otherViewer = { ...context, actor: 'another-reader' }

  const detail = await catalog.getShopDetail({ id: first.id, includeComments: true }, otherViewer)
  assert.deepEqual(detail.comments.rows[0], { id, body: '这家店好好吃', createdAt: context.now,
    author: { nickname: '饭团', avatar: 'https://images.example/avatar-first' },
  })
  await context.repo.put('profiles', { ...original, nickname: '小饭团', avatarFileId: 'cloud://avatar-new' })
  const [updated] = (await catalog.listComments({ shopId: first.id }, otherViewer)).rows
  assert.deepEqual(updated.author, { nickname: '小饭团', avatar: 'https://images.example/avatar-new' })
  assert.equal(updated.createdAt, context.now)

  await context.repo.put('profiles', { ...original, nickname: '小饭团', avatarFileId: 'https://images.example/legacy-avatar.png' })
  const [legacy] = (await catalog.listComments({ shopId: first.id }, otherViewer)).rows
  assert.deepEqual(legacy.author, { nickname: '小饭团', avatar: '' })
})

test('评论时间按北京时间展示到分钟，跨日后显示正确日期', () => {
  assert.equal(chinaDateTime('2026-12-07T16:28:53.000Z'), '2026-12-08 00:28')
  assert.equal(chinaDate('2026-12-07T16:28:53.000Z'), '2026-12-08')
  assert.equal(chinaDateTime('2026-12-08'), '2026-12-08')
  assert.equal(chinaDateTime('invalid'), '')
})

test('运营评分可选、限制一位小数并随店铺详情返回，旧客户端保存时保留评分', async () => {
  const context = fixture()
  const { first } = await published(context)
  const initial = await catalog.getShopDetail({ id: first.id }, context)
  assert.equal(initial.rating, undefined)
  assert.ok(initial.photo)
  assert.equal(initial.photo, initial.images[0])
  const update = async (extra) => {
    const { updatedAt } = await context.repo.get('shops', first.id)
    return operations.adminSaveShop({ ...shopFields, id: first.id, updatedAt, ...extra }, context)
  }
  await update({ rating: '4.7' })
  await update({ category: '面食' })
  assert.equal((await catalog.getShopDetail({ id: first.id }, context)).rating, 4.7)
  await assert.rejects(update({ rating: 5.1 }), /评分超出范围/)
  await assert.rejects(update({ rating: 4.75 }), /一位小数/)
  await assert.rejects(update({ rating: true }), /评分格式不正确/)
  await update({ rating: '' })
  assert.equal((await catalog.getShopDetail({ id: first.id }, context)).rating, undefined)
})

test('换封面与审核评论只更新各自业务记录', async () => {
  const context = fixture()
  const { first } = await published(context)
  const previous = await context.repo.get('shops', first.id)
  const updatedContext = { ...context, now: '2026-11-23T03:00:00.000Z' }
  await operations.adminSaveShop({ ...shopFields, id: first.id, updatedAt: previous.updatedAt, photos: [photo('inside'), photo('cover')] }, updatedContext)
  assert.equal((await catalog.recommendations({ cityCode: '510100' }, updatedContext)).shops.find(({ id }) => id === first.id).photo, 'https://images.example/thumb-inside')
  const pending = await catalog.submitComment({ shopId: first.id, requestId: 'one', body: '好吃' }, updatedContext)
  assert.deepEqual(await catalog.submitComment({ shopId: first.id, requestId: 'one', body: '好吃' }, updatedContext), pending)
  assert.equal((await catalog.listComments({ shopId: first.id }, updatedContext)).rows.length, 0)
  const row = await context.repo.get('comments', pending.id)
  await operations.adminReviewComment({ id: pending.id, status: 'approved', updatedAt: row.updatedAt }, updatedContext)
  const [visible] = (await catalog.listComments({ shopId: first.id }, updatedContext)).rows
  assert.deepEqual(Object.keys(visible), ['id', 'body', 'createdAt'])
  assert.equal(visible.body, '好吃')
  assert.equal(await context.repo.total('shops'), 2)
})

test('待办处理与店铺复核原子更新，团购展示遵守平台开关', async () => {
  const context = fixture()
  const { first } = await published(context)
  const shop = await context.repo.get('shops', first.id)
  const feedback = await catalog.submitFeedback({ shopId: shop.id, requestId: 'new-address', type: 'address', note: '门牌有误' }, context)
  const fields = { ...shop, id: null, address: '中心路 2 号', checks: [true, false, false, true] }
  await assert.rejects(operations.adminReviewTask({ id: feedback.id, status: 'done', resolution: '复核', shopUpdate: { ...fields, lat: 1000 } }, context), /超出范围/)
  assert.equal((await context.repo.get('tasks', feedback.id)).status, 'pending')
  await operations.adminReviewTask({ id: feedback.id, status: 'done', resolution: '复核', shopUpdate: fields }, context)
  assert.equal((await catalog.getShopDetail({ id: shop.id }, context)).address, '中心路 2 号')
  await operations.adminSaveOffer({ shopId: shop.id, title: '午市套餐', price: 20, appId: 'wx0123456789abcdef', path: 'pages/order', status: 'active', photoUploadId: 'offer-lunch' }, context)
  assert.equal((await catalog.getShopDetail({ id: shop.id }, context)).offers.length, 0)
  await operations.adminSetMeituan({ enabled: true }, context)
  assert.equal((await catalog.getShopDetail({ id: shop.id }, context)).offers.length, 1)
})

test('完成反馈时共用店铺保存，可换点位、修改图片和团购，点位冲突时保留待办', async () => {
  const context = fixture()
  const { first, second } = await published(context)
  const read = (id) => operations.adminRecord({ section: 'shops', id, includeOffers: true }, context)
  await operations.adminSaveShop({ ...await read(second.id), poiId: 'occupied-review-point' }, context)
  const { id } = await catalog.submitFeedback({ requestId: 'wrong-branch-address', shopId: first.id, type: 'address' }, context)
  const original = await read(first.id)
  const appId = 'wx2c348cf579062e56'
  const shopUpdate = { ...original, phone: '028-12345678', rating: 4.2, address: '更正后的地址', lat: 30.66,
    poiId: 'occupied-review-point', photos: [photo('corrected')], platformShop: { appId, path: 'pages/store' },
    offerChanges: [{ appId, path: 'pages/deal', title: '午市套餐', price: 39, status: 'active', photoUploadId: 'offer-lunch' }],
  }
  const review = { id, status: 'done', updatedAt: context.now, resolution: '已核对店铺资料', shopUpdate }
  context.now = '2026-11-24T02:00:00.000Z'
  await assert.rejects(operations.adminReviewTask(review, context), { code: 'CONFLICT' })
  assert.equal((await context.repo.get('tasks', id)).status, 'pending')
  assert.deepEqual(await read(first.id), original)
  assert.equal(await context.repo.total('offers'), 0)

  shopUpdate.poiId = 'corrected-review-point'
  await operations.adminReviewTask(review, context)
  const inspected = await read(first.id)
  assert.equal(inspected.poiId, shopUpdate.poiId)
  assert.equal(inspected.phone, shopUpdate.phone)
  assert.equal(inspected.rating, shopUpdate.rating)
  assert.equal(inspected.photos[0].uploadId, 'shop-corrected')
  assert.deepEqual(inspected.platformShop, shopUpdate.platformShop)
  assert.equal(inspected.offers[0].title, '午市套餐')
  assert.equal((await context.repo.get('tasks', id)).status, 'done')
})

test('录入店铺和探店不产生待办，其他反馈需要填写说明', async () => {
  const context = fixture()
  const { first } = await published(context)
  await operations.adminSaveVisit({ requestId: 'draft-without-task',
    video: { sourceUrl: 'BV1FanXao010', status: 'draft' }, shops: [{ id: first.id }],
  }, context)
  assert.equal(await context.repo.total('tasks'), 0)

  const base = { shopId: first.id, requestId: 'other-note' }
  await assert.rejects(catalog.submitFeedback({ ...base, type: 'other', note: '   ' }, context), /请填写反馈说明/)
  assert.equal(await context.repo.total('tasks'), 0)
  await catalog.submitFeedback({ ...base, type: 'other', note: '图片与店铺不符' }, context)
  await catalog.submitFeedback({ ...base, requestId: 'phone-no-note', type: 'phone' }, context)
  assert.equal(await context.repo.total('tasks'), 2)
})

test('个人记录只返回本人的评论和反馈，处理完成后显示结果', async () => {
  const context = fixture()
  const { first } = await published(context)
  const other = { ...context, actor: 'another-visitor' }
  const input = { shopId: first.id, requestId: 'activity' }
  const comment = await catalog.submitComment({ ...input, body: '汤底很鲜' }, context)
  const feedback = await catalog.submitFeedback({ ...input, type: 'address', note: '门牌号改了' }, context)
  await catalog.submitComment({ ...input, body: '他人的评论' }, other)
  await catalog.submitFeedback({ ...input, type: 'phone', note: '他人的反馈' }, other)
  await catalog.submitShopRequest({ ...input, name: '另一家面馆', city: '成都', source: '食记' }, context)
  await operations.adminReviewComment({ id: comment.id, status: 'rejected', updatedAt: context.now }, context)
  await operations.adminReviewTask({ id: feedback.id, status: 'working', resolution: '回访中' }, context)

  const read = (kind) => catalog.listMyActivity({ kind, actor: other.actor }, context)
  const shop = { id: first.id, name: shopFields.name, photo: 'https://images.example/thumb-cover' }
  assert.deepEqual(await read('comments'), { rows: [{
    id: comment.id, kind: 'comments', body: '汤底很鲜', status: 'rejected', createdAt: context.now, shop,
  }], next: null })
  assert.deepEqual(await read('feedback'), { rows: [{
    id: feedback.id, kind: 'feedback', type: 'address', note: '门牌号改了', status: 'working', resolution: '', createdAt: context.now, shop,
  }], next: null })
  await assert.rejects(catalog.listMyActivity({ kind: 'feedback' }, { ...context, actor: '' }), { code: 'UNAUTHORIZED' })

  await operations.adminReviewTask({ id: feedback.id, status: 'done', resolution: '已核对并更新门牌号' }, context)
  assert.equal((await read('feedback')).rows[0].resolution, '已核对并更新门牌号')

  await context.repo.remove('shops', first.id)
  const [previous] = (await read('feedback')).rows
  assert.equal(previous.status, 'done')
  assert.deepEqual(previous.shop, { name: shopFields.name, photo: '' })
})

test('收录申请关联店铺后继续处理中，公开店铺核验通过后才展示结果和店铺入口', async () => {
  const context = fixture()
  const { author } = await published(context)
  const requestInput = { requestId: 'new-shop', name: '河边包子铺', city: '成都', source: '食记' }
  const { id } = await catalog.submitShopRequest(requestInput, context)
  assert.equal((await catalog.submitShopRequest(requestInput, context)).id, id)
  const sources = (owner = context) => catalog.listMyActivity({ kind: 'request', actor: context.actor }, owner)
  assert.deepEqual((await sources()).rows, [{ id, kind: 'request', status: 'pending', createdAt: context.now,
    name: requestInput.name, city: requestInput.city, source: requestInput.source }])
  assert.deepEqual((await sources({ ...context, actor: 'another-visitor' })).rows, [])
  await assert.rejects(sources({ ...context, actor: '' }), { code: 'UNAUTHORIZED' })

  const working = { ...context, now: '2026-11-24T02:00:00.000Z' }
  await operations.adminReviewTask({ id, status: 'working', publicReply: '录入准备中', updatedAt: context.now }, working)
  const shopInput = { ...shopFields, name: requestInput.name, inclusionRequestId: id, photos: [] }
  await assert.rejects(operations.adminSaveShop(shopInput, working), /至少一张图片/)
  assert.equal((await context.repo.get('tasks', id)).shopId, undefined)
  const { id: shopId } = await operations.adminSaveShop({ ...shopInput, photos: [photo('request-shop')] }, working)
  assert.equal((await context.repo.get('tasks', id)).shopId, shopId)
  assert.equal(await context.repo.total('shops'), 3)
  await assert.rejects(operations.adminSaveShop({ ...shopInput, photos: [photo('duplicate')] }, working), { code: 'CONFLICT' })
  assert.equal(await context.repo.total('shops'), 3)
  const [progress] = (await sources()).rows
  assert.equal(progress.status, 'working')
  assert.equal(progress.shop, undefined)
  assert.equal(progress.reply, undefined)
  await assert.rejects(operations.adminReviewTask({ id, status: 'done', outcome: 'accepted', shopId, publicReply: '已收录' }, working), /已发布的探店视频/)

  await operations.adminSaveVideo({ title: '早饭探店', bloggerId: author.id, shopIds: [shopId],
    sourceUrl: 'BV1FanXao011', coverUploadId: 'video-baozi', status: 'published' }, working)
  const decision = { id, status: 'done', outcome: 'accepted', shopId, publicReply: '已核对并收录这家店铺' }
  await assert.rejects(operations.adminReviewTask({ ...decision, updatedAt: context.now }, working), { code: 'CONFLICT' })
  await operations.adminReviewTask({ ...decision, updatedAt: working.now }, working)
  const [done] = (await sources()).rows
  assert.equal(done.outcome, 'accepted')
  assert.equal(done.reply, decision.publicReply)
  assert.equal(done.reviewedAt, working.now)
  assert.deepEqual(done.shop, { id: shopId, name: requestInput.name, photo: 'https://images.example/thumb-request-shop' })
  await assert.rejects(operations.adminReviewTask(decision, working), { code: 'CONFLICT' })
  const shop = await context.repo.get('shops', shopId)
  await context.repo.put('shops', { ...shop, status: 'archived' })
  assert.equal((await sources()).rows[0].shop, undefined)
})

test('未收录的申请公开给申请人的回复，历史内部说明仍仅供运营查看', async () => {
  const context = fixture()
  const base = { name: '巷口糖水', city: '成都', source: '本地食记' }
  const current = await catalog.submitShopRequest({ ...base, requestId: 'decline' }, context)
  const legacy = await catalog.submitShopRequest({ ...base, requestId: 'legacy' }, context)
  const decision = { id: current.id, status: 'done', outcome: 'declined' }
  await assert.rejects(operations.adminReviewTask({ ...decision, publicReply: '' }, context), /请填写给申请人的回复/)
  await operations.adminReviewTask({ ...decision, publicReply: '来源未包含该店铺，请补充资料后再次申请' }, context)
  await operations.adminReviewTask({ id: legacy.id, status: 'done', resolution: '历史内部处理说明' }, context)
  const { rows } = await catalog.listMyActivity({ kind: 'request' }, context)
  const declined = rows.find(({ id }) => id === current.id)
  const historical = rows.find(({ id }) => id === legacy.id)
  assert.equal(declined.outcome, 'declined')
  assert.match(declined.reply, /补充资料/)
  assert.equal(declined.shop, undefined)
  assert.equal(historical.status, 'done')
  assert.equal(historical.reply, '')
  assert.equal(JSON.stringify(rows).includes('历史内部处理说明'), false)
})

test('个人评论按提交时间倒序分页，每条记录只出现一次', async () => {
  const context = fixture()
  const { first } = await published(context)
  const { id } = await catalog.submitComment({ shopId: first.id, requestId: 'pagination', body: '第一条' }, context)
  const original = await context.repo.get('comments', id)
  for (let i = 1; i <= 20; i++) {
    const createdAt = new Date(Date.parse(context.now) + i * 60_000).toISOString()
    await context.repo.put('comments', { ...original, id: `comment-${i}`, createdAt })
  }
  const firstPage = await catalog.listMyActivity({ kind: 'comments' }, context)
  assert.equal(firstPage.rows.length, 20)
  assert.equal(firstPage.rows[0].id, 'comment-20')
  assert.equal(firstPage.next, 20)
  const lastPage = await catalog.listMyActivity({ kind: 'comments', cursor: firstPage.next }, context)
  assert.deepEqual(lastPage.rows.map((row) => row.id), [id])
  assert.equal(lastPage.next, null)
})

test('店铺收藏按账号隔离，重复保存不产生新记录，下架店铺仍可取消收藏', async () => {
  const context = fixture()
  const { first, second } = await published(context)
  const other = { ...context, actor: 'another-visitor' }
  const save = (shopId, favorite = true, owner = context) => catalog.setShopFavorite({ shopId, favorite }, owner)
  const list = (owner = context) => catalog.listShopFavorites({ actor: 'visitor' }, owner)
  const details = (owner) => catalog.getShopDetail({ id: first.id, includeFavorite: true }, owner)

  assert.equal((await details(context)).favorite, false)
  await save(second.id)
  await save(first.id, true, { ...context, now: '2026-11-24T02:00:00.000Z' })
  await save(second.id, true, { ...context, now: '2026-11-25T02:00:00.000Z' })
  await save(second.id, true, other)

  const { rows, next } = await list()
  assert.deepEqual(rows.map(({ id }) => id), [first.id, second.id])
  assert.equal(next, null)
  assert.match(rows[0].photo, /thumb-cover$/)
  assert.equal(rows[0].address, shopFields.address)
  assert.equal((await details(context)).favorite, true)
  assert.equal((await details(other)).favorite, false)
  assert.deepEqual((await list(other)).rows.map(({ id }) => id), [second.id])
  await assert.rejects(list({ ...context, actor: '' }), { code: 'UNAUTHORIZED' })
  await assert.rejects(save(first.id, 'false'), { code: 'INVALID_INPUT' })

  const shop = await context.repo.get('shops', second.id)
  await context.repo.put('shops', { ...shop, status: 'archived' })
  const [unavailable] = (await list(other)).rows
  assert.equal(unavailable.available, false)
  assert.equal(unavailable.photo, '')
  assert.equal(unavailable.address, '')
  await assert.rejects(save(second.id), { code: 'NOT_FOUND' })
  await save(second.id, false, other)
  await save(second.id, false, other)
  assert.equal((await list(other)).rows.length, 0)
  assert.equal((await list()).rows.length, 2)
})

test('套餐图片必填，支持上传与外链，列表返回套餐缩略图', async () => {
  const context = fixture()
  const { first } = await published(context)
  await operations.adminSetMeituan({ enabled: true }, context)
  const fields = { shopId: first.id, title: '午市套餐', price: 20, appId: 'wx2c348cf579062e56', path: 'pages/order', status: 'active' }
  await assert.rejects(operations.adminSaveOffer(fields, context), /添加套餐图片/)
  const { id } = await operations.adminSaveOffer({ ...fields, photoUploadId: 'offer-cover' }, context)
  const readOffer = async () => (await catalog.getShopDetail({ id: first.id }, context)).offers[0]
  assert.equal((await readOffer()).originalPrice, undefined)
  assert.equal((await readOffer()).photoFileId, 'cloud://offer-cover')

  const edit = { ...fields, id, updatedAt: context.now }
  await assert.rejects(operations.adminSaveOffer({ ...edit, photoUploadId: 'shop-cover' }, context), /图片不可用/)
  const record = await operations.adminRecord({ section: 'offers', id }, context)
  assert.equal(record.shop.name, shopFields.name)
  assert.equal(record.photo, 'https://images.example/offer-cover')
  const list = await operations.adminList({ section: 'offers', status: 'active' }, context)
  assert.equal(list.rows[0].shopName, shopFields.name)
  assert.equal(list.rows[0].thumbnail, record.photo)
  assert.equal(list.rows[0].thumbnailFileId, 'cloud://offer-cover')
  assert.equal((await readOffer()).photoFileId, 'cloud://offer-cover')
  assert.equal((await readOffer()).photoUploadId, undefined)
  await operations.adminSaveOffer({ ...edit, price: 18 }, context)
  assert.equal((await readOffer()).photo, record.photo)

  const photoLink = 'https://images.example/menu.jpg'
  await operations.adminSaveOffer({ ...edit, photoUploadId: '', photoLink, originalPrice: 30 }, context)
  assert.equal((await readOffer()).photo, photoLink)
  assert.equal((await readOffer()).photoFileId, undefined)
  assert.equal((await readOffer()).originalPrice, 30)
  await assert.rejects(operations.adminSaveOffer({ ...edit, photoUploadId: '', photoLink: '' }, context), /添加套餐图片/)
  assert.equal((await readOffer()).photo, photoLink)
  await assert.rejects(operations.adminImportOffers({ rows: [fields] }, context), /套餐图片链接/)
  await operations.adminImportOffers({ rows: [{ ...fields, photoLink }] }, context)
  const imported = await operations.adminList({ section: 'offers', status: 'paused' }, context)
  assert.equal(imported.rows[0].thumbnail, photoLink)
})

test('店铺能同时录入多个套餐和平台店铺，也能单独清除平台入口', async () => {
  const context = fixture()
  const platformShop = { appId: 'wx2c348cf579062e56', path: 'pages/store?id=123' }
  const offer = { ...platformShop, path: 'pages/order', title: '午市套餐', price: 28, status: 'active', photoUploadId: 'offer-lunch' }
  await assert.rejects(operations.adminSaveShop({ ...shopFields, offerChanges: [{ ...offer, photoUploadId: '' }] }, context), /添加套餐图片/)
  const { id } = await operations.adminSaveShop({ ...shopFields, platformShop,
    offerChanges: [offer, { ...offer, title: '双人套餐', price: '56', photoUploadId: 'offer-dinner' }],
  }, context)
  const read = () => operations.adminRecord({ section: 'shops', id, includeOffers: true }, context)
  const saved = await read()
  assert.deepEqual(saved.platformShop, platformShop)
  assert.equal(saved.offers.length, 2)
  assert.equal(saved.offers.find(({ title }) => title === '双人套餐').photo, 'https://images.example/offer-dinner')

  const { id: author } = await operations.adminSaveBlogger(bloggerFields, context)
  await operations.adminSaveVideo({ title: '巷口食记', bloggerId: author, sourceUrl: 'BV1FanXao012',
    coverUploadId: 'video-cover', shopIds: [id], status: 'published',
  }, context)
  const detail = () => catalog.getShopDetail({ id }, context)
  assert.deepEqual((await detail()).platformShop, platformShop)
  assert.deepEqual((await detail()).offers, [])
  await operations.adminSetMeituan({ enabled: true }, context)
  assert.equal((await detail()).offers.length, 2)

  context.now = '2026-11-24T02:00:00.000Z'
  await operations.adminSaveShop({ ...shopFields, id, updatedAt: saved.updatedAt, platformShop: null }, context)
  assert.equal((await detail()).platformShop, undefined)
  assert.equal((await detail()).offers.length, 2)
})

test('录入探店和单独录入使用相同套餐校验，视频关联摘要按店铺顺序返回', async () => {
  const context = fixture()
  const existing = await operations.adminSaveShop({ ...shopFields, poiId: 'existing-deals-shop' }, context)
  const platformShop = { appId: 'wx2c348cf579062e56', path: 'pages/store' }
  const offer = { ...platformShop, path: 'pages/order', title: '午市套餐', price: 28, status: 'active', photoUploadId: 'offer-lunch' }
  const visit = {
    requestId: 'visit-with-deals',
    video: { title: '面馆探店', sourceUrl: 'BV1FanXao013', coverUploadId: 'video-cover', status: 'published' },
    blogger: bloggerFields,
    shops: [
      { id: existing.id, updatedAt: context.now, platformShop, offerChanges: [offer] },
      { ...shopFields, name: '东店', address: '中心路 2 号', poiId: 'new-deals-shop', platformShop, offerChanges: [{ ...offer, price: -1 }] },
    ],
  }
  await assert.rejects(operations.adminSaveVisit(visit, context), /现价超出范围/)
  assert.equal(await context.repo.total('offers'), 0)
  assert.equal(await context.repo.total('shops'), 1)
  assert.equal((await context.repo.get('shops', existing.id)).platformShop, undefined)
  visit.shops[1].offerChanges[0].price = 36
  const { id } = await operations.adminSaveVisit(visit, context)
  assert.deepEqual(await operations.adminSaveVisit(visit, context), { id })
  const record = await operations.adminRecord({ section: 'videos', id, includeVisitDetails: true }, context)
  assert.deepEqual(record.visitShops.map(({ name, hasCover }) => [name, hasCover]), [[shopFields.name, true], ['东店', true]])
  assert.equal(record.visitBlogger.name, bloggerFields.name)
  const saved = await operations.adminRecord({ section: 'shops', id: existing.id, includeOffers: true }, context)
  assert.equal(saved.offers.length, 1)
  assert.deepEqual(saved.platformShop, platformShop)
  assert.equal(await context.repo.total('offers'), 2)

  const other = record.visitShops[1]
  await assert.rejects(operations.adminSaveShop({ ...shopFields, ...other, updatedAt: context.now, poiId: 'new-deals-shop',
    offerChanges: [{ ...saved.offers[0], status: 'paused' }],
  }, context), /只能编辑当前店铺的套餐/)
})

test('首页博主目录支持每批读取 60 位，旧列表分页仍为 20 位', async () => {
  const context = fixture()
  for (let index = 0; index < 61; index++) {
    const id = String(index).padStart(3, '0')
    await context.repo.put('bloggers', { id, name: '博主' + id, status: 'active' })
  }
  const original = await catalog.listBloggers({}, context)
  const initial = await catalog.listBloggers({ limit: 60 }, context)
  const next = await catalog.listBloggers({ limit: 60, cursor: initial.next }, context)
  assert.equal(original.results.length, 20)
  assert.equal(initial.results.length, 60)
  assert.equal(next.results.length, 1)
  assert.equal(new Set([...initial.results, ...next.results].map(({ id }) => id)).size, 61)
})

test('图片上传确认校验文件用途、归属、大小与文件头', async () => {
  const repo = memory()
  const storage = {
    async getUploadMetadata() { return { data: { fileId: 'cloud://test-image' } } },
    async getTempFileURL({ fileList }) { return { fileList: fileList.map((fileID) => ({ fileID, tempFileURL: 'https://storage.example/photo.jpg' })) } },
  }
  let length = 6 * 1024 * 1024
  let header = Buffer.from('hello world!')
  let status = 567
  const media = createMedia(storage, repo, (_url, { headers }, receive) => {
    assert.equal(headers.Range, 'bytes=0-11')
    const request = Object.assign(new EventEmitter(), { setTimeout() {} })
    const response = Readable.from([header])
    Object.assign(response, { statusCode: status, headers: { 'content-range': 'bytes 0-11/' + length } })
    queueMicrotask(() => receive(response))
    return request
  })
  const ticket = await media.prepare({ kind: 'video', extension: 'jpg' }, 'operator')
  await assert.rejects(media.complete(ticket.id, 'visitor'), { code: 'UNAUTHORIZED' })
  await assert.rejects(media.complete(ticket.id, 'operator'), { code: 'UNAVAILABLE', message: /567/ })
  status = 206
  await assert.rejects(media.complete(ticket.id, 'operator'), /不超过 5 MB/)
  length = 1000
  await assert.rejects(media.complete(ticket.id, 'operator'), /JPG、PNG 或 WebP/)
  header = Buffer.from([255, 216, 255, 225, 0, 24, 0, 0, 0, 0, 0, 0])
  assert.equal((await media.complete(ticket.id, 'operator')).fileId, 'cloud://test-image')
  await assert.rejects(media.asset(ticket.id, 'avatar', 'operator'), /本次/)
  assert.equal((await media.asset(ticket.id, 'video', 'operator')).fileId, 'cloud://test-image')
  const offerTicket = await media.prepare({ kind: 'offer', extension: 'jpg' }, 'operator')
  assert.match(offerTicket.path, /^fanxao-media\/offer\/[a-f0-9-]{36}\.jpg$/)
  await media.complete(offerTicket.id, 'operator')
  assert.equal((await media.asset(offerTicket.id, 'offer', 'operator')).fileId, 'cloud://test-image')
})

test('静默登录为新用户分配昵称，重复启动保留已有资料', async () => {
  const context = fixture()
  const initial = await ensureMyProfile(context)
  assert.match(initial.nickname, /^饭友 \d{6}$/)
  assert.equal(initial.avatarFileId, '')
  assert.equal(initial.createdAt, context.now)
  const later = { ...context, now: '2026-11-24T02:00:00.000Z' }
  assert.deepEqual(await ensureMyProfile(later), initial)
  assert.equal((await profiles.getMyProfile({}, later)).nickname, initial.nickname)
  await profiles.saveMyProfile({ nickname: '饭团' }, later)
  assert.deepEqual(await ensureMyProfile(context), { ...initial, nickname: '饭团', updatedAt: later.now })
  assert.equal(await context.repo.total('profiles'), 1)
})

test('系统昵称碰撞时换号，手动改名使用同一套查重规则', async () => {
  const first = { ...fixture(), actor: 'collision-124' }
  const second = { ...first, actor: 'collision-278' }
  const one = await ensureMyProfile(first)
  const two = await ensureMyProfile(second)
  assert.equal(one.nickname, '饭友 433231')
  assert.match(two.nickname, /^饭友 \d+$/)
  assert.notEqual(two.nickname, one.nickname)
  assert.deepEqual(await ensureMyProfile(second), two)
  await assert.rejects(profiles.saveMyProfile({ nickname: ` ${one.nickname} ` }, second), { code: 'CONFLICT' })
  assert.deepEqual(await ensureMyProfile(second), two)
  await profiles.saveMyProfile({ nickname: '旅行饭团' }, first)
  assert.equal((await profiles.saveMyProfile({ nickname: one.nickname }, second)).nickname, one.nickname)
})

test('并发保存相同自选昵称时只有一个账号成功', async () => {
  const first = fixture()
  const second = { ...first, actor: 'second-visitor' }
  const initialNames = [(await ensureMyProfile(first)).nickname, (await ensureMyProfile(second)).nickname]
  const results = await Promise.allSettled([
    profiles.saveMyProfile({ nickname: '同一个名字' }, first),
    profiles.saveMyProfile({ nickname: ' 同一个名字 ' }, second),
  ])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  for (const [index, context] of [first, second].entries()) {
    const profile = await ensureMyProfile(context)
    if (results[index].status === 'fulfilled') assert.equal(profile.nickname, '同一个名字')
    else {
      assert.equal(results[index].reason.code, 'CONFLICT')
      assert.equal(profile.nickname, initialNames[index])
    }
  }
})

test('旧昵称先于新申请保留，旧记录重名由最早建档者保留', async () => {
  const first = fixture()
  const second = { ...first, actor: 'legacy-visitor', now: '2026-11-24T02:00:00.000Z' }
  const nickname = '老饭友'
  for (const context of [second, first]) {
    await context.repo.put('profiles', { id: idFor(context.actor), nickname, avatarFileId: '', createdAt: context.now })
  }
  const newcomer = { ...first, actor: 'new-visitor' }
  await assert.rejects(profiles.saveMyProfile({ nickname }, newcomer), { code: 'CONFLICT' })

  const updated = await ensureMyProfile(second)
  assert.notEqual(updated.nickname, nickname)
  assert.equal(updated.legacyNickname, nickname)
  assert.equal((await ensureMyProfile(first)).nickname, nickname)
  await assert.rejects(profiles.saveMyProfile({ nickname }, newcomer), { code: 'CONFLICT' })
})

test('微信登录凭证换取的账号须与云调用身份一致', async () => {
  const identity = { appId: 'wx-test', appSecret: 'test-secret', actor: 'test-actor' }
  await verifyLoginCode('test-code', identity, async (url) => {
    assert.equal(url.origin, 'https://api.weixin.qq.com')
    assert.equal(url.pathname, '/sns/jscode2session')
    assert.equal(url.searchParams.get('js_code'), 'test-code')
    return { openid: identity.actor }
  })
  await assert.rejects(verifyLoginCode('test-code', identity, async () => ({ openid: 'other' })), { code: 'UNAUTHORIZED' })
  await assert.rejects(verifyLoginCode('test-code', identity, async () => ({ errcode: 40029 })), { code: 'UNAUTHORIZED' })
  await verifyLoginCode('test-code', { ...identity, appSecret: '' }, async () => assert.fail('云调用身份已由微信提供'))
})

test('个人资料按调用者隔离，改名保留头像，替换或恢复默认时清理旧文件', async () => {
  const context = fixture()
  const image = Buffer.from([255, 216, 255, 225, 0, 24, 0, 0, 0, 0, 0, 0])
  const avatarBase64 = image.toString('base64')
  const files = new Set()
  context.media = createMedia({
    async uploadFile({ cloudPath, fileContent }) {
      assert.match(cloudPath, /^fanxao-profile-avatars\/[a-f0-9-]+\.jpg$/)
      assert.deepEqual(fileContent, image)
      const fileID = 'cloud://test-env.test-bucket/' + cloudPath
      files.add(fileID)
      return { fileID }
    },
    async getTempFileURL({ fileList }) {
      return { fileList: fileList.filter((fileID) => files.has(fileID)).map((fileID) =>
        ({ fileID, tempFileURL: 'https://storage.example/' + fileID.split('/').at(-1) })) }
    },
    async deleteFile({ fileList }) {
      for (const fileId of fileList) files.delete(fileId)
      return { fileList: fileList.map((fileID) => ({ fileID, status: 0 })) }
    },
  }, context.repo)
  const empty = await profiles.getMyProfile({}, context)
  assert.match(empty.nickname, /^饭友 \d{6}$/)
  assert.deepEqual(empty, { nickname: empty.nickname, avatar: '', hasAvatar: false })
  const saved = await profiles.saveMyProfile({ nickname: ' 饭团 ', avatarBase64 }, context)
  assert.equal(saved.nickname, '饭团')
  assert.equal(saved.hasAvatar, true)
  const [firstFileId] = files
  const other = await profiles.getMyProfile({ actor: context.actor }, { ...context, actor: 'other' })
  assert.deepEqual(other, { ...empty, nickname: other.nickname })
  assert.match(other.nickname, /^饭友 \d{6}$/)
  assert.deepEqual(await profiles.saveMyProfile({ nickname: '饭小探' }, context), { ...saved, nickname: '饭小探' })
  await assert.rejects(profiles.saveMyProfile({ nickname: '临时昵称', avatarBase64: 'invalid-base64' }, context), /请选择/)
  assert.equal((await profiles.getMyProfile({}, context)).nickname, '饭小探')
  assert.equal(files.size, 1)
  const updated = await profiles.saveMyProfile({ avatarBase64 }, context)
  assert.notEqual(updated.avatar, saved.avatar)
  assert.equal(files.has(firstFileId), false)
  await assert.rejects(profiles.saveMyProfile({ avatarLink: 'https://images.example/my-avatar.png' }, context), /外部链接/)
  assert.deepEqual(await profiles.getMyProfile({}, context), updated)
  assert.equal(files.size, 1)
  assert.deepEqual(await profiles.saveMyProfile({ avatarBase64: null }, context), { ...empty, nickname: '饭小探' })
  assert.equal(files.size, 0)
  const legacy = await ensureMyProfile(context)
  await context.repo.put('profiles', { ...legacy, avatarFileId: 'https://images.example/legacy.png' })
  assert.deepEqual(await profiles.getMyProfile({}, context), { ...empty, nickname: '饭小探' })
})

test('聚焦店铺时先移动中心，再保持目标居中放大', () => {
  const from = { lat: 34, lng: 110, zoom: 4.5 }
  const target = { lat: 22.54, lng: 114.06, zoom: 16 }
  assert.deepEqual(cameraStops(from, target), [{ ...target, zoom: from.zoom }, target])
  assert.deepEqual(cameraStops(target, from), [{ ...target, zoom: from.zoom }, from])
  assert.deepEqual(cameraStops({ ...target, zoom: from.zoom }, target), [target])

  const view = { north: 45, south: 24, west: 96, east: 124 }
  const [focused] = cameraStops(viewportCamera(view, from.zoom), target)
  const [firstSW, firstNE] = cameraFrame(view, from.zoom, focused)
  const centered = { north: firstNE.latitude, south: firstSW.latitude, west: firstSW.longitude, east: firstNE.longitude }
  const [finalSW, finalNE] = cameraFrame(centered, from.zoom, target)
  const final = { north: finalNE.latitude, south: finalSW.latitude, west: finalSW.longitude, east: finalNE.longitude }
  for (const bounds of [centered, final]) {
    const point = projectMapPoint(target.lat, target.lng, bounds, 1, 1)
    assert.ok(Math.abs(point.x - 0.5) < 1e-8 && Math.abs(point.y - 0.5) < 1e-8)
  }
  assert.equal(centered.east - centered.west, view.east - view.west)
  assert.ok((final.east - final.west) < (centered.east - centered.west) / 100)
})

test('市域取景给分散店铺留出边距，单店回退到正常缩放', () => {
  const current = { zoom: 9, bounds: { west: 104, east: 106, north: 31.7, south: 30 } }
  const city = { west: 104.04, east: 105.36, north: 31.4, south: 30.25 }
  const camera = fitMapBounds(city, { width: 390, height: 400 }, 4, 13, current)
  assert.equal(camera.zoom, 9)
  const [sw, ne] = cameraFrame(current.bounds, current.zoom, camera)
  assert.ok(sw.longitude < city.west && sw.latitude < city.south && ne.longitude > city.east && ne.latitude > city.north)
  const single = { west: 104.06, east: 104.06, north: 30.65, south: 30.65 }
  assert.equal(fitMapBounds(single, { width: 390, height: 400 }, 4, 13, current).zoom, 13)
})

test('城市标记返回实际店铺范围，聚焦后只读取该市符合筛选的店铺', async () => {
  const context = fixture()
  const { first, second, nextAuthor } = await published(context)
  const east = await context.repo.get('shops', second.id)
  await context.repo.put('shops', { ...east, lat: 31.0, lng: 104.9 })
  const overview = await catalog.getMap({ layer: 'cities' }, context)
  assert.deepEqual(overview.cities[0].shopBounds, { north: 31, south: 30.65, west: 104.06, east: 104.9 })
  const bounds = { north: 32, south: 30, west: 103, east: 106 }
  const { shops } = await catalog.getMap({ layer: 'shops', bounds, cityCode: '510100', bloggerId: nextAuthor.id }, context)
  assert.deepEqual(shops.map(({ id }) => id), [first.id])
  assert.deepEqual((await catalog.getMap({ layer: 'shops', bounds, cityCode: '440300' }, context)).shops, [])
})

test('行政区划轮廓支持直辖市市级编码和多个独立边界', async () => {
  const result = await districtOutline({ name: '北京市', cityCode: '110100' }, 'test', async (endpoint) => {
    const query = new URL(endpoint).searchParams
    assert.equal(query.get('keyword'), '110000')
    assert.equal(query.get('get_polygon'), '1')
    return { status: 0, result: [[{ id: '110000', location: { lng: 116.4, lat: 39.9 }, polygon: [
      [116, 39.2, 117.4, 39.4, 116.3, 40.7], [[39.4, 116.8], [39.5, 116.9], [39.4, 117.01]],
    ] }]] }
  })
  assert.deepEqual(result.bounds, { north: 40.7, south: 39.2, east: 117.4, west: 116 })
  assert.equal(result.rings.length, 2)
  assert.deepEqual(result.rings[1][0], { latitude: 39.4, longitude: 116.8 })
})

test('地图封面避开屏幕边缘、控件和其它封面', () => {
  const cover = { width: 60, height: 45 }
  const pin = { width: 19, height: 22, gap: 6 }
  const rendered = placeCovers([
    { id: 1, x: 3, y: 120 }, { id: 2, x: 95, y: 112 }, { id: 3, x: 103, y: 113, selected: true },
    { id: 4, x: 168, y: 212 }, { id: 5, x: 114, y: 192 },
  ], 220, 270, [{ left: 158, top: 170, right: 220, bottom: 270 }], cover, pin)
  assert.deepEqual(rendered, [
    { id: 3, offsetX: 30, below: false }, { id: 2, offsetX: 30, below: true }, { id: 5, offsetX: 30, below: true },
  ])
  assert.deepEqual(placeCovers([{ id: 1, x: 24, y: 72 }, { id: 2, x: 365, y: 355 }], 392, 392, [], { width: 176, height: 62 }, pin), [
    { id: 1, offsetX: 14, below: true }, { id: 2, offsetX: 162, below: false },
  ])
})

test('已签名的文件从存储源站读取，其余文件继续使用微信云存储链接', async () => {
  const directId = 'cloud://direct-id'
  const legacyId = 'cloud://legacy-id'
  const externalUrl = 'https://images.example/photo.jpg'
  const storage = {
    async getTempFileURL({ fileList }) {
      assert.deepEqual(fileList, [legacyId])
      return { fileList: [{ fileID: legacyId, tempFileURL: 'https://storage.example/legacy.jpg' }] }
    },
  }
  const media = createMedia(storage, memory(), undefined, async (id) => {
    assert.match(id, /^cloud:\/\//)
    return id === directId ? 'https://cos.example/photo.jpg' : ''
  })
  assert.deepEqual(await media.urls([directId, legacyId, directId, externalUrl]), {
    [directId]: 'https://cos.example/photo.jpg',
    [legacyId]: 'https://storage.example/legacy.jpg',
    [externalUrl]: externalUrl,
  })
})

test('地图封面使用当前视野投影，视野外的标记不会挤进屏幕', () => {
  const bounds = { north: 23, south: 22, west: 114, east: 115 }
  assert.deepEqual(projectMapPoint(23, 114, bounds, 400, 300), { x: 0, y: 0 })
  assert.deepEqual(projectMapPoint(22, 115, bounds, 400, 300), { x: 400, y: 300 })
  const center = projectMapPoint(22.5, 114.5, bounds, 400, 300)
  const outside = projectMapPoint(22.5, 115.2, bounds, 400, 300)
  assert.deepEqual(placeCovers([{ id: 1, ...center }, { id: 2, ...outside }], 400, 300, [],
    { width: 60, height: 45 }, { width: 19, height: 22, gap: 6 }), [{ id: 1, offsetX: 30, below: false }])
  assert.equal(projectMapPoint(22, 114, { ...bounds, east: 114 }, 400, 300), null)
})

test('腾讯地图分店搜索保留点位信息，支持全国城市统计及分店分页', async () => {
  const cityPage = await poi({ keyword: '连锁店', pageIndex: 1 }, 'test', async (endpoint) => {
    assert.equal(new URL(endpoint).searchParams.get('boundary'), 'region(全国)')
    return { status: 0, count: 40, cluster: [{ title: '济源市', count: 22 }], data: [] }
  })
  assert.deepEqual(cityPage, { rows: [], cities: [{ name: '济源市', count: 22 }], next: null })
  const branches = await poi({ keyword: '连锁店', city: '济源市', pageIndex: 1 }, 'test', async (endpoint) => {
    assert.equal(new URL(endpoint).searchParams.get('boundary'), 'region(济源市,0)')
    return { status: 0, count: 22, data: [
      { id: 'branch', title: '连锁店（东街店）', address: '东街 1 号', tel: '12345', category: '美食:中餐厅',
        location: { lat: 35, lng: 112 }, ad_info: { city: '', province: '河南省', district: '济源市', adcode: 419001 } },
      { title: '没有地图点位的结果' },
    ] }
  })
  assert.deepEqual(branches, {
    cities: [], next: 2, rows: [{ id: 'branch', name: '连锁店（东街店）', address: '东街 1 号', lat: 35, lng: 112,
      city: '济源市', cityCode: '419001', district: '济源市', category: '中餐厅', phone: '12345' }],
  })
})
