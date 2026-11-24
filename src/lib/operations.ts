import type { TaskStatus } from '../../shared/domain'

export const sections = [
  { key: 'shops', label: '门店', create: '录入门店', save: 'adminSaveShop' },
  { key: 'bloggers', label: '博主', create: '录入博主', save: 'adminSaveBlogger' },
  { key: 'videos', label: '探店视频', create: '录入视频', save: 'adminSaveVideo' },
  { key: 'tasks', label: '反馈与收录', create: '', save: 'adminReviewTask' },
  { key: 'offers', label: '团购', create: '添加套餐', save: 'adminSaveOffer' },
  { key: 'comments', label: '评论审核', create: '', save: 'adminReviewComment' },
] as const

export type Section = typeof sections[number]['key']
export function controlValue<T>(event: unknown): T {
  return (event as { detail: { value: T } }).detail.value
}

export const taskStates: { key: TaskStatus; label: string }[] = [
  { key: 'pending', label: '待处理' }, { key: 'working', label: '处理中' }, { key: 'done', label: '已处理' },
]
export const commentStates = [
  { key: 'pending', label: '待审核' }, { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已拒绝' }, { key: 'hidden', label: '已下架' },
]

export const publishOptions = [
  { label: '草稿', value: 'draft' }, { label: '已发布', value: 'published' }, { label: '已下架', value: 'archived' },
]
