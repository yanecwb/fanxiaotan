import type { ShopCategory } from '../../shared/domain'
import { api } from './api'

const cacheDuration = 5 * 60 * 1000
let directory: ShopCategory[] = []
let loadedAt = 0
let pending: Promise<ShopCategory[]> | undefined

export function loadShopCategories() {
  if (Date.now() - loadedAt < cacheDuration) return Promise.resolve(directory)
  return pending ??= api<ShopCategory[]>('getShopCategories').then((categories) => {
    directory = categories
    loadedAt = Date.now()
    return directory
  }).finally(() => { pending = undefined })
}

export async function createShopCategory(name: string, parentId: string, aliases: string) {
  const category = await api<ShopCategory>('adminCreateShopCategory', { name, parentId, aliases })
  if (!directory.some(({ id }) => id === category.id)) directory = [...directory, category]
  return category
}
