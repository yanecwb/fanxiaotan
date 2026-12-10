export function retainSignedImageUrl(next = '', previous = '') {
  if (next === previous || !next || !previous) return next
  const signed = /[?&](?:sign|q-signature|q-sign-algorithm)=/i
  const expiry = previous.match(/[?&]t=(\d+)/)?.[1]
    ?? previous.match(/[?&]q-sign-time=\d+(?:;|%3B)(\d+)/i)?.[1]
  if (expiry && Number(expiry) * 1000 <= Date.now() + 60_000) return next
  return signed.test(next) && signed.test(previous) && next.split('?')[0] === previous.split('?')[0] ? previous : next
}

export function isHttpsImageLink(link: string) {
  return link.length <= 1200 && /^https:\/\/[^/?#@\s\\]+(?:[/?#][^\s\\]*)?$/i.test(link)
}

const cloudImageRequests = new Map<string, Promise<string>>()

export function downloadCloudImage(fileId: string) {
  const pending = cloudImageRequests.get(fileId)
  if (pending) return pending
  const request = wx.cloud.downloadFile({ fileID: fileId }).then(({ tempFilePath }) => tempFilePath || '')
    .finally(() => { cloudImageRequests.delete(fileId) })
  cloudImageRequests.set(fileId, request)
  return request
}
