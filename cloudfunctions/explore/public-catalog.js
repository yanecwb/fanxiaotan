const stable = [['_id', 'asc']]
const available = { status: 'published' }

function readyShop(shop) { return shop?.status === 'published' && Boolean(shop.coverImageId) }
function readyBlogger(blogger) { return blogger?.status === 'active' }

async function all(repo, table, filter, { sort = stable, fields } = {}) {
  const result = []
  for (let offset = 0; ; offset += 80) {
    const rows = await repo.list(table, filter, { limit: 80, offset, sort, fields })
    result.push(...rows)
    if (rows.length < 80) return result
  }
}

async function related(repo, table, key, values, filter = {}, options) {
  const ids = [...new Set(values.filter(Boolean))]
  const work = []
  for (let offset = 0; offset < ids.length; offset += 20) {
    work.push(all(repo, table, { ...filter, ids: { ...filter.ids, [key]: ids.slice(offset, offset + 20) } }, options))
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

async function shopGraph(repo, shops, bloggerIds = []) {
  const ready = shops.filter(readyShop)
  const links = await related(repo, 'links', 'shopId', ready.map(({ id }) => id))
  const videos = await related(repo, 'videos', '_id', links.map(({ videoId }) => videoId), {
    match: available, ids: bloggerIds.length ? { bloggerId: bloggerIds } : undefined,
  })
  const bloggers = byId((await related(repo, 'bloggers', '_id', videos.map((video) => video.bloggerId), { match: { status: 'active' } })).filter(readyBlogger))
  const videoById = byId(videos.filter((item) => bloggers.has(item.bloggerId)))
  const linksByShop = group(links.filter(({ videoId }) => videoById.has(videoId)), 'shopId')
  const linksFor = (shopId) => linksByShop.get(shopId) || []
  return {
    shops: ready.filter(({ id }) => linksByShop.has(id)), bloggers, linksFor,
    videosFor(shopId) {
      return linksFor(shopId).map(({ videoId }) => videoById.get(videoId))
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id))
    },
  }
}

function cityKey(city) { return (city || '').replace(/市$/, '') }

async function getCityOverview(repo, bloggerIds = [], includeShop) {
  const cities = new Map()
  let total = 0
  // Stream shop summaries by page. Only relation and video rows for the current batch are read.
  for (let offset = 0; ; offset += 60) {
    const rows = await repo.list('shops', { match: available }, { offset, limit: 60, sort: stable })
    const { shops } = await shopGraph(repo, includeShop ? rows.filter(includeShop) : rows, bloggerIds)
    for (const shop of shops) {
      const key = shop.cityCode || cityKey(shop.city)
      const entry = cities.get(key) || { name: shop.city, cityCode: shop.cityCode, count: 0, lat: 0, lng: 0,
        shopBounds: { north: shop.lat, south: shop.lat, east: shop.lng, west: shop.lng } }
      entry.count += 1
      entry.lat += shop.lat
      entry.lng += shop.lng
      const area = entry.shopBounds
      area.north = Math.max(area.north, shop.lat)
      area.south = Math.min(area.south, shop.lat)
      area.east = Math.max(area.east, shop.lng)
      area.west = Math.min(area.west, shop.lng)
      cities.set(key, entry)
      total += 1
    }
    if (rows.length < 60) break
  }
  return { total, cities: [...cities.values()].map((entry) => ({ ...entry, lat: entry.lat / entry.count, lng: entry.lng / entry.count })), shops: [] }
}

module.exports = { available, byId, cityKey, getCityOverview, group, readyBlogger, readyShop, related, shopGraph }
