export const cardWidth = 176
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
