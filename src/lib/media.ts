import { api } from './api'

interface UploadTicket { id: string; path: string; fileId: string }
interface ImageReceipt { id: string; fileId: string; url: string }
type CoverKind = 'video' | 'avatar' | 'offer'

async function shrink(path: string, width: number, height: number) {
  const image = await wx.getImageInfo({ src: path })
  const ratio = Math.min(width / image.width, height / image.height, 1)
  const result = await wx.compressImage({
    src: path, quality: width <= 400 ? 75 : 85,
    compressedWidth: Math.max(1, Math.round(image.width * ratio)), compressedHeight: Math.max(1, Math.round(image.height * ratio)),
  })
  return result.tempFilePath
}

async function transfer(path: string, kind: 'shop' | 'thumb' | CoverKind): Promise<ImageReceipt> {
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

export async function uploadCover(path: string, kind: CoverKind) {
  const size = kind === 'video' ? 1000 : 400
  return transfer(await shrink(path, size, size), kind)
}

export async function readProfileAvatar(path: string) {
  const maxBytes = 256 * 1024
  const files = wx.getFileSystemManager()
  const size = await new Promise<number>((resolve, reject) => {
    files.getFileInfo({ filePath: path, success: (result) => resolve(result.size), fail: reject })
  })
  const filePath = size > maxBytes ? await shrink(path, 400, 400) : path
  return new Promise<string>((resolve, reject) => {
    files.readFile({
      filePath, encoding: 'base64', fail: reject,
      success: ({ data }) => {
        if (typeof data !== 'string' || data.length > Math.ceil(maxBytes / 3) * 4) {
          reject(new Error('头像文件过大，请选择较小的照片'))
          return
        }
        resolve(data)
      },
    })
  })
}
