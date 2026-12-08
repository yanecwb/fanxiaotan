import { chinaDate, type BiliVideoInfo, type Blogger, type PageResult, type Video } from '../../../../shared/domain'
import { api } from '../../../lib/api'
import { sectionRevision } from '../../../lib/content-revisions'

type CardBlogger = Pick<Blogger, 'name' | 'avatar'> & { avatarFileId?: string }

export interface OpsVideoListFields {
  blogger?: CardBlogger | null
  bloggerId?: string
  visitDate?: string
  stats?: Video['stats']
  bilibili?: Pick<BiliVideoInfo, 'publishedAt' | 'stats'>
}

type BloggerRow = Pick<Blogger, 'id' | 'name'> & { thumbnail?: string; thumbnailFileId?: string }
let legacyBloggerCache: { revision: number; expiresAt: number; result: Promise<Map<string, CardBlogger>> } | undefined

async function readLegacyBloggers() {
  const bloggers = new Map<string, CardBlogger>()
  let cursor: number | null = 0
  do {
    const page: PageResult<BloggerRow> = await api('adminList', { section: 'bloggers', cursor })
    for (const row of page.rows) bloggers.set(row.id, { name: row.name, avatar: row.thumbnail, avatarFileId: row.thumbnailFileId })
    cursor = page.next
  } while (cursor !== null)
  return bloggers
}

export function loadOpsVideoBloggers() {
  const revision = sectionRevision('bloggers')
  const now = Date.now()
  if (legacyBloggerCache?.revision === revision && now < legacyBloggerCache.expiresAt) return legacyBloggerCache.result
  const result = readLegacyBloggers().catch((error: unknown) => {
    if (legacyBloggerCache?.result === result) legacyBloggerCache = undefined
    throw error
  })
  legacyBloggerCache = { revision, expiresAt: now + 10 * 60 * 1000, result }
  return result
}

export async function completeOpsVideoCards<Row extends OpsVideoListFields>(rows: Row[]) {
  const needsLegacyBloggers = rows.some((row) => row.blogger === undefined && row.bloggerId)
  const bloggers = needsLegacyBloggers ? await loadOpsVideoBloggers().catch(() => undefined) : undefined
  for (const row of rows) {
    if (row.blogger === undefined && row.bloggerId) row.blogger = bloggers?.get(row.bloggerId)
    if (!row.bilibili) continue
    row.visitDate = chinaDate(row.bilibili.publishedAt) || row.visitDate
    if (!row.stats) {
      const { view, like } = row.bilibili.stats || {}
      const stats = { view: recordedCount(view), like: recordedCount(like) }
      if (stats.view != null || stats.like != null) row.stats = stats
    }
  }
}

function recordedCount(value?: number) {
  return value != null && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}
