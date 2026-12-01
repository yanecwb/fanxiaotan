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

export async function downloadMapCover(card: ShopMapCard) {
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
