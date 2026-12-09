import { decode, encode } from 'jpeg-js'

type ImageFormat = 'jpg' | 'png' | 'webp'
export interface PreparedImage { path: string; bytes: number; format: 'jpg' }

const files = () => wx.getFileSystemManager()
const imageFilePattern = /^fanxao-image-(\d{13})-\d+\.(?:png|jpg|webp)$/
const sessionStartedAt = Date.now()
const retainedFiles = new Map<string, ReturnType<typeof getCurrentPages>[number] | undefined>()
let scannedLocalFiles = false
let fileSerial = 0

function fileSize(path: string) {
  return new Promise<number>((resolve, reject) => {
    files().getFileInfo({ filePath: path, success: ({ size }) => resolve(size), fail: reject })
  })
}

function removeLocalImage(path: string) {
  files().unlink({ filePath: path, fail: () => {} })
}

function clearUnusedLocalImages(pages: ReturnType<typeof getCurrentPages>) {
  for (const [path, page] of retainedFiles) {
    if (page && pages.includes(page)) continue
    retainedFiles.delete(path)
    removeLocalImage(path)
  }
  if (scannedLocalFiles) return
  scannedLocalFiles = true
  files().readdir({ dirPath: wx.env.USER_DATA_PATH, success: ({ files: names }) => {
    for (const name of names) {
      const match = imageFilePattern.exec(name)
      if (match && Number(match[1]) < sessionStartedAt) removeLocalImage(wx.env.USER_DATA_PATH + '/' + name)
    }
  }, fail: () => {} })
}

export async function withLocalImage(data: ArrayBuffer, use: (path: string) => Promise<PreparedImage>, extension: ImageFormat = 'jpg') {
  const pages = getCurrentPages()
  clearUnusedLocalImages(pages)
  const path = `${wx.env.USER_DATA_PATH}/fanxao-image-${Date.now()}-${++fileSerial}.${extension}`
  try {
    await new Promise<void>((resolve, reject) => {
      files().writeFile({ filePath: path, data, success: () => resolve(), fail: reject })
    })
    const image = await use(path)
    if (image.path === path) retainedFiles.set(path, pages[pages.length - 1])
    return image
  } finally {
    if (!retainedFiles.has(path)) removeLocalImage(path)
  }
}

async function isJpeg(path: string) {
  const header = await new Promise<Uint8Array>((resolve, reject) => {
    files().readFile({ filePath: path, position: 0, length: 3,
      success: ({ data }) => resolve(new Uint8Array(data as ArrayBuffer)), fail: reject })
  })
  return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
}

async function convertToJpeg(path: string, maxSide: number) {
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: 1, height: 1 }) as WechatMiniprogram.OffscreenCanvas &
    { toDataURL?: WechatMiniprogram.Canvas['toDataURL'] }
  const image = canvas.createImage()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('无法读取这张图片，请重新选择'))
    image.src = path
  })
  try {
    const dimensions = image.width && image.height ? image : await wx.getImageInfo({ src: path })
    if (!dimensions.width || !dimensions.height) throw new Error('无法读取图片尺寸')
    const ratio = Math.min(1, maxSide / Math.max(dimensions.width, dimensions.height))
    const width = Math.max(1, Math.round(dimensions.width * ratio))
    const height = Math.max(1, Math.round(dimensions.height * ratio))
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d') as WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const jpegPrefix = 'data:image/jpeg;base64,'
    try {
      const dataUrl = canvas.toDataURL?.('image/jpeg', 1)
      if (dataUrl?.startsWith(jpegPrefix)) return wx.base64ToArrayBuffer(dataUrl.slice(jpegPrefix.length))
    } catch { /* Some clients do not export offscreen canvases directly. */ }
    const { data } = context.getImageData(0, 0, width, height)
    return encode({ data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height }, 100).data
  } finally {
    canvas.width = 1
    canvas.height = 1
  }
}

export async function prepareImage(path: string, maxSide: number): Promise<PreparedImage> {
  const jpeg = await convertToJpeg(path, maxSide)
  const image = decode(jpeg, { useTArray: true, maxResolutionInMP: maxSide * maxSide / 1000000 })
  const small = Math.max(image.width, image.height) <= 400
  const compressed = new Uint8Array(encode(image, small ? 82 : 88).data)
  return withLocalImage(compressed.buffer, async (src) => {
    const { tempFilePath } = await wx.compressImage({
      src, compressedWidth: image.width, compressedHeight: image.height, quality: small ? 75 : 82,
    })
    const bytes = await fileSize(tempFilePath)
    if (bytes >= 3 && bytes < compressed.byteLength && await isJpeg(tempFilePath)) {
      return { path: tempFilePath, bytes, format: 'jpg' }
    }
    return { path: src, bytes: compressed.byteLength, format: 'jpg' }
  })
}

export async function readProfileAvatar(path: string) {
  const maxBytes = 256 * 1024
  let image = await prepareImage(path, 400)
  if (image.bytes > maxBytes) {
    if (retainedFiles.delete(image.path)) removeLocalImage(image.path)
    image = await prepareImage(path, 240)
  }
  try {
    if (image.bytes > maxBytes) throw new Error('头像文件过大，请选择较小的照片')
    return await new Promise<string>((resolve, reject) => {
      files().readFile({
        filePath: image.path, encoding: 'base64', fail: reject,
        success: ({ data }) => {
          if (typeof data === 'string') resolve(data)
          else reject(new Error('无法读取头像，请重新选择'))
        },
      })
    })
  } finally {
    if (retainedFiles.delete(image.path)) removeLocalImage(image.path)
  }
}
