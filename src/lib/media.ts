import UPNG from 'upng-js'

export interface PreparedImage { path: string; bytes: number }

const files = () => wx.getFileSystemManager()
let fileSerial = 0

function fileSize(path: string) {
  return new Promise<number>((resolve, reject) => {
    files().getFileInfo({ filePath: path, success: ({ size }) => resolve(size), fail: reject })
  })
}

export async function withLocalImage<T>(data: ArrayBuffer, use: (path: string) => Promise<T>, extension = 'png') {
  const path = `${wx.env.USER_DATA_PATH}/fanxao-image-${Date.now()}-${++fileSerial}.${extension}`
  try {
    await new Promise<void>((resolve, reject) => {
      files().writeFile({ filePath: path, data, success: () => resolve(), fail: reject })
    })
    return await use(path)
  } finally {
    files().unlink({ filePath: path, fail: () => {} })
  }
}

export async function prepareImage(path: string, maxSide: number): Promise<PreparedImage> {
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: 1, height: 1 })
  const image = canvas.createImage()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('无法读取这张图片，请重新选择'))
    image.src = path
  })
  if (!image.width || !image.height) throw new Error('无法读取图片尺寸')
  const ratio = Math.min(1, maxSide / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * ratio))
  const height = Math.max(1, Math.round(image.height * ratio))
  canvas.width = width
  canvas.height = height
  let png: ArrayBuffer
  try {
    const context = canvas.getContext('2d') as WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D
    context.drawImage(image, 0, 0, width, height)
    const pixels = context.getImageData(0, 0, width, height).data
    png = UPNG.encode([pixels.buffer as ArrayBuffer], width, height, 256)
  } finally {
    canvas.width = 1
    canvas.height = 1
  }
  return withLocalImage(png, async (src) => {
    const { tempFilePath } = await wx.compressImage({ src, compressedWidth: width, compressedHeight: height })
    return { path: tempFilePath, bytes: await fileSize(tempFilePath) }
  })
}

export async function readProfileAvatar(path: string) {
  const maxBytes = 256 * 1024
  let image = await prepareImage(path, 400)
  if (image.bytes > maxBytes) image = await prepareImage(path, 240)
  if (image.bytes > maxBytes) throw new Error('头像文件过大，请选择较小的照片')
  return new Promise<string>((resolve, reject) => {
    files().readFile({
      filePath: image.path, encoding: 'base64', fail: reject,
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
