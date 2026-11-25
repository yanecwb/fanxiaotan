import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import test from 'node:test'
import { placeCovers, projectMapPoint } from '../shared/map-layout.ts'
import { catalog } from '../cloudfunctions/explore/catalog.js'
import { operations } from '../cloudfunctions/explore/operations.js'
import { createMedia } from '../cloudfunctions/explore/media.js'
import { poi } from '../cloudfunctions/explore/tencent-location.js'

function memory() {
  let state = {}
  function repository(read, apply) {
    return {
      async get(table, id) { return structuredClone(read()[table]?.[id] ?? null) },
      async put(table, row) { (read()[table] ??= {})[row.id] = structuredClone(row); return row },
      async remove(table, id) { delete read()[table]?.[id] },
      async list(table, { match = {}, ids = {}, range = {}, like = {} } = {}, { limit = 100, offset = 0, sort = [['updatedAt', 'desc']] } = {}) {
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
        }).slice(offset, offset + limit).map((row) => structuredClone(row))
      },
      async total(table, filter) { return (await this.list(table, filter)).length },
      point(lng, lat) { return { lng, lat } },
      async transaction(work) {
        const staged = structuredClone(read())
        const result = await work(repository(() => staged, () => {}))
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
      async urls(ids) { return Object.fromEntries(ids.filter(Boolean).map((id) => [id, 'https://images.example/' + id.slice(8)])) },
    },
  }
}

const photo = (name) => ({ uploadId: 'shop-' + name, thumbUploadId: 'thumb-' + name })
const shopFields = { city: '成都', cityCode: '510100', name: '巷口面馆', address: '中心路 1 号', lat: 30.65, lng: 104.06, status: 'published', photos: [photo('cover'), photo('inside')] }
const bloggerFields = { name: '食记', platform: '抖音', status: 'active', ownContent: true }

async function published(context) {
  const first = await operations.adminSaveShop(shopFields, context)
  const second = await operations.adminSaveShop({ ...shopFields, name: '巷口面馆东店', address: '建设路 2 号', lng: 104.09, photos: [photo('branch')] }, context)
  const author = await operations.adminSaveBlogger(bloggerFields, context)
  const nextAuthor = await operations.adminSaveBlogger({ ...bloggerFields, name: '饭点' }, context)
  const videoFields = { title: '两家店一起吃', bloggerId: author.id, platform: 'B 站', sourceUrl: 'https://example.com/video', coverUploadId: 'video-cover', shopIds: [first.id, second.id, first.id], status: 'published' }
  const firstVideo = await operations.adminSaveVideo(videoFields, context)
  const secondVideo = await operations.adminSaveVideo({ ...videoFields, bloggerId: nextAuthor.id, title: '巷口面馆试吃', shopIds: [first.id] }, context)
  return { first, second, author, nextAuthor, firstVideo, secondVideo }
}

test('发布门店需要封面，视频草稿也需要原片链接', async () => {
  const context = fixture()
  await assert.rejects(operations.adminSaveShop({ ...shopFields, photos: [] }, context), /至少一张图片/)
  const shop = await operations.adminSaveShop({ ...shopFields, status: 'draft', photos: [] }, context)
  assert.equal((await context.repo.get('shops', shop.id)).coverImageId, '')
  await assert.rejects(operations.adminSaveVideo({ title: '缺原片', status: 'draft' }, context), /原视频链接/)
  assert.equal(await context.repo.total('videos'), 0)
})

test('视频两侧关系独立，博主和门店筛选去重', async () => {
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
  assert.deepEqual((await catalog.getVideo({ id: firstVideo.id }, context)).shops.map(({ id }) => id), [first.id, second.id])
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

test('待办处理与门店复核原子更新，团购展示遵守平台开关', async () => {
  const context = fixture()
  const { first } = await published(context)
  const shop = await context.repo.get('shops', first.id)
  const feedback = await catalog.submitFeedback({ shopId: shop.id, requestId: 'new-address', type: 'address', note: '门牌有误' }, context)
  const fields = { ...shop, id: null, address: '中心路 2 号', checks: [true, false, false, true] }
  await assert.rejects(operations.adminReviewTask({ id: feedback.id, status: 'done', resolution: '复核', shopUpdate: { ...fields, lat: 1000 } }, context), /超出范围/)
  assert.equal((await context.repo.get('tasks', feedback.id)).status, 'pending')
  await operations.adminReviewTask({ id: feedback.id, status: 'done', resolution: '复核', shopUpdate: fields }, context)
  assert.equal((await catalog.getShopDetail({ id: shop.id }, context)).address, '中心路 2 号')
  await operations.adminSaveOffer({ shopId: shop.id, title: '午市套餐', price: 20, appId: 'wx0123456789abcdef', path: 'pages/order', status: 'active' }, context)
  assert.equal((await catalog.getShopDetail({ id: shop.id }, context)).offers.length, 0)
  await operations.adminSetMeituan({ enabled: true }, context)
  assert.equal((await catalog.getShopDetail({ id: shop.id }, context)).offers.length, 1)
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
})

test('地图封面避开屏幕边缘、控件和其它封面', () => {
  const rendered = placeCovers([
    { id: 1, x: 3, y: 120 }, { id: 2, x: 95, y: 112 }, { id: 3, x: 103, y: 113, selected: true },
    { id: 4, x: 168, y: 212 }, { id: 5, x: 114, y: 192 },
  ], 220, 270, [{ left: 158, top: 170, right: 220, bottom: 270 }], 60, 45)
  assert.deepEqual(rendered, [3, 5])
})

test('已签名的文件从存储源站读取，其余文件继续使用微信云存储链接', async () => {
  const directId = 'cloud://direct-id'
  const legacyId = 'cloud://legacy-id'
  const storage = {
    async getTempFileURL({ fileList }) {
      assert.deepEqual(fileList, [legacyId])
      return { fileList: [{ fileID: legacyId, tempFileURL: 'https://storage.example/legacy.jpg' }] }
    },
  }
  const media = createMedia(storage, memory(), undefined, async (id) => id === directId ? 'https://cos.example/photo.jpg' : '')
  assert.deepEqual(await media.urls([directId, legacyId, directId]), {
    [directId]: 'https://cos.example/photo.jpg',
    [legacyId]: 'https://storage.example/legacy.jpg',
  })
})

test('地图封面使用当前视野投影，视野外的标记不会挤进屏幕', () => {
  const bounds = { north: 23, south: 22, west: 114, east: 115 }
  assert.deepEqual(projectMapPoint(23, 114, bounds, 400, 300), { x: 0, y: 0 })
  assert.deepEqual(projectMapPoint(22, 115, bounds, 400, 300), { x: 400, y: 300 })
  const center = projectMapPoint(22.5, 114.5, bounds, 400, 300)
  const outside = projectMapPoint(22.5, 115.2, bounds, 400, 300)
  assert.deepEqual(placeCovers([{ id: 1, ...center }, { id: 2, ...outside }], 400, 300, [], 60, 45), [1])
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
