import { toRaw } from 'vue'
import type { PhotoInput } from '../../../../shared/domain'
import { api } from '../../../lib/api'
import { prepareImage, withLocalImage, type PreparedImage } from '../../../lib/media'

interface UploadTicket { id: string; path: string; fileId: string }
interface ImageReceipt { id: string; fileId: string; url: string }
type CoverKind = 'video' | 'avatar' | 'offer'
type UploadKind = 'shop' | 'thumb' | CoverKind
export type ShopPhotoDraft = PhotoInput | {
  url: string; local: { full: PreparedImage; thumb: PreparedImage }
  uploadId?: never; thumbUploadId?: never; externalUrl?: never
}
type UploadProgress = { ticket?: UploadTicket; uploaded?: boolean; receipt?: ImageReceipt }
const uploads = new WeakMap<PreparedImage, UploadProgress>()

async function transfer(image: PreparedImage, kind: UploadKind, sourceBv?: string): Promise<ImageReceipt> {
  const key = toRaw(image)
  const progress = uploads.get(key) ?? {}
  uploads.set(key, progress)
  if (progress.receipt) return progress.receipt
  if (!progress.ticket) {
    const info = await wx.getImageInfo({ src: image.path })
    const extension = info.type.toLowerCase().replace('jpeg', 'jpg')
    if (!['jpg', 'png', 'webp'].includes(extension)) throw new Error('请选择 JPG、PNG 或 WebP 图片')
    progress.ticket = await api<UploadTicket>('adminPrepareUpload', { kind, extension, ...(sourceBv ? { sourceBv } : {}) })
  }
  const { ticket } = progress
  if (!progress.uploaded) {
    const result = await new Promise<{ fileID: string }>((resolve, reject) => {
      wx.cloud.uploadFile({ cloudPath: ticket.path, filePath: image.path, success: resolve, fail: reject })
    })
    if (result.fileID !== ticket.fileId) throw new Error('图片上传结果不匹配，请重新上传')
    progress.uploaded = true
  }
  progress.receipt = await api<ImageReceipt>('adminCompleteUpload', { id: ticket.id })
  return progress.receipt
}

export async function prepareShopPhoto(path: string): Promise<ShopPhotoDraft> {
  const full = await prepareImage(path, 1600)
  const thumb = await prepareImage(path, 360)
  return { url: full.path, local: { full, thumb } }
}

export async function uploadShopPhotos(photos: ShopPhotoDraft[]) {
  const result: ({ externalUrl: string } | { uploadId: string; thumbUploadId: string })[] = []
  for (const photo of photos) {
    if ('local' in photo) {
      const full = await transfer(photo.local.full, 'shop')
      const thumb = await transfer(photo.local.thumb, 'thumb')
      result.push({ uploadId: full.id, thumbUploadId: thumb.id })
    } else if (photo.externalUrl) result.push({ externalUrl: photo.externalUrl })
    else if (photo.uploadId && photo.thumbUploadId) result.push({ uploadId: photo.uploadId, thumbUploadId: photo.thumbUploadId })
    else throw new Error('请重新选择缺失的店铺图片')
  }
  return result
}

export function prepareCover(path: string, kind: CoverKind) {
  return prepareImage(path, kind === 'video' ? 1000 : 400)
}

export function uploadCover(image: PreparedImage, kind: CoverKind, sourceBv?: string) {
  return transfer(image, kind, sourceBv)
}

export async function prepareBiliCover(url: string) {
  let remote: WechatMiniprogram.DownloadFileSuccessCallbackResult | undefined
  try {
    remote = await new Promise<WechatMiniprogram.DownloadFileSuccessCallbackResult>((resolve, reject) => {
      wx.downloadFile({ url, timeout: 5000, success: resolve, fail: reject })
    })
  } catch { /* The cloud can read CDN hosts outside the download allowlist. */ }
  if (remote?.statusCode === 200 && remote.tempFilePath) return prepareCover(remote.tempFilePath, 'video')
  const { base64, extension } = await api<{ base64: string; extension: 'jpg' | 'png' | 'webp' }>('adminReadBiliCover', { url })
  return withLocalImage(wx.base64ToArrayBuffer(base64), (path) => prepareCover(path, 'video'), extension)
}
