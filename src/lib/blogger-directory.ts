import type { Blogger } from '../../shared/domain'
import { api } from './api'

export const HOME_BLOGGER_COUNT = 10
const orderKey = 'fanxao-blogger-order-v1'

type BloggerDirectory = { bloggers: Blogger[]; loadedAt: number }
let directory: BloggerDirectory = { bloggers: [], loadedAt: 0 }
let pending: Promise<BloggerDirectory> | undefined

async function fetchDirectory(): Promise<BloggerDirectory> {
  const bloggers = new Map<string, Blogger>()
  let cursor: number | null = 0
  do {
    const page: { results: Blogger[]; next: number | null } = await api('listBloggers', { cursor })
    for (const blogger of page.results) bloggers.set(blogger.id, blogger)
    cursor = page.next
  } while (cursor !== null)
  directory = { bloggers: [...bloggers.values()], loadedAt: Date.now() }
  return directory
}

export function loadBloggerDirectory() {
  pending ??= fetchDirectory().finally(() => { pending = undefined })
  return pending
}

export function getBloggerDirectory() { return directory }

export function applyLocalBloggerOrder(bloggers: Blogger[]) {
  let order: unknown
  try { order = wx.getStorageSync(orderKey) }
  catch { return bloggers }
  if (!Array.isArray(order)) return bloggers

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

export function saveLocalBloggerOrder(bloggers: Blogger[]) {
  wx.setStorageSync(orderKey, bloggers.map(({ id }) => id))
}
