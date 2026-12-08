import { api } from '../../../lib/api'
import { compressImageToFit } from '../../../lib/media'

interface UploadTicket { id: string; path: string; fileId: string }
interface ImageReceipt { id: string; fileId: string; url: string }
type CoverKind = 'video' | 'avatar' | 'offer'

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
  const [full, thumb] = await Promise.all([compressImageToFit(path, 1600, 1600), compressImageToFit(path, 360, 360)])
  const [original, thumbnail] = await Promise.all([transfer(full, 'shop'), transfer(thumb, 'thumb')])
  return { uploadId: original.id, thumbUploadId: thumbnail.id, url: thumbnail.url || original.url }
}

export async function uploadCover(path: string, kind: CoverKind) {
  const size = kind === 'video' ? 1000 : 400
  return transfer(await compressImageToFit(path, size, size), kind)
}
