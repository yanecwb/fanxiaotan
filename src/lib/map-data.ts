import type { Bounds, MapData, ShopPoint } from '../../shared/domain'

export type MapFilter = { bloggerId?: string; bloggerIds?: string[]; city?: string; cityCode?: string; categoryId?: string }
export type MapQuery = { key: string; filterKey: string; filter: MapFilter } &
  ({ layer: 'cities' } | { layer: 'shops'; bounds: Bounds })
type ShopQuery = MapQuery & { layer: 'shops' }
type ShopResult = { layer: 'shops'; shops: ShopPoint[]; bounds: Bounds; complete: boolean; filterKey: string; loadedAt: number }
type CityResult = { layer: 'cities'; data: MapData; loadedAt: number }
export type MapResult = CityResult | ShopResult
type FetchPage = (layer: MapQuery['layer'], filter: MapFilter, bounds?: Bounds, cursor?: number) => Promise<MapData>

const cacheAge = 10 * 60 * 1000
const maxCachedViews = 6
const pageSize = 60
const shopLimit = 180

function bufferedBounds(bounds: Bounds): Bounds {
  const latitude = (bounds.north - bounds.south) / 4
  const longitude = Math.max(0, bounds.east - bounds.west) / 4
  return {
    north: Math.min(90, bounds.north + latitude), south: Math.max(-90, bounds.south - latitude),
    west: Math.max(-180, bounds.west - longitude), east: Math.min(180, bounds.east + longitude),
  }
}

function containsViewport(coverage: Bounds, bounds: Bounds) {
  return bounds.west < bounds.east && coverage.west <= bounds.west && coverage.east >= bounds.east &&
    coverage.south <= bounds.south && coverage.north >= bounds.north
}

function intersects(a: Bounds, b: Bounds) {
  return a.west < b.east && a.east > b.west && a.south < b.north && a.north > b.south
}

function remember<T>(cache: Map<string, T>, key: string, result: T) {
  cache.delete(key)
  if (cache.size >= maxCachedViews) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
}

function fresh(result: { loadedAt: number }) { return Date.now() - result.loadedAt < cacheAge }

export function createMapDataLoader(fetchPage: FetchPage) {
  const cities = new Map<string, CityResult>()
  const shops = new Map<string, ShopResult>()
  const pages = new Map<string, Promise<MapData>>()
  const pendingBuffers = new Map<string, { filterKey: string; bounds: Bounds; result: Promise<ShopResult> }>()
  let revision = 0

  function request(query: MapQuery, bounds?: Bounds, cursor?: number) {
    const key = JSON.stringify([query.layer, query.filter, bounds, cursor])
    const pending = pages.get(key)
    if (pending) return pending
    const result = fetchPage(query.layer, query.filter, bounds, cursor).finally(() => {
      if (pages.get(key) === result) pages.delete(key)
    })
    pages.set(key, result)
    return result
  }

  function find(query: MapQuery) {
    if (query.layer === 'cities') {
      const entry = cities.get(query.key)
      if (!entry || !fresh(entry)) return
      remember(cities, query.key, entry)
      return entry
    }
    for (const [key, entry] of [...shops].reverse()) {
      if (entry.filterKey !== query.filterKey || !fresh(entry)) continue
      if (key !== query.key && (!entry.complete || !containsViewport(entry.bounds, query.bounds))) continue
      remember(shops, key, entry)
      return entry
    }
  }

  function loadBuffer(query: ShopQuery, currentRevision: number) {
    for (const pending of pendingBuffers.values()) {
      if (pending.filterKey === query.filterKey && containsViewport(pending.bounds, query.bounds)) return pending.result
    }
    const bounds = bufferedBounds(query.bounds)
    const key = 'buffer:' + query.key
    const result = request(query, bounds, 0).then((page) => {
      const entry: ShopResult = { layer: 'shops', shops: page.shops, bounds,
        complete: page.next == null, filterKey: query.filterKey, loadedAt: Date.now() }
      // Keep a complete buffer even when the gesture ended in a different viewport.
      if (currentRevision === revision) remember(shops, key, entry)
      return entry
    }).finally(() => {
      if (pendingBuffers.get(key)?.result === result) pendingBuffers.delete(key)
    })
    pendingBuffers.set(key, { filterKey: query.filterKey, bounds, result })
    return result
  }

  async function load(query: MapQuery, shouldBuffer: boolean, isCurrent: () => boolean): Promise<MapResult | undefined> {
    const currentRevision = revision
    if (query.layer === 'cities') {
      const data = await request(query)
      const entry: CityResult = { layer: 'cities', data, loadedAt: Date.now() }
      if (currentRevision === revision) remember(cities, query.key, entry)
      return entry
    }
    if (shouldBuffer && ![...shops.values()].some((entry) => entry.filterKey === query.filterKey &&
      entry.shops.length >= pageSize && fresh(entry) && intersects(entry.bounds, query.bounds))) {
      const buffer = await loadBuffer(query, currentRevision)
      if (buffer.complete) return buffer
    }
    if (!isCurrent()) return
    const found = new Map<string, ShopPoint>()
    let cursor: number | null | undefined = 0
    while (cursor != null && found.size < shopLimit && isCurrent()) {
      const page = await request(query, query.bounds, cursor)
      for (const shop of page.shops) found.set(shop.id, shop)
      if (page.next === cursor) throw new Error('地图店铺分页暂不可用')
      cursor = page.next
    }
    const entry: ShopResult = { layer: 'shops', shops: [...found.values()], bounds: query.bounds,
      complete: cursor == null, filterKey: query.filterKey, loadedAt: Date.now() }
    if (currentRevision === revision && (isCurrent() || entry.complete)) remember(shops, query.key, entry)
    return entry
  }

  function clear() {
    ++revision
    cities.clear()
    shops.clear()
    pages.clear()
    pendingBuffers.clear()
  }

  return { find, load, clear }
}
