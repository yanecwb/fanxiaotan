export async function compressImageToFit(path: string, width: number, height: number) {
  const image = await wx.getImageInfo({ src: path })
  const ratio = Math.min(width / image.width, height / image.height, 1)
  const result = await wx.compressImage({
    src: path, quality: width <= 400 ? 75 : 85,
    compressedWidth: Math.max(1, Math.round(image.width * ratio)), compressedHeight: Math.max(1, Math.round(image.height * ratio)),
  })
  return result.tempFilePath
}

export async function readProfileAvatar(path: string) {
  const maxBytes = 256 * 1024
  const files = wx.getFileSystemManager()
  const size = await new Promise<number>((resolve, reject) => {
    files.getFileInfo({ filePath: path, success: (result) => resolve(result.size), fail: reject })
  })
  const filePath = size > maxBytes ? await compressImageToFit(path, 400, 400) : path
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
