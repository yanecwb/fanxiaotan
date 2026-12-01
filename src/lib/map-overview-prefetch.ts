import type { Bounds, CityPoint, MapData } from '../../shared/domain'

export const cityOverviewMaxAge = 90_000
const waitForPrefetch = 150

interface CitySnapshot { data: MapData; loadedAt: number }
let startupSnapshot: Promise<CitySnapshot | undefined> | undefined

function isBounds(value: unknown): value is Bounds {
  if (!value || typeof value !== 'object') return false
  const { north, south, east, west } = value as Partial<Bounds>
  return typeof north === 'number' && typeof south === 'number' && south >= -90 && north <= 90 && south <= north &&
    typeof east === 'number' && typeof west === 'number' && west >= -180 && east <= 180 && west <= east
}

function isCity(value: unknown): value is CityPoint {
  if (!value || typeof value !== 'object') return false
  const { name, cityCode, count, lat, lng, shopBounds } = value as Partial<CityPoint>
  return typeof name === 'string' && Boolean(name.trim()) &&
    (cityCode === undefined || typeof cityCode === 'string') &&
    typeof count === 'number' && Number.isSafeInteger(count) && count > 0 &&
    typeof lat === 'number' && lat >= -90 && lat <= 90 &&
    typeof lng === 'number' && lng >= -180 && lng <= 180 &&
    (shopBounds === undefined || isBounds(shopBounds))
}

export function parseCitySnapshot(raw: string, now = Date.now()): CitySnapshot | undefined {
  if (!raw) return
  try {
    const payload: unknown = JSON.parse(raw)
    const snapshot = typeof payload === 'string' ? JSON.parse(payload) : payload
    if (!snapshot || typeof snapshot !== 'object') return
    const { version, generatedAt, total, cities } = snapshot as Record<string, unknown>
    if (version !== 1 || typeof generatedAt !== 'number' || !Number.isFinite(generatedAt) ||
      generatedAt > now || now - generatedAt >= cityOverviewMaxAge ||
      !Array.isArray(cities) || !cities.every(isCity) || total !== cities.reduce((sum, city) => sum + city.count, 0)) return
    return { loadedAt: generatedAt, data: { total, cities, shops: [] } }
  } catch { return undefined }
}

function readOnce(): Promise<CitySnapshot | undefined> {
  if (typeof wx.getBackgroundFetchData !== 'function') return Promise.resolve(undefined)
  return new Promise((resolve) => {
    let done = false
    function finish(snapshot?: CitySnapshot) {
      done = true
      clearTimeout(timeout)
      resolve(snapshot)
    }
    const timeout = setTimeout(finish, waitForPrefetch)
    function receive(result: { fetchedData: string; path?: string }) {
      if (done || result.path && result.path.replace(/^\//, '') !== 'pages/map/index') return
      const snapshot = parseCitySnapshot(result.fetchedData)
      if (snapshot) finish(snapshot)
    }
    try {
      wx.onBackgroundFetchData?.((result) => {
        if (result.fetchType === 'pre') receive(result)
      })
      wx.getBackgroundFetchData({ fetchType: 'pre', success: receive })
    } catch { finish() }
  })
}

export function readCitySnapshot() {
  startupSnapshot ??= readOnce()
  return startupSnapshot
}
