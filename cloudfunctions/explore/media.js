const { randomUUID } = require('node:crypto')
const { get } = require('node:https')
const { AppError, fail, oneOf, mustFind, idFor } = require('./validation')

const kinds = ['shop', 'thumb', 'video', 'avatar', 'offer']
const imageLimit = 5 * 1024 * 1024
const profileAvatarLimit = 256 * 1024
const profileAvatarDirectory = 'fanxao-profile-avatars/'
const mapCoverOrigin = 'https://pub-fa234d73b115449b81ada5c631af54af.r2.dev'
const mapCoverLimit = 512 * 1024
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const storedImage = /^cloud:\/\/([a-z0-9-]+)\.([a-z0-9-]+)\/((?:fanxao-media\/(?:shop|thumb|video|avatar|offer)\/|fanxao-profile-avatars\/)[a-f0-9-]{36}\.(?:jpg|png|webp))$/
const isExternalImage = (reference) => typeof reference === 'string' && /^https:\/\//i.test(reference)

function createOriginSigner(runtime, environment) {
  const region = runtime.tencentcloud_region || process.env.TENCENTCLOUD_REGION
  const credentials = {
    SecretId: runtime.TENCENTCLOUD_SECRETID || process.env.TENCENTCLOUD_SECRETID,
    SecretKey: runtime.TENCENTCLOUD_SECRETKEY || process.env.TENCENTCLOUD_SECRETKEY,
    SecurityToken: runtime.TENCENTCLOUD_SESSIONTOKEN || process.env.TENCENTCLOUD_SESSIONTOKEN,
  }
  if (!environment || !/^ap-[a-z0-9-]+$/.test(region || '') || Object.values(credentials).some((value) => !value)) return () => ''

  let cos
  return (fileId) => {
    const reference = storedImage.exec(fileId)
    if (!reference || reference[1] !== environment) return ''
    if (!cos) {
      const COS = require('cos-nodejs-sdk-v5')
      cos = new COS(credentials)
    }
    const [, , Bucket, Key] = reference
    return new Promise((resolve) => {
      cos.getObjectUrl({
        Bucket, Region: region, Key, Protocol: 'https:', Method: 'GET', Sign: true, Expires: 900,
        Query: { 'response-content-disposition': 'inline' },
        Headers: { host: Bucket + '.cos.' + region + '.myqcloud.com' },
      }, (error, result) => {
        if (error) console.error('图片对象签名失败', { code: error.code })
        resolve(result?.Url || '')
      })
    })
  }
}

function validHeader(header) {
  return header.subarray(0, 8).equals(pngHeader) ||
    (header[0] === 255 && header[1] === 216 && header[2] === 255) ||
    (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP')
}

function isMapCoverLink(value) {
  if (!isExternalImage(value)) return false
  try {
    const url = new URL(value)
    return url.origin === mapCoverOrigin && !url.username && !url.password
  } catch { return false }
}

function mapCoverKey(image) {
  if (image && isMapCoverLink(image.thumbFileId)) return idFor('map-cover', image.id, image.thumbFileId)
}

function inspectImage(url, requestImage) {
  if (!url) return Promise.resolve(false)
  return new Promise((resolve, reject) => {
    const request = requestImage(url, { headers: { Range: 'bytes=0-11', 'Accept-Encoding': 'identity' } }, (response) => {
      if (response.statusCode === 567) {
        reject(new AppError('UNAVAILABLE', '云存储拦截了图片读取（567），请待云端恢复后重试'))
        response.destroy()
        return
      }
      const size = Number(response.statusCode === 206
        ? response.headers['content-range']?.match(/^bytes 0-\d+\/(\d+)$/)?.[1]
        : response.headers['content-length'])
      if (![200, 206].includes(response.statusCode) || !(size >= 12 && size <= imageLimit)) {
        resolve(false)
        response.destroy()
        return
      }
      let header = Buffer.alloc(0)
      response.on('data', (chunk) => {
        header = Buffer.concat([header, chunk.subarray(0, 12 - header.length)])
        if (header.length === 12) {
          resolve(validHeader(header))
          response.destroy()
        }
      })
      response.on('end', () => resolve(false))
      response.on('error', reject)
    })
    request.setTimeout(1200, () => request.destroy(new Error('图片检查超时')))
    request.on('error', reject)
  })
}

function createMedia(storage, repo, requestImage = get, signOrigin = () => '') {
  return {
    async storeMapCover(encoded, cacheId) {
      const invalid = '请选择不超过 512 KB 的 JPG、PNG 或 WebP 缩略图'
      if (typeof encoded !== 'string' || encoded.length > Math.ceil(mapCoverLimit / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) fail(invalid)
      const buffer = Buffer.from(encoded, 'base64')
      if (buffer.length < 12 || buffer.length > mapCoverLimit || !validHeader(buffer)) fail(invalid)
      const extension = buffer[0] === 255 ? 'jpg' : buffer[0] === 137 ? 'png' : 'webp'
      const filename = cacheId.slice(0, 32).replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')
      const { fileID } = await storage.uploadFile({ cloudPath: 'fanxao-media/thumb/' + filename + '.' + extension, fileContent: buffer })
      if (!fileID) fail('地图封面暂时无法写入云存储', 'UNAVAILABLE')
      return fileID
    },
    async storeProfileAvatar(encoded) {
      const maxLength = Math.ceil(profileAvatarLimit / 3) * 4
      const invalidImage = '请选择不超过 256 KB 的 JPG、PNG 或 WebP 头像'
      if (typeof encoded !== 'string' || encoded.length > maxLength || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) fail(invalidImage)
      const buffer = Buffer.from(encoded, 'base64')
      if (buffer.length < 12 || buffer.length > profileAvatarLimit || !validHeader(buffer)) fail(invalidImage)
      const extension = buffer[0] === 255 ? 'jpg' : buffer[0] === 137 ? 'png' : 'webp'
      const cloudPath = profileAvatarDirectory + randomUUID() + '.' + extension
      const { fileID } = await storage.uploadFile({ cloudPath, fileContent: buffer })
      if (!fileID) fail('头像暂时无法写入云存储，请重试', 'UNAVAILABLE')
      return fileID
    },
    async removeProfileAvatar(fileId) {
      if (!storedImage.exec(fileId)?.[3].startsWith(profileAvatarDirectory)) return
      try {
        const { fileList } = await storage.deleteFile({ fileList: [fileId] })
        if (fileList?.[0]?.status) console.warn('旧头像清理失败', { code: fileList[0].status })
      } catch (error) {
        console.warn('旧头像清理失败', { code: error.code || error.errCode })
      }
    },
    async importVideoCover(buffer, operator, sourceBv = '') {
      if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > imageLimit || !validHeader(buffer)) {
        fail('B站封面需要是 5 MB 以内的 JPG、PNG 或 WebP')
      }
      const extension = buffer[0] === 255 ? 'jpg' : buffer[0] === 137 ? 'png' : 'webp'
      const id = randomUUID()
      let uploaded
      try {
        uploaded = await storage.uploadFile({ cloudPath: 'fanxao-media/video/' + id + '.' + extension, fileContent: buffer })
      } catch (error) {
        console.error('B站封面写入失败', { code: error.code || error.errCode, name: error.name, status: error.statusCode })
        fail('封面暂时无法写入微信云存储，可重新读取资料或从相册上传', 'COVER_UPLOAD_FAILED')
      }
      const { fileID } = uploaded
      if (!fileID) fail('封面暂时无法写入云存储', 'UNAVAILABLE')
      await repo.put('uploads', { id, kind: 'video', operator, fileId: fileID, sourceBv, status: 'ready', updatedAt: new Date().toISOString() })
      return { id, fileId: fileID, url: (await this.urls([fileID]))[fileID] || '' }
    },
    async prepare({ kind, extension, sourceBv }, operator) {
      oneOf(kind, kinds, '图片用途')
      oneOf(extension, ['jpg', 'png', 'webp'], '图片格式')
      const id = randomUUID()
      const path = 'fanxao-media/' + kind + '/' + id + '.' + extension
      const { data } = await storage.getUploadMetadata({ cloudPath: path })
      if (!data?.fileId) fail('云存储暂时无法准备上传', 'UNAVAILABLE')
      await repo.put('uploads', { id, kind, operator, fileId: data.fileId, status: 'pending', updatedAt: new Date().toISOString(),
        ...(sourceBv ? { sourceBv } : {}) })
      return { id, path, fileId: data.fileId }
    },
    async complete(id, operator) {
      const entry = mustFind(await repo.get('uploads', id), '图片上传记录')
      if (entry.operator !== operator) fail('图片上传记录无效', 'UNAUTHORIZED')
      const url = (await this.urls([entry.fileId]))[entry.fileId] || ''
      if (entry.status !== 'ready') {
        if (!await inspectImage(url, requestImage)) fail('请上传不超过 5 MB 的 JPG、PNG 或 WebP 图片')
        await repo.put('uploads', { ...entry, status: 'ready' })
      }
      return { id, fileId: entry.fileId, url }
    },
    async asset(id, kind, operator, existingId) {
      const item = mustFind(await repo.get('uploads', id), '图片')
      if (item.status !== 'ready' || item.kind !== kind || (item.operator !== operator && item.id !== existingId)) fail('请上传本次使用的图片')
      return item
    },
    async urls(fileIds) {
      const ids = [...new Set(fileIds.filter(Boolean))]
      if (!ids.length) return {}
      const origin = Object.fromEntries((await Promise.all(ids.map(async (id) => [id, isExternalImage(id) ? id : await signOrigin(id)]))).filter(([, url]) => url))
      const remaining = ids.filter((id) => !origin[id])
      const chunks = []
      for (let offset = 0; offset < remaining.length; offset += 40) chunks.push(remaining.slice(offset, offset + 40))
      const pages = await Promise.all(chunks.map(async (fileList) => {
        try { return (await storage.getTempFileURL({ fileList })).fileList || [] }
        catch (error) {
          console.error('图片签名失败', { code: error.code })
          return []
        }
      }))
      return { ...origin, ...Object.fromEntries(pages.flat().filter((entry) => entry.tempFileURL).map((entry) => [entry.fileID, entry.tempFileURL])) }
    },
  }
}

module.exports = { createMedia, createOriginSigner, isExternalImage, mapCoverKey }
