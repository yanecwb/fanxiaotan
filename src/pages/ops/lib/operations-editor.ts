import type { AdminChoice, ManagedShop, MiniProgramTarget } from '../../../../shared/domain'
import { errorMessage } from '../../../lib/api'
import { isHttpsImageLink } from '../../../lib/image-source'
import { publishOptions, type Section } from './operations'
import { uploadCover } from './upload-media'
import type { PreparedImage } from '../../../lib/media'

export interface Option { label: string; value: string }
export interface Field {
  name: string
  label: string
  kind?: 'digit' | 'multiline' | 'date' | 'time-range' | 'select' | 'toggle'
  hint?: string
  options?: Option[]
}

const status: Field = { name: 'status', label: '发布状态', kind: 'select', options: publishOptions }
const phone: Field = { name: 'phone', label: '联系电话' }
export const biliPlatform = '哔哩哔哩'

export function catalogFields(section: Section): Field[] {
  switch (section) {
    case 'shops': return [
      { name: 'category', label: '品类' }, phone, { name: 'hours', label: '营业时间', kind: 'time-range' },
      { name: 'avgPrice', label: '人均消费（必填）', kind: 'digit', hint: '请输入每人消费金额（元）' },
      { name: 'rating', label: '店铺评分（选填）', kind: 'digit', hint: '0–5 分，可填一位小数，如 4.5' }, status,
    ]
    case 'bloggers': return [
      { name: 'name', label: '博主昵称' }, { name: 'bio', label: '简介', kind: 'multiline' },
      { name: 'profile', label: '主页链接', hint: 'https://' },
      { name: 'status', label: '公开状态', kind: 'select', options: [{ label: '可发布', value: 'active' }, { label: '已撤回', value: 'archived' }] },
    ]
    case 'videos': return [
      { name: 'title', label: '视频标题' },
      { name: 'appId', label: '直达小程序 AppID（选填）' }, { name: 'path', label: '直达播放页路径（选填）' },
      { name: 'visitDate', label: '视频发布日期', kind: 'date' }, { name: 'summary', label: '视频简介', kind: 'multiline' },
    ]
    case 'offers': return [
      { name: 'title', label: '套餐名称' }, { name: 'price', label: '现价', kind: 'digit' },
      { name: 'originalPrice', label: '原价（选填）', kind: 'digit' }, { name: 'expireAt', label: '有效期', kind: 'date' },
      { name: 'appId', label: '目标小程序 AppID' }, { name: 'path', label: '套餐推广路径' },
      { name: 'status', label: '套餐状态', kind: 'select', options: [{ label: '停用', value: 'paused' }, { label: '可用', value: 'active' }] },
    ]
    default: return []
  }
}

export function shopAveragePriceError(value: unknown, shopName?: string) {
  const label = shopName ? `「${shopName}」的人均消费` : '人均消费'
  if (value == null || (typeof value === 'string' && !value.trim())) return '请填写' + label
  const price = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  return !Number.isFinite(price) || price < 0 || price > 100000 ? label + '须在 0–100000 元之间' : ''
}

export const groupBuyAppId = 'wx2c348cf579062e56'
export const offerDefaults = { appId: groupBuyAppId, status: 'active' } as const

export interface ShopDealsDraft {
  offers: { key: string; form: Record<string, unknown>; changed: boolean }[]
  platformShop: MiniProgramTarget | null
  platformShopChanged: boolean
}

export function shopDealsDraft(shop?: Pick<ManagedShop, 'offers' | 'platformShop'>): ShopDealsDraft {
  return {
    offers: (shop?.offers || []).map((offer) => ({ key: offer.id, form: { ...offer }, changed: false })),
    platformShop: shop?.platformShop ?? null,
    platformShopChanged: false,
  }
}

export function hasOfferPhoto(form: Record<string, unknown>) {
  return Boolean(form.pendingPhoto) || [form.photoUploadId, form.photoLink, form.photoFileId].some((value) => typeof value === 'string' && value.trim())
}

export function offerFormError(form: Record<string, unknown>) {
  const title = String(form.title ?? '').trim()
  if (!title || title.length > 100) return '请填写 100 字以内的套餐名称'
  const price = String(form.price ?? '').trim()
  if (!price || !Number.isFinite(Number(price)) || Number(price) < 0 || Number(price) > 100000) return '套餐现价须在 0–100000 元之间'
  if (!hasOfferPhoto(form)) return `请为「${title}」添加套餐图片`
  if (form.status === 'active' && (!/^wx[a-f0-9]{16}$/i.test(String(form.appId ?? '').trim()) ||
    !String(form.path ?? '').trim() || (form.expireAt && Date.parse(String(form.expireAt) + 'T23:59:59+08:00') <= Date.now()))) {
    return `请检查「${title}」的跳转信息和有效期`
  }
  return ''
}

export function shopDealError(draft: ShopDealsDraft | undefined) {
  const changed = draft?.offers.filter((offer) => offer.changed) ?? []
  if (changed.length > 20) return '一次最多保存 20 个套餐变更'
  for (const { form } of changed) {
    const error = offerFormError(form)
    if (error) return error
  }
  return ''
}

const offerInputFields = ['id', 'updatedAt', ...catalogFields('offers').map(({ name }) => name), 'photoUploadId', 'photoLink']

export async function offerSubmitFields(form: Record<string, unknown>) {
  const { pendingPhoto, photo: _preview, ...fields } = form
  if (!pendingPhoto) return fields
  const photo = await uploadCover(pendingPhoto as PreparedImage, 'offer')
  return { ...fields, photoUploadId: photo.id, photoLink: '' }
}

export async function shopDealChanges(draft: ShopDealsDraft | undefined) {
  if (!draft) return {}
  const offers: Record<string, unknown>[] = []
  for (const { changed, form } of draft.offers) {
    if (!changed) continue
    const fields = await offerSubmitFields(form)
    offers.push(Object.fromEntries(offerInputFields.filter((field) => Object.hasOwn(fields, field)).map((field) => [field, fields[field]])))
  }
  return {
    ...(offers.length ? { offerChanges: offers } : {}),
    ...(draft.platformShopChanged ? { platformShop: draft.platformShop } : {}),
  }
}

export function shopPhotoSaveError(failure: unknown, hasExternalPhotos: boolean) {
  const message = errorMessage(failure)
  return hasExternalPhotos && message === '请检查图片顺序和重复项'
    ? '当前云环境的 explore 云函数版本过旧。请更新云函数后重试，已填写的资料仍在本页。'
    : message
}

export const offerTemplate = '店铺编号\t套餐名称\t现价\t原价\t目标AppID\t页面路径\t有效期\t套餐图片链接'

export function parseOfferBatch(source: string, shops: AdminChoice[]) {
  const lines = source.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('店铺编号\t'))
  return lines.map((line, index) => {
    const [shopId, title, price, originalPrice = '', appId = '', path = '', expireAt = '', photoLink = ''] = line.split('\t').map((value) => value.trim())
    const shop = shops.find(({ id }) => id === shopId)
    const error = !shop ? '店铺编号不存在' : !title ? '缺少套餐名称'
      : !price || !Number.isFinite(Number(price)) || Number(price) < 0 ? '现价格式有误'
        : !isHttpsImageLink(photoLink) ? '请填写有效的 HTTPS 套餐图片链接' : ''
    return { line: index + 1, label: error || shop?.name + ' · ' + title + ' · ¥' + price, error, value: { shopId, title, price, originalPrice, appId, path, expireAt, photoLink, status: 'paused' } }
  })
}
