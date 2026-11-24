import type { AdminChoice } from '../../shared/domain'
import { publishOptions, type Section } from './operations'

export interface Option { label: string; value: string }
export interface Field {
  name: string
  label: string
  kind?: 'digit' | 'multiline' | 'date' | 'select' | 'toggle'
  hint?: string
  options?: Option[]
}

const status: Field = { name: 'status', label: '发布状态', kind: 'select', options: publishOptions }
const address: Field = { name: 'address', label: '分店地址' }
const location: Field[] = [{ name: 'lat', label: '纬度', kind: 'digit' }, { name: 'lng', label: '经度', kind: 'digit' }]
const phone: Field = { name: 'phone', label: '联系电话' }

export const reviewFields: Field[] = [address, ...location, phone]

export function catalogFields(section: Section, shops: AdminChoice[], bloggers: AdminChoice[], ownContent: boolean): Field[] {
  switch (section) {
    case 'shops': return [
      { name: 'name', label: '门店名称' }, { name: 'city', label: '城市' }, { name: 'category', label: '品类' },
      address, ...location, phone, { name: 'hours', label: '营业时间' }, { name: 'avgPrice', label: '人均消费', kind: 'digit' }, status,
    ]
    case 'bloggers': return [
      { name: 'name', label: '博主昵称' }, { name: 'platform', label: '主要平台' }, { name: 'bio', label: '简介', kind: 'multiline' },
      { name: 'profile', label: '主页链接', hint: 'https://' }, { name: 'ownContent', label: '团队自有内容', kind: 'toggle' },
      ...(ownContent ? [] : [{ name: 'evidence', label: '授权凭证', kind: 'multiline' as const }]),
      { name: 'status', label: '公开状态', kind: 'select', options: [{ label: '可发布', value: 'active' }, { label: '已撤回', value: 'archived' }] },
    ]
    case 'videos': return [
      { name: 'title', label: '视频标题' },
      { name: 'bloggerId', label: '博主', kind: 'select', options: bloggers.map(({ id, name, platform }) => ({ label: name + (platform ? ' · ' + platform : ''), value: id })) },
      { name: 'platform', label: '来源平台', hint: '例如抖音、B 站' }, { name: 'sourceUrl', label: '原视频链接', hint: 'https://' },
      { name: 'appId', label: '直达小程序 AppID（选填）' }, { name: 'path', label: '直达播放页路径（选填）' },
      { name: 'visitDate', label: '探店日期', kind: 'date' }, { name: 'summary', label: '视频简介', kind: 'multiline' }, status,
    ]
    case 'offers': return [
      { name: 'shopId', label: '实际分店', kind: 'select', options: shops.map(({ id, name, city }) => ({ label: (city ? city + ' · ' : '') + name, value: id })) },
      { name: 'title', label: '套餐名称' }, { name: 'price', label: '现价', kind: 'digit' },
      { name: 'originalPrice', label: '原价', kind: 'digit' }, { name: 'expireAt', label: '有效期', kind: 'date' },
      { name: 'appId', label: '目标小程序 AppID' }, { name: 'path', label: '套餐推广路径' },
      { name: 'status', label: '套餐状态', kind: 'select', options: [{ label: '停用', value: 'paused' }, { label: '可用', value: 'active' }] },
    ]
    default: return []
  }
}

export const offerTemplate = '门店编号\t套餐名称\t现价\t原价\t目标AppID\t页面路径\t有效期'

export function parseOfferBatch(source: string, shops: AdminChoice[]) {
  const lines = source.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('门店编号\t'))
  return lines.map((line, index) => {
    const [shopId, title, price, originalPrice = '', appId = '', path = '', expireAt = ''] = line.split('\t').map((value) => value.trim())
    const shop = shops.find(({ id }) => id === shopId)
    const error = !shop ? '门店编号不存在' : !title ? '缺少套餐名称' : !price || !Number.isFinite(Number(price)) || Number(price) < 0 ? '现价格式有误' : ''
    return { line: index + 1, label: error || shop?.name + ' · ' + title + ' · ¥' + price, error, value: { shopId, title, price, originalPrice, appId, path, expireAt, status: 'paused' } }
  })
}
