import type { MapData } from '../../shared/domain'
import { api } from './api'
import { sectionRevision } from './content-revisions'
import { cityOverviewMaxAge, readCitySnapshot } from './map-overview-prefetch'

let cached: { revision: number; loadedAt: number; data: MapData } | undefined
let pending: { revision: number; result: Promise<MapData> } | undefined

async function fetchCityOverview(usePrefetch: boolean) {
  const snapshot = usePrefetch ? await readCitySnapshot() : undefined
  if (snapshot && Date.now() - snapshot.loadedAt < cityOverviewMaxAge) return snapshot
  const data = await api<MapData>('getMap', { layer: 'cities' })
  return { data, loadedAt: Date.now() }
}

export function loadCityOverview() {
  const revision = sectionRevision('shops') + sectionRevision('videos') + sectionRevision('bloggers')
  if (cached?.revision === revision && Date.now() - cached.loadedAt < cityOverviewMaxAge) return Promise.resolve(cached.data)
  if (pending?.revision === revision) return pending.result

  const result = fetchCityOverview(!cached && revision === 0).then((snapshot) => {
    if (pending?.result === result) cached = { revision, ...snapshot }
    return snapshot.data
  }).finally(() => { if (pending?.result === result) pending = undefined })
  pending = { revision, result }
  return result
}
