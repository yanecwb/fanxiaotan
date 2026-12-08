import type { Blogger } from '../../shared/domain'
import { api } from './api'
import { sectionRevision } from './content-revisions'
import { retainSignedImageUrl } from './image-source'

export const HOME_BLOGGER_COUNT = 10
const orderKey = 'fanxao-blogger-order-v1'

type BloggerDirectory = { bloggers: Blogger[]; loadedAt: number }
let directory: BloggerDirectory = { bloggers: [], loadedAt: 0 }
let loadedRevision = -1
let pending: { revision: number; result: Promise<BloggerDirectory> } | undefined
let localOrder: string[] | undefined
let orderedHome: { directory: BloggerDirectory; order: string[]; bloggers: Blogger[] } | undefined

async function fetchDirectory(): Promise<BloggerDirectory> {
  const bloggers = new Map<string, Blogger>()
  const previous = new Map(directory.bloggers.map(({ id, avatar }) => [id, avatar]))
  let cursor: number | null = 0
  do {
    const page: { results: Blogger[]; next: number | null } = await api('listBloggers', { cursor, limit: 60 })
    for (const blogger of page.results) {
      bloggers.set(blogger.id, { ...blogger, avatar: retainSignedImageUrl(blogger.avatar, previous.get(blogger.id)) })
    }
    cursor = page.next
  } while (cursor !== null)
  return { bloggers: [...bloggers.values()], loadedAt: Date.now() }
}

export function loadBloggerDirectory() {
  const revision = sectionRevision('bloggers')
  if (loadedRevision === revision && Date.now() - directory.loadedAt < 10 * 60 * 1000) return Promise.resolve(directory)
  if (pending?.revision === revision) return pending.result

  const result = fetchDirectory().then((data) => {
    if (pending?.result === result) {
      directory = data
      loadedRevision = revision
    }
    return data
  }).finally(() => { if (pending?.result === result) pending = undefined })
  pending = { revision, result }
  return result
}

export function getBloggerDirectory() { return directory }

function getLocalBloggerOrder() {
  if (localOrder) return localOrder
  try {
    const order: unknown = wx.getStorageSync(orderKey)
    localOrder = Array.isArray(order) ? order.filter((id): id is string => typeof id === 'string') : []
  } catch { localOrder = [] }
  return localOrder
}

export function applyLocalBloggerOrder(bloggers: Blogger[]) {
  const order = getLocalBloggerOrder()
  if (!order.length) return bloggers

  const remaining = new Map(bloggers.map((blogger) => [blogger.id, blogger]))
  const ordered: Blogger[] = []
  for (const id of order) {
    const blogger = remaining.get(id)
    if (!blogger) continue
    ordered.push(blogger)
    remaining.delete(id)
  }
  return [...ordered, ...remaining.values()]
}

export function getHomeBloggers() {
  const order = getLocalBloggerOrder()
  if (orderedHome?.directory === directory && orderedHome.order === order) return orderedHome.bloggers
  const bloggers = applyLocalBloggerOrder(directory.bloggers).slice(0, HOME_BLOGGER_COUNT)
  orderedHome = { directory, order, bloggers }
  return bloggers
}

export function saveLocalBloggerOrder(bloggers: Blogger[]) {
  const order = bloggers.map(({ id }) => id)
  wx.setStorageSync(orderKey, order)
  localOrder = order
}
