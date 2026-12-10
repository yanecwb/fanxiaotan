export type ContentStatus = 'draft' | 'published' | 'archived'
export type VerifyStatus = 'pending' | 'verified' | 'suspect'
export type TaskStatus = 'pending' | 'working' | 'done'
export type ShopRequestOutcome = 'accepted' | 'declined'
export type FeedbackType = 'address' | 'phone' | 'closed' | 'other'

export interface UserProfile {
  nickname: string
  avatar: string
  hasAvatar: boolean
}

export interface Blogger {
  id: string
  name: string
  platform: string
  avatar?: string
  color?: string
  bio?: string
}

export interface Shop {
  id: string
  name: string
  city: string
  cityCode?: string
  category?: string
  categoryId?: string
  address: string
  lat: number
  lng: number
  avgPrice?: number
  rating?: number
  verifyStatus: VerifyStatus
  photo?: string
}

export interface ShopCategory {
  id: string
  name: string
  parentId?: string
  aliases: string[]
}

export interface ManagedShop extends Shop {
  phone?: string
  hours?: string
  poiId?: string
  checks?: boolean[]
  verifyTime?: string
  updatedAt?: string
  status: ContentStatus
  platformShop?: MiniProgramTarget | null
  offers?: ManagedOffer[]
}

export interface ManagedBlogger extends Blogger {
  profile?: string
  status: 'active' | 'archived'
}

export interface Video {
  id: string
  title: string
  platform: string
  visitDate: string
  stats?: { view?: number; like?: number }
  summary?: string
  cover: string
  coverFileId?: string
  blogger: Blogger
}

export const visitRatingLevels = [5, 4, 3, 2, 1] as const
export const visitRatingLabels = { 5: '夯', 4: '顶级', 3: '人上人', 2: 'NPC', 1: '拉完了' } as const
export const visitRatingSources = [
  { key: 'blogger', label: '博主评价' },
  { key: 'audience', label: '网友评价' },
] as const
export type VisitRatingLevel = typeof visitRatingLevels[number]
export type VisitRatings = Partial<Record<typeof visitRatingSources[number]['key'], VisitRatingLevel>>
export interface ShopVisitVideo extends Video { visitRatings?: VisitRatings }

export interface VideoDetail extends Video {
  shops: (Shop & { phone?: string })[]
  sourceUrl: string
  appId?: string
  path?: string
  aid?: number
}

export function formatVideoCount(count: number) {
  return count > 10000 ? (count / 10000).toFixed(1).replace(/\.0$/, '') + 'w' : String(count)
}

export interface MiniProgramTarget {
  appId: string
  path: string
}

export interface Offer extends MiniProgramTarget {
  id: string
  shopId: string
  platform: 'meituan'
  title: string
  price: number
  originalPrice?: number
  photo?: string
  photoFileId?: string
  expireAt: string
  status: 'active' | 'paused'
}

export interface ManagedOffer extends Offer {
  updatedAt?: string
  photoLink?: string
  photoUploadId?: string
}

export interface ShopDetail extends Shop {
  categoryPath?: string[]
  comments?: PageResult<Comment>
  favorite?: boolean
  phone?: string
  hours?: string
  verifyTime?: string
  images: string[]
  videos: ShopVisitVideo[]
  offers: Offer[]
  platformShop?: MiniProgramTarget
}

export interface ShopPoint extends Shop { bloggers: Blogger[]; photoFileId?: string }
export interface CityPoint { name: string; cityCode?: string; count: number; lat: number; lng: number; shopBounds?: Bounds }
export interface Bounds { north: number; south: number; east: number; west: number }
export interface CityOutline { bounds: Bounds; rings: { latitude: number; longitude: number }[][] }
export interface MapData { total: number; cities: CityPoint[]; shops: ShopPoint[]; next?: number | null; appliedBloggerIds?: string[]; appliedCategoryId?: string }
export type SearchResult = (Shop | Blogger) & { count?: number }

export interface Comment {
  id: string
  body: string
  createdAt: string
  author?: Pick<UserProfile, 'nickname' | 'avatar'>
}

export interface ShopFavorite {
  id: string
  name: string
  address: string
  photo: string
  createdAt: string
  available: boolean
}

interface ActivityRecord {
  id: string
  createdAt: string
}

interface ActivityShop { id?: string; name: string; photo: string }

export type MyActivity = ActivityRecord & (
  | { kind: 'comments'; status: 'pending' | 'approved' | 'rejected' | 'hidden'; body: string; shop: ActivityShop }
  | { kind: 'feedback'; status: TaskStatus; type: FeedbackType; note: string; resolution: string; shop: ActivityShop }
  | { kind: 'request'; status: TaskStatus; name: string; city: string; source: string; shop?: ActivityShop;
      outcome?: ShopRequestOutcome; reply?: string; reviewedAt?: string }
)
export type PhotoInput = { url: string } & (
  { uploadId: string; thumbUploadId: string; externalUrl?: never } |
  { externalUrl: string; uploadId?: never; thumbUploadId?: never }
)
export interface PageResult<T> { rows: T[]; next: number | null }
export interface AdminChoice { id: string; name: string; city?: string; platform?: string }
export interface VisitShopChoice extends AdminChoice {
  address: string
  status: ContentStatus
  hasCover: boolean
  poiId?: string
  avgPrice?: number
  visitRatings?: VisitRatings
}
export interface VisitBloggerChoice extends AdminChoice { profile?: string; status: ManagedBlogger['status'] }
export interface BiliVideoInfo {
  bv: string
  sourceUrl: string
  title: string
  summary: string
  coverUrl: string
  author: string
  authorProfile: string
  authorId: number | null
  authorAvatarUrl: string
  aid: number | null
  cid: number | null
  categoryId: number | null
  category: string
  durationSeconds: number | null
  partCount: number | null
  copyright: number | null
  publishedAt: string
  submittedAt: string
  fetchedAt: string
  stats: Partial<Record<'view' | 'danmaku' | 'reply' | 'favorite' | 'coin' | 'share' | 'like', number>>
}

export interface Task {
  id: string
  kind: 'feedback' | 'request'
  shopId?: string
  type?: FeedbackType
  note?: string
  name?: string
  city?: string
  source?: string
  status: TaskStatus
  createdAt: string
  updatedAt?: string
  reviewedAt?: string
  resolution?: string
  outcome?: ShopRequestOutcome
  publicReply?: string
}

export const shopRequestOutcomes: Record<ShopRequestOutcome, string> = { accepted: '已收录', declined: '未收录' }

export interface Poi {
  id: string
  name: string
  address: string
  city: string
  cityCode?: string
  district?: string
  category?: string
  phone?: string
  lat: number
  lng: number
}

export interface PoiSearchResult {
  rows: Poi[]
  cities: { name: string; count: number }[]
  next: number | null
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; code?: string; message: string }

export const verificationLabels: Record<VerifyStatus, string> = {
  verified: '已核验', pending: '待核验', suspect: '信息存疑',
}

export const feedbackLabels: Record<FeedbackType, string> = {
  address: '地址错误', phone: '电话错误', closed: '已停业', other: '其他',
}

export const verificationChecks = ['点位与门牌一致', '电话可拨通', '营业时间已核对', '探店记录对应本店']

export function chinaDateTime(date?: string) {
  if (!date) return ''
  if (date.length === 10) return date
  const timestamp = Date.parse(date)
  const local = new Date(timestamp + 8 * 60 * 60 * 1000)
  return Number.isFinite(local.getTime()) ? local.toISOString().slice(0, 16).replace('T', ' ') : ''
}

export function chinaDate(date?: string) { return chinaDateTime(date).slice(0, 10) }
