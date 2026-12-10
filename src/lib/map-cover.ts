export const cardWidth = 200
export const cardHeight = 62
export const cardGap = 6
export const pinWidth = 19
export const pinHeight = 22

export interface ShopMapCard {
  name: string
  address: string
  shopCount: number
  photo?: string
  photoFileId?: string
}

export function shopCardAction(shopCount: number) { return shopCount > 1 ? `查看 ${shopCount} 家 ›` : '查看详情 ›' }

async function downloadMapCover(card: ShopMapCard) {
  if (card.photoFileId) {
    try {
      const { tempFilePath } = await wx.cloud.downloadFile({ fileID: card.photoFileId })
      if (tempFilePath) return tempFilePath
    } catch { /* Try the signed image URL when cloud download is unavailable. */ }
  }
  if (card.photo) {
    const { path } = await wx.getImageInfo({ src: card.photo })
    return path
  }
}

const maxCoverDownloads = 3
const maxCachedCovers = 60
const coverRetryDelay = 20_000

function coverKey({ photo, photoFileId }: ShopMapCard) { return photoFileId || photo || '' }

export function createMapCoverQueue(paths: Map<string, string>, download = downloadMapCover) {
  const active = new Set<string>()
  const retryAfter = new Map<string, number>()
  let visible = new Map<string, ShopMapCard>()
  let paused = true
  let disposed = false

  function source(card: ShopMapCard) {
    return paths.get(coverKey(card)) ?? (card.photoFileId ? '' : card.photo || '')
  }

  function setPath(key: string, path: string) {
    if (!paths.has(key) && paths.size >= maxCachedCovers) {
      for (const cachedKey of paths.keys()) {
        if (visible.has(cachedKey) || active.has(cachedKey)) continue
        paths.delete(cachedKey)
        retryAfter.delete(cachedKey)
        break
      }
    }
    if (paths.get(key) !== path) paths.set(key, path)
  }

  async function load(key: string, card: ShopMapCard) {
    const retry = paths.has(key)
    active.add(key)
    let path: string | undefined
    try { path = await download(card) }
    catch { /* A failed cover can be retried in a later viewport. */ }
    active.delete(key)
    if (disposed) return
    setPath(key, path || '')
    if (!path || retry) retryAfter.set(key, Date.now() + coverRetryDelay)
    else retryAfter.delete(key)
    drain()
  }

  function drain() {
    if (paused || disposed) return
    const now = Date.now()
    for (const [key, card] of visible) {
      if (active.size >= maxCoverDownloads) break
      if ((!card.photoFileId && !paths.has(key)) || active.has(key) || paths.get(key) || (retryAfter.get(key) ?? 0) > now) continue
      void load(key, card)
    }
  }

  function show(cards: ShopMapCard[]) {
    visible = new Map()
    for (const card of cards) {
      const key = coverKey(card)
      if (key && !visible.has(key)) visible.set(key, card)
    }
    paused = false
    drain()
  }

  function retry(card: ShopMapCard, failedSource: string) {
    const key = coverKey(card)
    if (!visible.has(key) || active.has(key) || failedSource !== source(card)) return
    setPath(key, '')
    drain()
  }

  return {
    source, show, retry,
    pause() { paused = true },
    dispose() { disposed = true; visible.clear() },
  }
}
