<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppButton from '../../components/AppButton.vue'
import AppSearch from '../../components/AppSearch.vue'
import EmptyState from '../../components/EmptyState.vue'
import OpsField from './components/OpsField.vue'
import OpsShopForm from './components/OpsShopForm.vue'
import PhotoPicker from './components/PhotoPicker.vue'
import PhotoSizeBadge from './components/PhotoSizeBadge.vue'
import VisitShopPicker from './components/VisitShopPicker.vue'
import type { BiliVideoInfo, ContentStatus, ManagedShop, PageResult, PhotoInput, Poi, VerifyStatus, VisitBloggerChoice, VisitRatingLevel, VisitRatings, VisitShopChoice } from '../../../shared/domain'
import { chinaDate, visitRatingLabels, visitRatingLevels, visitRatingSources } from '../../../shared/domain'
import { api, errorMessage } from '../../lib/api'
import { markSectionsChanged } from '../../lib/content-revisions'
import type { PreparedImage } from '../../lib/media'
import { prepareBiliCover, prepareCover, uploadCover, uploadShopPhotos, type ShopPhotoDraft } from './lib/upload-media'
import { biliPlatform, catalogFields, shopAveragePriceError, shopDealChanges, shopDealError, shopDealsDraft, shopPhotoSaveError, type ShopDealsDraft } from './lib/operations-editor'

interface VideoForm {
  id?: string
  updatedAt?: string
  status?: ContentStatus
  sourceUrl: string
  platform: string
  title: string
  summary: string
  coverUploadId: string
  coverLink?: string
  coverUrl?: string
  coverBv?: string
  bilibili?: BiliVideoInfo
  visitDate?: string
  appId?: string
  path?: string
  bloggerId?: string
  shopIds?: string[]
  visitBlogger?: VisitBloggerChoice
  visitShops?: VisitShopChoice[]
}
type ShopDetails = {
  category: string
  categoryId?: string
  phone: string
  hours: string
  avgPrice: string
  rating: string
  status: ContentStatus | 'follow'
  verifyStatus: VerifyStatus
  checks: boolean[]
}
interface ShopRecord extends ManagedShop { photos: PhotoInput[]; coverImageId?: string }
interface ShopSelection {
  key: string
  name: string
  address: string
  city?: string
  existing?: VisitShopChoice
  point?: Poi
  photos: ShopPhotoDraft[]
  visitRatings: VisitRatings
  details?: ShopDetails
  deals?: ShopDealsDraft
  updatedAt?: string
  initial?: string
  loading?: boolean
  loadError?: string
}
type VisitShopInput = Partial<Poi> & Partial<Omit<ShopDetails, 'status'>> & Awaited<ReturnType<typeof shopDealChanges>> & {
  poiId?: string
  updatedAt?: string
  details?: Omit<ShopDetails, 'status'> & { status?: ContentStatus }
  status?: ContentStatus
  photos?: Awaited<ReturnType<typeof uploadShopPhotos>>
  visitRatings: VisitRatings
}
interface ExistingVideo { id: string; title: string }
const emptyBlogger = () => ({ name: '', platform: biliPlatform, profile: '', bio: '', avatarUploadId: '', avatarLink: '' })
const video = ref<VideoForm>({ sourceUrl: '', platform: biliPlatform, title: '', summary: '', coverUploadId: '' })
const blogger = ref<VisitBloggerChoice>()
const newBlogger = ref(emptyBlogger())
const addBlogger = ref(false)
const bloggers = ref<VisitBloggerChoice[]>([])
const bloggerQuery = ref('')
const bloggerNext = ref<number | null>(null)
const bloggerLoading = ref(false)
const bloggerSearched = ref(false)
let bloggerSerial = 0
const shops = ref<ShopSelection[]>([])
const editingShopKey = ref('')
const showShopSearch = ref(true)
const selectingShop = ref(false)
const cover = ref('')
const avatar = ref('')
const pendingCover = ref<PreparedImage>()
const pendingAvatar = ref<PreparedImage>()
const hasCover = computed(() => Boolean(pendingCover.value || video.value.coverUploadId || video.value.coverLink))
const duplicate = ref<ExistingVideo | null>(null)
const showMore = ref(false)
const checking = ref(false)
const loading = ref(false)
const uploading = ref('')
const saving = ref(false)
const error = ref('')
const sourceNotice = ref('')
const originalLegacySource = ref('')
let submitId = ''
let entryId = ''

const videoFields = catalogFields('videos')
const mainVideoFields = videoFields.filter((field) => ['title', 'summary'].includes(field.name))
const extraVideoFields = videoFields.filter((field) => ['appId', 'path'].includes(field.name))
const publicationDateField = videoFields.find((field) => field.name === 'visitDate')!
const bloggerFields = catalogFields('bloggers').filter(({ name }) => name !== 'status')
const loadingShops = computed(() => shops.value.some((shop) => shop.loading))
const keepingLegacySource = computed(() => !!originalLegacySource.value && video.value.sourceUrl.trim() === originalLegacySource.value)
const formLabel = { fontWeight: '650', color: '#202b24' }
const metadata = computed(() => video.value.bilibili)
const sourcePublicationDate = computed(() => chinaDate(metadata.value?.publishedAt))
const statLabels = { view: '播放', like: '点赞', coin: '投币', favorite: '收藏', share: '分享', reply: '评论', danmaku: '弹幕' } as const
const videoStats = computed(() => Object.entries(statLabels).flatMap(([key, label]) => {
  const value = metadata.value?.stats[key as keyof typeof statLabels]
  return typeof value === 'number' ? [{ label, value }] : []
}))

watch(() => video.value.sourceUrl, (source, previousSource) => {
  duplicate.value = null
  sourceNotice.value = ''
  if (loading.value) return
  const info = metadata.value
  if (source === info?.sourceUrl || source === info?.bv) return
  if (previousSource.trim() && source.trim() !== previousSource.trim()) video.value.visitDate = ''
  if (info && video.value.title === info.title.slice(0, 150)) video.value.title = ''
  if (info && video.value.summary === info.summary.slice(0, 500)) video.value.summary = ''
  video.value.bilibili = undefined
  if (video.value.coverBv) {
    video.value.coverBv = ''
    video.value.coverUploadId = ''
    pendingCover.value = undefined
    cover.value = ''
  }
}, { flush: 'sync' })

function setVideoField(name: string, value: string | boolean) {
  if (typeof value === 'string') Object.assign(video.value, { [name]: value })
}
function setBloggerField(name: string, value: string | boolean) { Object.assign(newBlogger.value, { [name]: value }) }

async function checkSource() {
  const source = video.value.sourceUrl.trim()
  if (!source || checking.value) return
  let currentSource = source
  checking.value = true
  sourceNotice.value = ''
  duplicate.value = null
  try {
    if (!keepingLegacySource.value) {
      const result = await api<BiliVideoInfo>('adminBiliVideo', { source })
      if (video.value.sourceUrl.trim() !== source) return
      currentSource = result.sourceUrl
      video.value.bilibili = result
      video.value.sourceUrl = result.sourceUrl
      if (!video.value.title) video.value.title = result.title.slice(0, 150)
      if (!video.value.summary) video.value.summary = result.summary.slice(0, 500)
      if (!blogger.value && !addBlogger.value && result.author) {
        bloggerQuery.value = result.author
        void searchBloggers()
      }
    }
    await checkDuplicate()
    if (!keepingLegacySource.value && metadata.value && !duplicate.value && !hasCover.value) await loadBiliCover(metadata.value)
  } catch (failure) {
    if (video.value.sourceUrl.trim() !== currentSource) return
    sourceNotice.value = errorMessage(failure)
    await checkDuplicate(true)
  } finally { checking.value = false }
}

async function checkDuplicate(quiet = false) {
  const { sourceUrl, id } = video.value
  try {
    const found = await api<ExistingVideo | null>('adminFindVisit', { source: sourceUrl, id })
    if (video.value.sourceUrl === sourceUrl) duplicate.value = found
  } catch (failure) {
    if (!quiet && video.value.sourceUrl === sourceUrl) sourceNotice.value = errorMessage(failure)
  }
}

function openDuplicate() {
  if (!duplicate.value) return
  wx.redirectTo({ url: '/pages/ops/visit?id=' + encodeURIComponent(duplicate.value.id) })
}

function resetBloggerSearch() {
  ++bloggerSerial
  bloggers.value = []
  bloggerNext.value = null
  bloggerLoading.value = false
  bloggerSearched.value = false
}

function updateBloggerQuery(value: string) {
  if (bloggerQuery.value === value) return
  bloggerQuery.value = value
  resetBloggerSearch()
}
async function searchBloggers(more = false) {
  if (bloggerLoading.value || (more && bloggerNext.value === null)) return
  if (!more) resetBloggerSearch()
  const request = ++bloggerSerial
  bloggerLoading.value = true
  error.value = ''
  try {
    const result = await api<PageResult<VisitBloggerChoice>>('adminOptions', { type: 'bloggers', query: bloggerQuery.value, cursor: bloggerNext.value ?? 0 })
    if (request !== bloggerSerial) return
    bloggers.value = [...bloggers.value, ...result.rows]
    bloggerNext.value = result.next
    bloggerSearched.value = true
  } catch (failure) { if (request === bloggerSerial) error.value = errorMessage(failure) }
  finally { if (request === bloggerSerial) bloggerLoading.value = false }
}
function chooseBlogger(person: VisitBloggerChoice) {
  blogger.value = person
  addBlogger.value = false
  error.value = ''
}
function startBlogger() {
  blogger.value = undefined
  if (!newBlogger.value.name) newBlogger.value.name = metadata.value?.author || bloggerQuery.value
  if (!newBlogger.value.profile && metadata.value?.authorProfile) newBlogger.value.profile = metadata.value.authorProfile
  addBlogger.value = true
}

function shopDetails(source: Partial<ManagedShop> = {}): ShopDetails {
  return {
    category: (source.category || '').slice(0, 40), phone: (source.phone || '').trim().slice(0, 30),
    categoryId: source.categoryId,
    hours: source.hours || '', avgPrice: source.avgPrice == null ? '' : String(source.avgPrice),
    rating: source.rating == null ? '' : String(source.rating),
    status: source.status === 'draft' ? 'follow' : source.status ?? 'published',
    verifyStatus: source.verifyStatus || 'pending', checks: Array.from({ length: 4 }, (_, index) => source.checks?.[index] === true),
  }
}

function shopSnapshot(shop: ShopSelection) {
  return JSON.stringify([shop.details, shop.photos.map((photo) => photo.uploadId || photo.externalUrl || photo.url)])
}

function fillShop(shop: ShopSelection, record: ShopRecord) {
  const { id, name, address, city, status, poiId, avgPrice } = record
  Object.assign(shop, { name, address, city, existing: { id, name, address, city, status, poiId, avgPrice, hasCover: Boolean(record.coverImageId) } })
  shop.details = shopDetails(record)
  shop.deals = shopDealsDraft(record)
  shop.photos = record.photos || []
  shop.updatedAt = record.updatedAt
  shop.initial = shopSnapshot(shop)
}

function linkShop(shop: VisitShopChoice, record?: ShopRecord) {
  if (shops.value.some((item) => item.existing?.id === shop.id || (shop.poiId && item.point?.id === shop.poiId))) {
    error.value = '这家店铺已关联'
    return
  }
  if (shops.value.length >= 12) { error.value = '最多关联 12 家店铺'; return }
  const selection: ShopSelection = {
    key: shop.id, name: shop.name, address: shop.address, city: shop.city, existing: shop, photos: [],
    visitRatings: { ...shop.visitRatings },
  }
  if (record) fillShop(selection, record)
  shops.value.push(selection)
  showShopSearch.value = false
}

async function loadShopDetails(shop: ShopSelection) {
  if (!shop.existing || shop.details || shop.loading) return
  shop.loading = true
  shop.loadError = ''
  try { fillShop(shop, await api<ShopRecord>('adminRecord', { section: 'shops', id: shop.existing.id, includeOffers: true })) }
  catch (failure) { shop.loadError = errorMessage(failure) }
  finally { shop.loading = false }
}

function toggleShopDetails(shop: ShopSelection) {
  editingShopKey.value = editingShopKey.value === shop.key ? '' : shop.key
  if (editingShopKey.value) void loadShopDetails(shop)
}

function setShopField(shop: ShopSelection, name: string, value: string | boolean) {
  if (shop.details) Object.assign(shop.details, { [name]: value })
}

function toggleVisitRating(shop: ShopSelection, source: keyof VisitRatings, level: VisitRatingLevel) {
  if (shop.visitRatings[source] === level) delete shop.visitRatings[source]
  else shop.visitRatings[source] = level
}

function shopEdited(shop: ShopSelection) { return !!shop.details && shopSnapshot(shop) !== shop.initial }

function shopStatus(shop: ShopSelection, visitStatus: ContentStatus): ContentStatus {
  const status = shop.details?.status
  if (status && status !== 'follow') return status
  const existing = shop.existing?.status ?? 'draft'
  return existing === 'draft' && visitStatus === 'published' ? 'published' : existing
}

async function shopInput(shop: ShopSelection): Promise<VisitShopInput> {
  const dealChanges = await shopDealChanges(shop.deals)
  const visitRatings = { ...shop.visitRatings }
  if (!shop.details || !shopEdited(shop)) {
    return { id: shop.existing?.id, visitRatings, ...(Object.keys(dealChanges).length ? { updatedAt: shop.updatedAt, ...dealChanges } : {}) }
  }
  const { status, ...fields } = shop.details
  const details = { ...fields, status: status === 'follow' ? undefined : status }
  const photos = await uploadShopPhotos(shop.photos)
  if (shop.existing) return { id: shop.existing.id, updatedAt: shop.updatedAt, details, photos, visitRatings, ...dealChanges }
  return { ...shop.point, id: undefined, poiId: shop.point?.id, ...details, photos, visitRatings, ...dealChanges }
}
async function selectPoint(point: Poi) {
  if (selectingShop.value) return
  if (!point.city) { error.value = '请限定城市后重新选择该店铺'; return }
  selectingShop.value = true
  error.value = ''
  try {
    const existing = await api<VisitShopChoice | null>('adminMatchPoi', { poiId: point.id, name: point.name, address: point.address, city: point.city })
    if (existing) { linkShop(existing); return }
    if (shops.value.some((item) => item.point?.id === point.id || item.existing?.poiId === point.id)) {
      error.value = '这家店铺已关联'
      return
    }
    if (shops.value.length >= 12) { error.value = '最多关联 12 家店铺'; return }
    const details = shopDetails({ category: point.category, phone: (point.phone || '').split(/[;,，、]/)[0] })
    shops.value.push({ key: point.id, name: point.name, address: point.address, city: point.city, point, photos: [], visitRatings: {}, details, deals: shopDealsDraft() })
    editingShopKey.value = point.id
    showShopSearch.value = false
  } catch (failure) { error.value = errorMessage(failure) }
  finally { selectingShop.value = false }
}

async function prepareSelectedImage(role: 'video' | 'avatar', paths: string[]) {
  if (saving.value || uploading.value || !paths.length) return
  uploading.value = role
  error.value = ''
  try {
    const image = await prepareCover(paths[0], role)
    if (role === 'video') setCover(image.path, image)
    else setAvatar(image.path, image)
  } catch (failure) {
    if (!String((failure as { errMsg?: string })?.errMsg || '').includes('cancel')) error.value = errorMessage(failure)
  } finally { uploading.value = '' }
}

function setCover(url: string, image?: PreparedImage) {
  pendingCover.value = image
  video.value.coverUploadId = ''
  video.value.coverLink = image ? '' : url
  video.value.coverBv = ''
  cover.value = url
  error.value = ''
}

function setAvatar(url: string, image?: PreparedImage) {
  pendingAvatar.value = image
  newBlogger.value.avatarUploadId = ''
  newBlogger.value.avatarLink = image ? '' : url
  avatar.value = url
  error.value = ''
}

async function loadBiliCover(info: BiliVideoInfo) {
  if (uploading.value || hasCover.value) return
  if (!info.coverUrl) { sourceNotice.value = 'B站未提供封面，请添加封面'; return }
  uploading.value = 'video'
  try {
    const image = await prepareBiliCover(info.coverUrl)
    if (metadata.value !== info) return
    setCover(image.path, image)
    video.value.coverBv = info.bv
  } catch (failure) {
    if (metadata.value === info) sourceNotice.value = errorMessage(failure)
  }
  finally { uploading.value = '' }
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    const { visitBlogger, visitShops, ...item } = await api<VideoForm>('adminRecord', { section: 'videos', id: entryId, includeVisitDetails: true })
    video.value = item
    originalLegacySource.value = item.platform === biliPlatform ? '' : item.sourceUrl.trim()
    cover.value = item.coverUrl || ''
    if (visitBlogger) chooseBlogger(visitBlogger)
    shops.value = []
    visitShops?.forEach((shop) => linkShop(shop))
  } catch (failure) { error.value = errorMessage(failure) }
  finally { loading.value = false }
}

async function save(status: ContentStatus) {
  if (loading.value || saving.value || uploading.value || selectingShop.value || checking.value || loadingShops.value) return
  error.value = ''
  if (!video.value.sourceUrl.trim()) { error.value = '请填写B站视频链接或BV号'; return }
  for (const shop of shops.value) {
    const editing = shopEdited(shop) || shop.deals?.platformShopChanged || shop.deals?.offers.some((offer) => offer.changed)
    if (status !== 'published' && shop.existing && !editing) continue
    const shopError = shopAveragePriceError(shop.details ? shop.details.avgPrice : shop.existing?.avgPrice, shop.name) || shopDealError(shop.deals)
    if (shopError) {
      error.value = shopError
      editingShopKey.value = shop.key
      void loadShopDetails(shop)
      return
    }
  }
  if (status !== 'archived' && !keepingLegacySource.value && !duplicate.value && (!metadata.value || !hasCover.value)) {
    const source = video.value.sourceUrl
    await checkSource()
    if (video.value.sourceUrl !== source && metadata.value?.sourceUrl !== video.value.sourceUrl) return
  }
  if (duplicate.value) { error.value = '请打开已录入的视频'; return }
  if (status === 'published') {
    if (!video.value.title.trim() || !hasCover.value) { error.value = '请填写视频标题并添加封面'; return }
    if ((!blogger.value && !addBlogger.value) || blogger.value?.status === 'archived') { error.value = '请选择可公开的博主'; return }
    if (!shops.value.length) { error.value = '请关联至少一家店铺'; return }
    const unpublished = shops.value.find((shop) => shopStatus(shop, status) !== 'published')
    if (unpublished) { error.value = '请将「' + unpublished.name + '」的发布状态设为已发布'; return }
  }
  const missingPhoto = shops.value.find((shop) => shopStatus(shop, status) === 'published' && (status === 'published' || shopEdited(shop)) &&
    !(shop.details ? shop.photos.length : shop.existing?.hasCover))
  if (missingPhoto) { error.value = '请为「' + missingPhoto.name + '」添加店铺照片'; return }
  if (addBlogger.value && !newBlogger.value.name.trim()) {
    error.value = '请填写新博主的昵称，或先收起新增博主'
    return
  }
  saving.value = true
  try {
    const addedBlogger = addBlogger.value && !blogger.value
    const shopInputs: VisitShopInput[] = []
    for (const shop of shops.value) shopInputs.push(await shopInput(shop))
    const coverUploadId = pendingCover.value
      ? (await uploadCover(pendingCover.value, 'video', video.value.coverBv)).id : video.value.coverUploadId
    const bloggerInput = addedBlogger ? { ...newBlogger.value } : null
    if (bloggerInput && pendingAvatar.value) bloggerInput.avatarUploadId = (await uploadCover(pendingAvatar.value, 'avatar')).id
    const changedShops = shopInputs.some(({ updatedAt, id }) => updatedAt || !id) ||
      (status === 'published' && shops.value.some((shop) => shop.existing?.status === 'draft'))
    await api('adminSaveVisit', { requestId: submitId, video: { ...video.value, coverUploadId, platform: keepingLegacySource.value ? video.value.platform : biliPlatform,
      status, visitDate: sourcePublicationDate.value || video.value.visitDate }, shops: shopInputs,
      blogger: blogger.value ? { id: blogger.value.id } : bloggerInput })
    markSectionsChanged('videos')
    if (addedBlogger) markSectionsChanged('bloggers')
    if (changedShops) markSectionsChanged('shops')
    if (shopInputs.some((shop) => shop.offerChanges?.length)) markSectionsChanged('offers')
    wx.navigateBack()
  } catch (failure) {
    error.value = shopPhotoSaveError(failure, shops.value.some((shop) => shop.photos.some((photo) => photo.externalUrl)))
    if (error.value.includes('该视频已录入')) await checkDuplicate(true)
  } finally { saving.value = false }
}
function archive() {
  wx.showModal({ title: '下架探店视频', content: '下架后，公众将无法查看这条视频。', success: ({ confirm }) => { if (confirm) void save('archived') } })
}

onLoad((query) => {
  entryId = query?.id || ''
  submitId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
  if (entryId) { wx.setNavigationBarTitle({ title: '编辑探店' }); void load() }
  else if (query?.shopId) void loadRequestedShop(query.shopId)
})

async function loadRequestedShop(id: string) {
  loading.value = true
  try {
    const shop = await api<ShopRecord>('adminRecord', { section: 'shops', id, includeOffers: true })
    linkShop({ ...shop, hasCover: Boolean(shop.coverImageId) }, shop)
  } catch (failure) { error.value = errorMessage(failure) }
  finally { loading.value = false }
}
</script>

<template>
  <view class="content-shell visit-page">
    <view v-if="loading" class="state"><up-loading-icon text="加载探店资料…" /></view>
    <view v-else-if="entryId && !video.id" class="visit-load-error"><up-alert type="error" :description="error" show-icon /><AppButton size="small" variant="secondary" @click="load()">重试</AppButton></view>
    <template v-else>
      <scroll-view scroll-y class="visit-scroll">
        <view class="visit-form">
          <view class="visit-section">
            <text class="section-title">探店视频</text>
            <up-form :model="video" label-position="top" label-width="100%" :label-style="formLabel">
              <up-form-item :label="keepingLegacySource ? '原视频' : 'B站视频'" prop="sourceUrl">
                <view class="source-row">
                  <up-input v-model="video.sourceUrl" class="source-input" clearable placeholder="粘贴B站视频链接或BV号"
                    confirm-type="search" :maxlength="1200" @confirm="checkSource" />
                  <AppButton variant="secondary" size="small" :loading="checking" :disabled="checking || !video.sourceUrl.trim()" @click="checkSource">{{ keepingLegacySource ? '查重' : '读取资料' }}</AppButton>
                </view>
              </up-form-item>
              <up-alert v-if="sourceNotice" type="warning" :description="sourceNotice" show-icon />
              <view v-if="duplicate" class="visit-selection"><view><text>已录入</text><text class="micro">{{ duplicate.title }}</text></view><AppButton variant="secondary" size="small" @click="openDuplicate">打开原记录</AppButton></view>
              <text v-if="metadata?.author" class="visit-notice">B站 UP 主 · {{ metadata.author }}</text>
              <up-form-item v-if="sourcePublicationDate" label="视频发布日期" prop="visitDate">
                <text>{{ sourcePublicationDate }}</text>
              </up-form-item>
              <OpsField v-else :field="publicationDateField" :model-value="video.visitDate" @update:model-value="setVideoField('visitDate', $event)" />
              <OpsField v-for="field in mainVideoFields" :key="field.name" :field="field"
                :model-value="video[field.name as keyof VideoForm]" @update:model-value="setVideoField(field.name, $event)" />
              <view class="visit-actions media-actions">
                <view v-if="cover" style="position: relative; flex: none;">
                  <up-image :src="cover" mode="aspectFill" width="190rpx" height="130rpx" radius="14rpx" />
                  <PhotoSizeBadge v-if="pendingCover" :bytes="pendingCover.bytes" />
                </view>
                <PhotoPicker :remaining="1" :label="cover ? '更换封面' : '选择封面'" :disabled="!!uploading || checking || saving"
                  :loading="uploading === 'video'" :current-link="video.coverLink"
                  @select="prepareSelectedImage('video', $event)" @link="setCover($event)" @error="error = $event" />
              </view>
              <AppButton size="small" variant="quiet" :icon="showMore ? 'arrow-up' : 'arrow-down'" @click="showMore = !showMore">{{ showMore ? '收起更多设置' : '更多设置' }}</AppButton>
              <template v-if="showMore">
                <view v-if="metadata" class="visit-notice">
                  <view>{{ [metadata.bv, metadata.category].filter(Boolean).join(' · ') }}</view>
                  <view v-if="videoStats.length" class="visit-stats"><text v-for="stat in videoStats" :key="stat.label">{{ stat.label }} {{ stat.value }}</text></view>
                </view>
                <OpsField v-for="field in extraVideoFields" :key="field.name" :field="field"
                  :model-value="video[field.name as keyof VideoForm]" @update:model-value="setVideoField(field.name, $event)" />
              </template>
            </up-form>
          </view>

          <view class="visit-section">
            <text class="section-title">博主</text>
            <view v-if="blogger" class="visit-selection">
              <view><text>{{ blogger.name }}</text><text v-if="blogger.status === 'archived'" class="micro">已撤回</text></view>
              <AppButton size="small" variant="quiet" @click="blogger = undefined">更换</AppButton>
            </view>
            <template v-else-if="addBlogger">
              <up-form :model="newBlogger" label-position="top" label-width="100%" :label-style="formLabel">
                <OpsField v-for="field in bloggerFields" :key="field.name" :field="field"
                  :model-value="newBlogger[field.name as keyof typeof newBlogger]" @update:model-value="setBloggerField(field.name, $event)" />
              </up-form>
              <view class="visit-actions media-actions">
                <view v-if="avatar" style="position: relative; flex: none;">
                  <up-avatar :src="avatar" :size="46" />
                  <PhotoSizeBadge v-if="pendingAvatar" :bytes="pendingAvatar.bytes" />
                </view>
                <PhotoPicker :remaining="1" label="选择头像" :disabled="!!uploading || saving" :loading="uploading === 'avatar'"
                  :current-link="newBlogger.avatarLink" @select="prepareSelectedImage('avatar', $event)" @link="setAvatar($event)" @error="error = $event" />
                <AppButton variant="secondary" size="small" @click="addBlogger = false">选择已有博主</AppButton>
              </view>
            </template>
            <template v-else>
              <AppSearch :model-value="bloggerQuery" placeholder="搜索已有博主" action-text="搜索"
                @update:model-value="updateBloggerQuery" @submit="searchBloggers()" />
              <up-loading-icon v-if="bloggerLoading && !bloggers.length" text="正在搜索" class="visit-notice" />
              <up-cell v-for="person in bloggers" :key="person.id" :title="person.name"
                :value="metadata?.authorProfile && person.profile === metadata.authorProfile ? '同一B站账号' : ''" is-link @click="chooseBlogger(person)" />
              <EmptyState v-if="bloggerSearched && !bloggers.length" compact title="没有匹配的博主" description="换个关键词，或点击「新增博主」。" />
              <view class="visit-actions">
                <AppButton v-if="bloggerNext !== null" size="small" variant="quiet" :loading="bloggerLoading" @click="searchBloggers(true)">加载更多</AppButton>
                <AppButton variant="secondary" icon="plus" size="small" @click="startBlogger">新增博主</AppButton>
              </view>
            </template>
          </view>

          <view class="visit-section">
            <view class="visit-heading"><text class="section-title">关联店铺</text><AppButton v-if="!showShopSearch" size="small" variant="secondary" icon="plus" @click="showShopSearch = true">添加店铺</AppButton></view>
            <text v-if="shops.length" class="rating-hint">评价选填，再点已选等级可清除</text>
            <view v-for="(shop, index) in shops" :key="shop.key" class="visit-shop">
              <view class="visit-selection">
                <view><text>{{ shop.name }}</text><text class="micro">{{ [shop.city, shop.address].filter(Boolean).join(' · ') }}</text></view>
                <AppButton size="small" variant="quiet" :disabled="saving || !!uploading" @click="shops.splice(index, 1)">移除</AppButton>
              </view>
              <view class="rating-fields">
                <view v-for="source in visitRatingSources" :key="source.key" class="rating-field">
                  <text class="rating-label">{{ source.label }}</text>
                  <view class="rating-options">
                    <button v-for="level in visitRatingLevels" :key="level" class="rating-option"
                      :class="{ 'rating-option-selected': shop.visitRatings[source.key] === level }"
                      :aria-label="source.label + ' ' + visitRatingLabels[level]"
                      :aria-pressed="shop.visitRatings[source.key] === level"
                      :disabled="saving" @tap="toggleVisitRating(shop, source.key, level)">{{ visitRatingLabels[level] }}</button>
                  </view>
                </view>
              </view>
              <AppButton size="small" variant="secondary" :disabled="saving || !!uploading"
                :icon="editingShopKey === shop.key ? 'arrow-up' : 'arrow-down'" @click="toggleShopDetails(shop)">
                {{ editingShopKey === shop.key ? '收起店铺资料' : '编辑店铺资料' }}
              </AppButton>
              <view v-if="editingShopKey === shop.key" class="visit-shop-details">
                <up-loading-icon v-if="shop.loading" text="正在读取店铺资料" />
                <template v-else-if="shop.loadError">
                  <up-alert type="error" :description="shop.loadError" show-icon />
                  <AppButton size="small" variant="secondary" @click="loadShopDetails(shop)">重试</AppButton>
                </template>
                <OpsShopForm v-else-if="shop.details && shop.deals" embedded :form="shop.details" v-model:checks="shop.details.checks" v-model:photos="shop.photos" v-model:deals="shop.deals"
                  :disabled="saving || (!!uploading && uploading !== shop.key)" @field="(name, value) => setShopField(shop, name, value)"
                  @uploading="uploading = $event ? shop.key : ''" @error="error = $event" />
              </view>
            </view>
            <VisitShopPicker v-if="showShopSearch" @existing="linkShop" @new-point="selectPoint" />
          </view>
        </view>
      </scroll-view>

      <view class="visit-footer">
        <up-alert v-if="error" class="visit-error" type="error" :description="error" show-icon />
        <view class="visit-actions">
          <AppButton v-if="video.status !== 'published'" class="footer-button" variant="secondary" :disabled="saving || !!uploading || loadingShops" @click="save('draft')">保存草稿</AppButton>
          <AppButton v-else class="footer-button" variant="secondary" :disabled="saving || !!uploading || loadingShops" @click="archive">下架</AppButton>
          <AppButton class="footer-button" :loading="saving" :disabled="saving || !!uploading || loadingShops" @click="save('published')">{{ video.status === 'published' ? '保存修改' : '发布' }}</AppButton>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.visit-page { display: flex; flex-direction: column; height: 100vh; overflow: hidden; }
.visit-scroll { flex: 1; height: 0; min-height: 0; }
.visit-form { padding: 24rpx 24rpx 8rpx; }
.visit-section { margin-bottom: 18rpx; padding: 24rpx; background: var(--surface); border: 1px solid var(--line); border-radius: 22rpx; }
.visit-section .section-title { display: block; margin-bottom: 17rpx; }
.visit-heading, .visit-selection { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.visit-heading .section-title { margin: 0; }
.visit-selection, .visit-shop { margin: 12rpx 0; padding: 13rpx; background: var(--paper); border-radius: 12rpx; }
.visit-shop .visit-selection { padding: 0; margin: 0 0 14rpx; }
.rating-hint { display: block; margin-top: 10rpx; color: var(--muted); font-size: 22rpx; }
.rating-fields { display: grid; gap: 14rpx; margin: 14rpx 0; padding: 15rpx 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.rating-field { display: grid; gap: 7rpx; }
.rating-label { color: var(--ink); font-size: 24rpx; font-weight: 650; }
.rating-options { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8rpx; }
.rating-option { display: grid; place-items: center; min-height: 56rpx; padding: 0; border: 1px solid var(--line); border-radius: 10rpx; background: var(--surface); color: var(--ink); font-size: 22rpx; line-height: 1.2; white-space: nowrap; }
.rating-option.rating-option-selected, .rating-option.rating-option-selected[disabled] { border-color: var(--brand); background: var(--brand); color: #fff; font-weight: 700; }
.visit-selection text { display: block; }
.source-row, .visit-actions { display: flex; gap: 12rpx; align-items: center; }
.source-row { width: 100%; }
.source-input { flex: 1; min-width: 0; }
.visit-actions { flex-wrap: wrap; margin-top: 14rpx; }
.media-actions { margin-bottom: 16rpx; }
.visit-shop-details { margin-top: 13rpx; }
.visit-notice { display: block; margin: 8rpx 0 14rpx; font-size: 24rpx; color: var(--muted); }
.visit-stats { display: flex; flex-wrap: wrap; gap: 8rpx 18rpx; margin-top: 8rpx; }
.visit-footer { flex: none; background: var(--paper); border-top: 2rpx solid var(--line); padding: 11rpx 24rpx calc(16rpx + env(safe-area-inset-bottom)); }
.visit-footer .visit-actions { margin: 0; }
.footer-button { flex: 1; }
.visit-error { display: block; margin-bottom: 10rpx; }
.visit-load-error { padding: 24rpx; }
</style>
