<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import AppButton from '../../components/AppButton.vue'
import AppSearch from '../../components/AppSearch.vue'
import EmptyState from '../../components/EmptyState.vue'
import VideoCover from '../../components/VideoCover.vue'
import type { FeedbackType, PageResult, ShopRequestOutcome, VerifyStatus } from '../../../shared/domain'
import { feedbackLabels, shopRequestOutcomes, verificationLabels } from '../../../shared/domain'
import { api, errorMessage } from '../../lib/api'
import { sectionRevision } from '../../lib/content-revisions'
import { retainSignedImageUrl } from '../../lib/image-source'
import { commentStates, sections, taskStates, type Section } from '../../lib/operations'

interface Row {
  id: string; name?: string; title?: string; city?: string; address?: string; status: string; verifyStatus?: VerifyStatus
  platform?: string; body?: string; summary?: string; kind?: string; type?: FeedbackType; note?: string; price?: number
  outcome?: ShopRequestOutcome
  thumbnail?: string; thumbnailFileId?: string
}
interface ListState {
  rows: Row[]
  cursor: number | null
  error: string
  loading: boolean
  revision: number
  pendingRevision: number
}

const emptyList = (): ListState => ({ rows: [], cursor: 0, error: '', loading: false, revision: -1, pendingRevision: -1 })
const section = ref<Section>('shops')
const selections = reactive(Object.fromEntries(sections.map(({ key }) => [key, {
  status: key === 'tasks' || key === 'comments' ? 'pending' : '', query: '', submitted: '',
}])) as Record<Section, { status: string; query: string; submitted: string }>)
const lists = reactive(new Map<string, ListState>())
const selection = computed(() => selections[section.value])
const listKey = computed(() => JSON.stringify([section.value, selection.value.status, selection.value.submitted]))
const list = computed(() => lists.get(listKey.value) ?? emptyList())
const meituan = ref(false)
const changing = ref(false)
let settingsLoaded = false
let settingsRequest: Promise<void> | undefined
let refreshRequest: Promise<void> | undefined
const current = computed(() => sections.find(({ key }) => key === section.value)!)
const filters = computed(() => section.value === 'tasks' ? taskStates : section.value === 'comments' ? commentStates : [])
const sectionIndex = computed(() => sections.findIndex(({ key }) => key === section.value))
const sectionTabs = [...sections]
const thumbnailIcons: Partial<Record<Section, string>> = { shops: 'photo', bloggers: 'account-fill', videos: 'play-right-fill' }
const thumbnailIcon = computed(() => thumbnailIcons[section.value])
const filterIndex = computed(() => filters.value.findIndex(({ key }) => key === selection.value.status))
const activeTab = { color: '#73151D', fontWeight: '700' }
const inactiveTab = { color: '#596759' }

async function load(append = false, force = false) {
  const source = section.value
  const { status, submitted } = selection.value
  const key = listKey.value
  const revision = sectionRevision(source)
  if (!lists.has(key)) lists.set(key, emptyList())
  const state = lists.get(key)!
  if (append && (state.loading || state.cursor === null || state.revision !== revision)) return
  if (!append && !force && state.revision === revision) return
  if (state.loading && state.pendingRevision === revision) return
  state.loading = true
  state.error = ''
  state.pendingRevision = revision
  try {
    const result = await api<PageResult<Row>>('adminList', { section: source, status, query: submitted, cursor: append ? state.cursor : 0 })
    if (state.pendingRevision !== revision) return
    const previousRows = new Map(state.rows.map((row) => [row.id, row]))
    const rows = result.rows.map((row) => {
      const previous = previousRows.get(row.id)
      if (previous?.thumbnail && row.thumbnailFileId && previous.thumbnailFileId === row.thumbnailFileId) {
        return { ...row, thumbnail: retainSignedImageUrl(row.thumbnail, previous.thumbnail) }
      }
      return row
    })
    state.rows = append ? [...new Map([...state.rows, ...rows].map((row) => [row.id, row])).values()] : rows
    state.cursor = result.next
    state.revision = revision
  } catch (failure) { if (state.pendingRevision === revision) state.error = errorMessage(failure) }
  finally { if (state.pendingRevision === revision) state.loading = false }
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
}
function changeStatus(next: string) { selection.value.status = next; void load() }
function submitSearch() { selection.value.submitted = selection.value.query.trim(); void load(false, true) }
function openVisit(id = '') { wx.navigateTo({ url: '/pages/ops/visit' + (id ? '?id=' + encodeURIComponent(id) : '') }) }
function open(id = '', batch = false) {
  if (section.value === 'videos') { openVisit(id); return }
  wx.navigateTo({ url: '/pages/ops/editor?section=' + section.value + '&id=' + encodeURIComponent(id) + '&batch=' + Number(batch) })
}
function description(row: Row) {
  if (section.value === 'shops') return [row.city, row.address].filter(Boolean).join(' · ')
  if (section.value === 'tasks') {
    if (row.kind === 'request') return ['收录申请', row.city].filter(Boolean).join(' · ')
    const type = row.type ?? 'other'
    return type === 'other' && !row.note?.trim() ? '其他 · 无说明' : feedbackLabels[type]
  }
  if (section.value === 'offers') return '¥' + row.price
  return row.body || row.summary || row.platform || ''
}
function statusLabel(row: Row) {
  if (section.value === 'shops' && row.status === 'published' && row.verifyStatus) return verificationLabels[row.verifyStatus]
  if (section.value === 'tasks' && row.kind === 'request' && row.status === 'done' && row.outcome) return shopRequestOutcomes[row.outcome]
  const common: Record<string, string> = { draft: '草稿', published: '已发布', archived: '已下架', active: '可用', paused: '停用' }
  return filters.value.find(({ key }) => key === row.status)?.label || common[row.status] || ''
}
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
  if (list.value.revision >= 0 && list.value.revision !== sectionRevision(section.value)) {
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
      <view><text class="ops-intro-title">探店内容</text><text class="ops-intro-subtitle">关联视频、博主和门店</text></view>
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
      <up-tabs v-if="filters.length" :list="filters" key-name="label" :current="filterIndex" :scrollable="false"
        :active-style="activeTab" :inactive-style="inactiveTab" line-color="#73151D" :item-style="{ height: '70rpx' }"
        @change="changeStatus($event.key)" />
      <view style="margin-top: 24rpx;"><AppSearch v-model="selection.query" placeholder="在当前列表搜索" action-text="搜索" @submit="submitSearch" /></view>
    </view>
    <view v-if="list.error" class="ops-state">
      <up-alert type="error" :description="list.error" show-icon />
      <AppButton variant="secondary" size="small" @click="load(false, true)">重试</AppButton>
    </view>
    <view v-if="!list.error || list.rows.length" class="rows">
      <view v-if="list.loading && !list.rows.length" class="rows-skeleton">
        <up-skeleton loading :title="false" :rows="3" :rows-width="['94%', '68%', '86%']" />
      </view>
      <EmptyState v-else-if="!list.rows.length" compact :title="selection.submitted ? '没有匹配的记录' : '暂无记录'"
        :description="selection.submitted ? '可以更换关键词或筛选条件。' : undefined" />
      <up-cell-group v-else :border="false">
        <up-cell v-for="(row, index) in list.rows" :key="row.id" :title="row.name || row.title || '门店评论'" :label="description(row)"
          :title-style="{ fontWeight: '650' }" :border="index < list.rows.length - 1" is-link @click="open(row.id)">
          <template v-if="thumbnailIcon" #icon>
            <view class="row-thumbnail" :class="{ 'row-avatar': section === 'bloggers' }">
              <VideoCover :url="row.thumbnail" :file-id="row.thumbnailFileId" lazy>
                <template #fallback><up-icon :name="thumbnailIcon" size="18" color="#96686C" /></template>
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
.ops-nav, .ops-section, .rows { border: 1px solid var(--line); border-radius: 22rpx; background: var(--surface); }
.ops-nav, .rows { overflow: hidden; }
.ops-section { margin-top: 14rpx; padding: 20rpx; }
.ops-heading, .platform { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-bottom: 15rpx; }
.platform { padding: 14rpx; border: 1px solid var(--line); border-radius: 16rpx; }
.rows { margin-top: 14rpx; }
.rows-skeleton { padding: 24rpx 30rpx; }
.row-thumbnail { position: relative; flex: none; width: 94rpx; height: 76rpx; overflow: hidden; border-radius: 12rpx; background: var(--brand-soft); }
.row-thumbnail.row-avatar { width: 76rpx; border-radius: 50%; }
.ops-state { display: grid; gap: 16rpx; margin-top: 16rpx; }
</style>
