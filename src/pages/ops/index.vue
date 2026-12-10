<script setup lang="ts">
import { computed, reactive, ref, shallowReactive, shallowRef } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import AppButton from '../../components/AppButton.vue'
import AppSearch from '../../components/AppSearch.vue'
import BloggerTile from '../../components/BloggerTile.vue'
import CardSkeleton from '../../components/CardSkeleton.vue'
import CardWaterfall from '../../components/CardWaterfall.vue'
import EmptyState from '../../components/EmptyState.vue'
import ShopCard from '../../components/ShopCard.vue'
import VideoCard from '../../components/VideoCard.vue'
import VideoCover from '../../components/VideoCover.vue'
import type { FeedbackType, PageResult, ShopRequestOutcome, VerifyStatus } from '../../../shared/domain'
import { feedbackLabels, shopRequestOutcomes, verificationLabels } from '../../../shared/domain'
import { api, errorMessage } from '../../lib/api'
import { sectionRevision } from '../../lib/content-revisions'
import { retainSignedImageUrl } from '../../lib/image-source'
import { mergePageRows } from '../../lib/paged-records'
import { commentStates, publishOptions, sections, taskStates, type Section } from './lib/operations'
import { completeOpsVideoCards, type OpsVideoListFields } from './lib/ops-video-cards'
import { loadOperationsChoices } from './lib/operations-choices'

interface Row extends OpsVideoListFields {
  id: string; name?: string; title?: string; city?: string; status: string; verifyStatus?: VerifyStatus
  body?: string; kind?: string; type?: FeedbackType; note?: string; price?: number; shopName?: string
  outcome?: ShopRequestOutcome
  thumbnail?: string; thumbnailFileId?: string; photoFileId?: string
  category?: string; avgPrice?: number
}
interface ListState {
  rows: Row[]
  cursor: number | null
  error: string
  loading: boolean
  revision: number
  pendingRevision: number
}

const emptyList: ListState = { rows: [], cursor: 0, error: '', loading: false, revision: -1, pendingRevision: -1 }
const maxCachedLists = 12
type FilterKey = 'status' | 'verifyStatus' | 'bloggerId'
type FilterOption = { label: string; value: string }
type FilterControl = { key: FilterKey; label: string; options: FilterOption[] }
type ListSelection = Record<FilterKey, string> & { query: string; submitted: string }
// 筛选触发区高 36px，搜索输入的上下边框各占 1px。
const searchInputHeight = '34px'
const section = ref<Section>('shops')
const selections = reactive(Object.fromEntries(sections.map(({ key }) => [key, {
  status: key === 'tasks' || key === 'comments' ? 'pending' : '', verifyStatus: '', bloggerId: '', query: '', submitted: '',
}])) as Record<Section, ListSelection>)
const lists = new Map<string, ListState>()
const selection = computed(() => selections[section.value])
const listKey = computed(() => {
  const { status, verifyStatus, bloggerId, submitted } = selection.value
  return JSON.stringify([section.value, status, verifyStatus, bloggerId, submitted])
})
// uni-app 的集合代理会剥离 Map 内的响应式状态，当前列表单独追踪。
const list = shallowRef(emptyList)
const meituan = ref(false)
const changing = ref(false)
let settingsLoaded = false
let settingsRequest: Promise<void> | undefined
let refreshRequest: Promise<void> | undefined
const current = computed(() => sections.find(({ key }) => key === section.value)!)
const statusTabs = computed(() => section.value === 'tasks' ? taskStates : section.value === 'comments' ? commentStates : [])
const bloggerOptions = ref<FilterOption[]>([])
let bloggerOptionsRevision = -1
const publishFilter = filterControl('status', '全部发布状态', publishOptions)
const verifyFilter = filterControl('verifyStatus', '全部核验状态', Object.entries(verificationLabels).map(([value, label]) => ({ value, label })))
const availabilityFilter = (archived: boolean) => filterControl('status', '全部状态', [
  { value: 'active', label: '可用' }, archived ? { value: 'archived', label: '已撤回' } : { value: 'paused', label: '停用' },
])
const bloggerStateFilter = availabilityFilter(true)
const offerStateFilter = availabilityFilter(false)
const filterControls = computed<FilterControl[]>(() => {
  switch (section.value) {
    case 'shops': return [publishFilter, verifyFilter]
    case 'videos': return [publishFilter, filterControl('bloggerId', '全部博主', bloggerOptions.value)]
    case 'bloggers': return [bloggerStateFilter]
    case 'offers': return [offerStateFilter]
    default: return []
  }
})
const hasFilter = computed(() => Boolean(selection.value.submitted || selection.value.status || selection.value.verifyStatus || selection.value.bloggerId))
const sectionIndex = computed(() => sections.findIndex(({ key }) => key === section.value))
const sectionTabs = [...sections]
const cardSection = computed(() => section.value === 'shops' || section.value === 'bloggers' || section.value === 'videos')
const filterIndex = computed(() => statusTabs.value.findIndex(({ key }) => key === selection.value.status))
const activeTab = { color: '#73151D', fontWeight: '700' }
const inactiveTab = { color: '#596759' }

function filterControl(key: FilterKey, label: string, options: FilterOption[]): FilterControl {
  return { key, label, options: [{ label, value: '' }, ...options] }
}

async function loadBloggerOptions() {
  const revision = sectionRevision('bloggers')
  if (bloggerOptionsRevision === revision) return
  try {
    const bloggers = await loadOperationsChoices('bloggers')
    if (revision !== sectionRevision('bloggers') || bloggerOptionsRevision === revision) return
    bloggerOptions.value = bloggers.map(({ id: value, name: label }) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'))
    bloggerOptionsRevision = revision
  } catch { /* Keep the previous choices so the list stays usable. */ }
}

function listRevision(source: Section) {
  return sectionRevision(source) + (source === 'offers' ? sectionRevision('shops') : 0) +
    (source === 'videos' ? sectionRevision('bloggers') : 0)
}

function trimListCache() {
  for (const [key, state] of lists) {
    if (lists.size <= maxCachedLists) break
    if (key !== listKey.value && !state.loading) lists.delete(key)
  }
}

async function load(append = false, force = false) {
  const source = section.value
  const { status, verifyStatus, bloggerId, submitted } = selection.value
  const key = listKey.value
  const revision = listRevision(source)
  const state = lists.get(key) ?? shallowReactive({ ...emptyList })
  lists.delete(key)
  lists.set(key, state)
  list.value = state
  trimListCache()
  if (append && (state.loading || state.cursor === null || state.revision !== revision)) return
  if (!append && !force && state.revision === revision) return
  if (state.loading && state.pendingRevision === revision) return
  state.loading = true
  state.error = ''
  state.pendingRevision = revision
  try {
    const result = await api<PageResult<Row> & { appliedFilters?: { verifyStatus?: string; bloggerId?: string } }>('adminList', {
      section: source, status, verifyStatus, bloggerId, query: submitted, cursor: append ? state.cursor : 0, compact: true,
    })
    if (state.pendingRevision !== revision) return
    if ((verifyStatus && result.appliedFilters?.verifyStatus !== verifyStatus) || (bloggerId && result.appliedFilters?.bloggerId !== bloggerId)) {
      throw new Error('此筛选需要更新 explore 云函数')
    }
    if (source === 'videos') await completeOpsVideoCards(result.rows)
    if (state.pendingRevision !== revision) return
    const previousRows = new Map(state.rows.map((row) => [row.id, row]))
    const rows = result.rows.map((row) => {
      const previous = previousRows.get(row.id)
      if (previous?.thumbnail && row.thumbnailFileId && previous.thumbnailFileId === row.thumbnailFileId) {
        row.thumbnail = retainSignedImageUrl(row.thumbnail, previous.thumbnail)
      }
      if (row.blogger) row.blogger = { ...row.blogger, avatar: retainSignedImageUrl(row.blogger.avatar, previous?.blogger?.avatar) }
      return row
    })
    state.rows = append ? mergePageRows(state.rows, rows) : rows
    state.cursor = result.next
    state.revision = revision
  } catch (failure) { if (state.pendingRevision === revision) state.error = errorMessage(failure) }
  finally {
    if (state.pendingRevision === revision) state.loading = false
    trimListCache()
  }
}

function loadSettings(force = false) {
  if (section.value !== 'offers' || changing.value || (!force && settingsLoaded)) return
  if (settingsRequest) return settingsRequest
  settingsRequest = api<{ meituan: boolean }>('adminSettings').then((data) => {
    meituan.value = data.meituan
    settingsLoaded = true
  }).catch(() => {}).finally(() => { settingsRequest = undefined })
  return settingsRequest
}

function changeSection(next: Section) {
  if (next === section.value) return
  section.value = next
  void load()
  void loadSettings()
  if (next === 'videos') void loadBloggerOptions()
}
function changeFilter(key: FilterKey, value: string) {
  if (selection.value[key] === value) return
  selection.value[key] = value
  void load()
}
function submitSearch() { selection.value.submitted = selection.value.query.trim(); void load(false, true) }
function visitUrl(id = '') { return '/pages/ops/visit' + (id ? '?id=' + encodeURIComponent(id) : '') }
function openVisit() { wx.navigateTo({ url: visitUrl() }) }
function open(id = '', batch = false) {
  wx.navigateTo({ url: '/pages/ops/editor?section=' + section.value + '&id=' + encodeURIComponent(id) + '&batch=' + Number(batch) })
}
function shopCard(row: Row) {
  return { name: row.name || '未命名店铺', city: row.city || '', category: row.category, avgPrice: row.avgPrice,
    photo: row.thumbnail, photoFileId: row.thumbnailFileId }
}
function videoCard(row: Row) {
  return { id: row.id, title: row.title || '未命名视频', cover: row.thumbnail || '', coverFileId: row.thumbnailFileId,
    visitDate: row.visitDate || '', stats: row.stats, blogger: row.blogger ?? undefined }
}
function description(row: Row) {
  if (section.value === 'tasks') {
    if (row.kind === 'request') return ['收录申请', row.city].filter(Boolean).join(' · ')
    const type = row.type ?? 'other'
    return type === 'other' && !row.note?.trim() ? '其他 · 无说明' : feedbackLabels[type]
  }
  if (section.value === 'offers') return [row.shopName, row.price != null ? '¥' + row.price : ''].filter(Boolean).join(' · ')
  return row.body || ''
}
function statusLabel(row: Row) {
  if (section.value === 'shops' && row.status === 'published' && row.verifyStatus) return verificationLabels[row.verifyStatus]
  if (section.value === 'tasks' && row.kind === 'request' && row.status === 'done' && row.outcome) return shopRequestOutcomes[row.outcome]
  const common: Record<string, string> = { draft: '草稿', published: '已发布', archived: '已下架', active: '可用', paused: '停用' }
  if (section.value === 'bloggers' && row.status === 'archived') return '已撤回'
  return statusTabs.value.find(({ key }) => key === row.status)?.label || common[row.status] || ''
}
function offerPhoto(row: Row) { return row.thumbnail || (/^https:\/\//i.test(row.photoFileId || '') ? row.photoFileId : '') }
function offerPhotoFile(row: Row) { return row.thumbnailFileId || (row.photoFileId?.startsWith('cloud://') ? row.photoFileId : '') }
async function toggleMeituan(enabled: boolean) {
  if (settingsRequest || changing.value) return
  changing.value = true
  try {
    meituan.value = (await api<{ enabled: boolean }>('adminSetMeituan', { enabled })).enabled
    settingsLoaded = true
  }
  catch (failure) { wx.showToast({ title: errorMessage(failure), icon: 'none' }) }
  finally { changing.value = false }
}
function refresh() {
  if (refreshRequest) return refreshRequest
  refreshRequest = Promise.all([load(false, true), loadSettings(true)]).then(() => {}).finally(() => {
    refreshRequest = undefined
    wx.stopPullDownRefresh()
  })
  return refreshRequest
}

onShow(() => {
  if (section.value === 'videos') void loadBloggerOptions()
  if (list.value.revision >= 0 && list.value.revision !== listRevision(section.value)) {
    wx.startPullDownRefresh({ fail: () => { void refresh() } })
    return
  }
  void load()
  void loadSettings()
})
onPullDownRefresh(refresh)
</script>

<template>
  <view class="content-shell ops-page">
    <view class="ops-intro">
      <view><text class="ops-intro-title">探店内容</text><text class="ops-intro-subtitle">关联视频、博主和店铺</text></view>
      <AppButton icon="plus" size="small" @click="openVisit()">录入探店</AppButton>
    </view>
    <view class="ops-nav">
      <up-tabs :list="sectionTabs" key-name="label" :current="sectionIndex" line-color="#73151D"
        :active-style="activeTab" :inactive-style="inactiveTab" :item-style="{ height: '88rpx', padding: '0 25rpx' }"
        @change="changeSection($event.key)" />
    </view>
    <view class="ops-section">
      <view class="ops-heading"><text class="section-title">{{ current.label }}</text><AppButton v-if="current.create && section !== 'videos' && !list.error" size="small" variant="secondary" @click="open()">{{ current.create }}</AppButton></view>
      <view v-if="section === 'offers'" class="platform">
        <text>美团团购</text><up-switch :model-value="meituan" :disabled="changing" active-color="#73151D" @change="toggleMeituan" />
        <AppButton size="small" variant="secondary" @click="open('', true)">批量导入</AppButton>
      </view>
      <up-tabs v-if="statusTabs.length" :list="statusTabs" key-name="label" :current="filterIndex" :scrollable="false"
        :active-style="activeTab" :inactive-style="inactiveTab" line-color="#73151D" :item-style="{ height: '70rpx' }"
        @change="changeFilter('status', $event.key)" />
      <view class="search-and-filters" :class="{ 'one-filter': filterControls.length === 1 }">
        <view class="ops-search">
          <AppSearch v-model="selection.query" placeholder="在当前列表搜索" action-text="搜索"
            :input-height="searchInputHeight" @submit="submitSearch" />
        </view>
        <view v-if="filterControls.length" class="filter-row" aria-label="筛选记录">
          <up-select v-for="filter in filterControls" :key="section + filter.key" :current="selection[filter.key]" :label="filter.label"
            :options="filter.options" key-name="value" label-name="label" options-width="100%" show-options-label border
            :overlay="false" active-color="#73151D" @update:current="changeFilter(filter.key, $event)" />
        </view>
      </view>
    </view>
    <view v-if="list.error" class="ops-state">
      <up-alert type="error" :description="list.error" show-icon />
      <AppButton variant="secondary" size="small" @click="load(false, true)">重试</AppButton>
    </view>
    <view v-if="!list.error || list.rows.length" class="rows" :class="{ 'card-rows': cardSection }">
      <template v-if="list.loading && !list.rows.length">
        <view v-if="section === 'bloggers'" class="blogger-grid" aria-label="正在加载博主">
          <BloggerTile v-for="slot in 5" :key="slot" />
        </view>
        <CardSkeleton v-else-if="cardSection" />
        <view v-else class="rows-skeleton">
          <up-skeleton loading :title="false" :rows="3" :rows-width="['94%', '68%', '86%']" />
        </view>
      </template>
      <EmptyState v-else-if="!list.rows.length" compact :title="hasFilter ? '没有匹配的记录' : '暂无记录'"
        :description="hasFilter ? '可以更换关键词或筛选条件。' : undefined" />
      <view v-else-if="section === 'bloggers'" class="blogger-grid">
        <button v-for="row in list.rows" :key="row.id" class="blogger-grid-button" :aria-label="row.name || '未命名博主'" @click="open(row.id)">
          <BloggerTile :blogger="{ name: row.name || '未命名博主', avatar: row.thumbnail }" :avatar-file-id="row.thumbnailFileId"
            :status="row.status === 'archived' ? '已撤回' : undefined" lazy />
        </button>
      </view>
      <CardWaterfall v-else-if="section === 'shops'" :items="list.rows">
        <template #default="{ item }">
          <ShopCard :shop="shopCard(item)" :status="statusLabel(item)" :warning="item.verifyStatus === 'suspect'" @select="open(item.id)" />
        </template>
      </CardWaterfall>
      <CardWaterfall v-else-if="section === 'videos'" :items="list.rows">
        <template #default="{ item }">
          <VideoCard :video="videoCard(item)" :status="statusLabel(item)" :edit-url="visitUrl(item.id)" />
        </template>
      </CardWaterfall>
      <up-cell-group v-else :border="false">
        <up-cell v-for="(row, index) in list.rows" :key="row.id" :title="row.name || row.title || '店铺评论'" :label="description(row)"
          :title-style="{ fontWeight: '650' }" :border="index < list.rows.length - 1" is-link @click="open(row.id)">
          <template v-if="section === 'offers'" #icon>
            <view class="offer-thumbnail">
              <VideoCover :url="offerPhoto(row)" :file-id="offerPhotoFile(row)" lazy>
                <template #fallback><text class="offer-thumbnail-empty">暂无图片</text></template>
              </VideoCover>
            </view>
          </template>
          <template #value>
            <up-tag v-if="statusLabel(row)" :text="statusLabel(row)" size="mini" shape="circle"
              :type="row.verifyStatus === 'suspect' ? 'warning' : 'primary'" plain plain-fill />
          </template>
        </up-cell>
      </up-cell-group>
    </view>
    <up-loadmore v-if="list.rows.length && list.cursor !== null && !list.error" :status="list.loading ? 'loading' : 'loadmore'" loadmore-text="查看更多"
      @loadmore="load(true)" />
  </view>
</template>

<style scoped>
.ops-page { padding: 24rpx 24rpx calc(24rpx + env(safe-area-inset-bottom)); }
.ops-intro { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; padding: 24rpx; margin-bottom: 18rpx; border: 1px solid #E8CFD2; border-radius: 24rpx; background: #F7E9EB; }
.ops-intro-title, .ops-intro-subtitle { display: block; }
.ops-intro-title { font-size: 39rpx; line-height: 1.24; font-weight: 750; color: var(--brand); }
.ops-intro-subtitle { margin-top: 7rpx; font-size: 24rpx; color: var(--muted); }
.ops-nav, .ops-section, .rows:not(.card-rows) { border: 1px solid var(--line); border-radius: 22rpx; background: var(--surface); }
.ops-nav, .rows:not(.card-rows) { overflow: hidden; }
.ops-section { margin-top: 14rpx; padding: 20rpx; }
.ops-heading, .platform { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-bottom: 15rpx; }
.platform { padding: 14rpx; border: 1px solid var(--line); border-radius: 16rpx; }
.search-and-filters { display: flex; flex-direction: column; gap: 14rpx; margin-top: 24rpx; }
.search-and-filters.one-filter { flex-direction: row; align-items: center; gap: 12rpx; }
.ops-search { flex: 1; min-width: 0; }
.filter-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12rpx; }
.one-filter .filter-row { order: -1; flex: 0 0 184rpx; grid-template-columns: minmax(0, 1fr); }
.offer-thumbnail { position: relative; flex: none; width: 112rpx; height: 90rpx; margin-right: 10rpx; overflow: hidden; border-radius: 12rpx; background: var(--brand-soft); }
.offer-thumbnail-empty { color: var(--muted); font-size: 20rpx; }
.rows { margin-top: 14rpx; }
.rows-skeleton { padding: 24rpx 30rpx; }
.ops-state { display: grid; gap: 16rpx; margin-top: 16rpx; }
</style>
