export const cardWidth = 164
export const cardHeight = 48
export const cardGap = 6
export const pinWidth = 19
export const pinHeight = 22
export const cardMarkerHeight = cardHeight + cardGap + pinHeight

export interface ShopMapCard {
  name: string
  address: string
  photo?: string
  photoFileId?: string
}

function canvasImage(canvas: WechatMiniprogram.OffscreenCanvas, src: string) {
  return new Promise<WechatMiniprogram.Image>((resolve, reject) => {
    const image = canvas.createImage()
    const timer = setTimeout(() => reject(new Error('地图封面读取超时')), 3500)
    image.onload = () => { clearTimeout(timer); resolve(image) }
    image.onerror = () => { clearTimeout(timer); reject(new Error('地图封面无法读取')) }
    image.src = src
  })
}

async function readCover(canvas: WechatMiniprogram.OffscreenCanvas, url?: string, fileId?: string) {
  if (fileId) {
    try {
      const { tempFilePath } = await wx.cloud.downloadFile({ fileID: fileId })
      return await canvasImage(canvas, tempFilePath)
    } catch (error) {
      if (!url) throw error
    }
  }
  if (!url) throw new Error('缺少地图封面')
  try {
    const { path } = await wx.getImageInfo({ src: url })
    return await canvasImage(canvas, path)
  } catch {
    return canvasImage(canvas, url)
  }
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const right = x + width
  const bottom = y + height
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(right, y, right, bottom, radius)
  ctx.arcTo(right, bottom, x, bottom, radius)
  ctx.arcTo(x, bottom, x, y, radius)
  ctx.arcTo(x, y, right, y, radius)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, value: string, width: number) {
  const line = value.trim().replace(/\s+/g, ' ')
  if (ctx.measureText(line).width <= width) return line
  const characters = Array.from(line)
  let low = 0
  let high = characters.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (ctx.measureText(characters.slice(0, middle).join('') + '…').width <= width) low = middle
    else high = middle - 1
  }
  return characters.slice(0, low).join('') + '…'
}

export async function createCardMarker(card: ShopMapCard, pinIcon: string) {
  const density = 2
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: cardWidth * density, height: cardMarkerHeight * density })
  const cover = card.photo || card.photoFileId ? readCover(canvas, card.photo, card.photoFileId).catch(() => undefined) : undefined
  const [pin, photo] = await Promise.all([canvasImage(canvas, pinIcon), cover])
  const ctx = canvas.getContext('2d')
  ctx.scale(density, density)

  roundedRect(ctx, 0.5, 0.5, cardWidth - 1, cardHeight - 1, 8)
  ctx.fillStyle = '#fffefa'
  ctx.fill()
  ctx.strokeStyle = '#cdd9d1'
  ctx.lineWidth = 1
  ctx.stroke()

  const padding = 8
  const thumbSize = 32
  const hasPhoto = Boolean(photo?.width && photo.height)
  if (photo && hasPhoto) {
    const ratio = thumbSize / Math.min(photo.width, photo.height)
    ctx.save()
    roundedRect(ctx, padding, padding, thumbSize, thumbSize, 5)
    ctx.clip()
    ctx.drawImage(photo, padding + (thumbSize - photo.width * ratio) / 2, padding + (thumbSize - photo.height * ratio) / 2,
      photo.width * ratio, photo.height * ratio)
    ctx.restore()
  }

  const textX = hasPhoto ? padding + thumbSize + 7 : padding + 2
  const textWidth = cardWidth - textX - padding
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 13px sans-serif'
  ctx.fillStyle = '#193b2e'
  ctx.fillText(fitText(ctx, card.name, textWidth), textX, card.address ? 16 : cardHeight / 2)
  if (card.address) {
    ctx.font = '11px sans-serif'
    ctx.fillStyle = '#54685b'
    ctx.fillText(fitText(ctx, card.address, textWidth), textX, 33)
  }

  ctx.drawImage(pin, (cardWidth - pinWidth) / 2, cardHeight + cardGap, pinWidth, pinHeight)

  const { tempFilePath } = await wx.canvasToTempFilePath({ canvas, fileType: 'png' })
  return tempFilePath
}
