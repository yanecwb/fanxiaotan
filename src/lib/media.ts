import { api } from './api'

interface UploadTicket { id: string; path: string; fileId: string }
interface ImageReceipt { id: string; fileId: string; url: string }

export async function pickImages(count: number): Promise<string[]> {
  try {
    const result = await wx.chooseMedia({ count, mediaType: ['image'], sizeType: ['compressed'], sourceType: ['album', 'camera'] })
    return result.tempFiles.map((row) => row.tempFilePath)
  } catch (failure) {
    const wxError = failure as { errno?: number; errMsg?: string } | null | undefined
    if (wxError?.errno === 112 || wxError?.errMsg?.includes('api scope is not declared in the privacy agreement')) {
      throw new Error('请在微信公众平台的「用户隐私保护指引」中添加「选中的照片或视频信息」，生效后再上传。')
    }
    throw failure
  }
}

async function shrink(path: string, width: number, height: number) {
  const image = await wx.getImageInfo({ src: path })
  const ratio = Math.min(width / image.width, height / image.height, 1)
  const result = await wx.compressImage({
    src: path, quality: width <= 400 ? 75 : 85,
    compressedWidth: Math.max(1, Math.round(image.width * ratio)), compressedHeight: Math.max(1, Math.round(image.height * ratio)),
  })
  return result.tempFilePath
}

async function transfer(path: string, kind: 'shop' | 'thumb' | 'video' | 'avatar'): Promise<ImageReceipt> {
  const image = await wx.getImageInfo({ src: path })
  const extension = image.type.toLowerCase().replace('jpeg', 'jpg')
  if (!['jpg', 'png', 'webp'].includes(extension)) throw new Error('请选择 JPG、PNG 或 WebP 图片')
  const ticket = await api<UploadTicket>('adminPrepareUpload', { kind, extension })
  const result = await new Promise<{ fileID: string }>((resolve, reject) => {
    wx.cloud.uploadFile({ cloudPath: ticket.path, filePath: path, success: resolve, fail: reject })
  })
  if (result.fileID !== ticket.fileId) throw new Error('图片上传结果不匹配，请重新上传')
  return api<ImageReceipt>('adminCompleteUpload', { id: ticket.id })
}

export async function uploadShopPhoto(path: string) {
  const [full, thumb] = await Promise.all([shrink(path, 1600, 1600), shrink(path, 360, 360)])
  const results = await Promise.all([transfer(full, 'shop'), transfer(thumb, 'thumb')])
  return { uploadId: results[0].id, thumbUploadId: results[1].id, url: results[1].url || results[0].url }
}

export async function uploadCover(path: string, kind: 'video' | 'avatar') {
  const size = kind === 'avatar' ? 400 : 1000
  return transfer(await shrink(path, size, size), kind)
}
