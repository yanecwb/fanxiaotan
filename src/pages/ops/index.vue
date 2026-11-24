<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import type { FeedbackType, PageResult, VerifyStatus } from '../../../shared/domain'
import { feedbackLabels, verificationLabels } from '../../../shared/domain'
import { api, errorMessage } from '../../lib/api'
import { commentStates, controlValue, sections, taskStates, type Section } from '../../lib/operations'

interface Row { id: string; name?: string; title?: string; city?: string; address?: string; status: string; verifyStatus?: VerifyStatus; platform?: string; body?: string; summary?: string; kind?: string; type?: FeedbackType; price?: number }
const section = ref<Section>('shops')
const status = ref('')
const query = ref('')
const rows = ref<Row[]>([])
const cursor = ref<number | null>(0)
const error = ref('')
const loading = ref(false)
const meituan = ref(false)
const changing = ref(false)
let serial = 0
const current = computed(() => sections.find(({ key }) => key === section.value)!)
const filters = computed(() => section.value === 'tasks' ? taskStates : section.value === 'comments' ? commentStates : [])

async function load(reset = true) {
  if (!reset && (loading.value || cursor.value === null)) return
  const request = ++serial
  loading.value = true
  error.value = ''
  if (reset) { rows.value = []; cursor.value = 0 }
  try {
    const result = await api<PageResult<Row>>('adminList', { section: section.value, status: status.value, query: query.value, cursor: cursor.value })
    if (request !== serial) return
    rows.value = reset ? result.rows : [...new Map([...rows.value, ...result.rows].map((row) => [row.id, row])).values()]
    cursor.value = result.next
  } catch (failure) { if (request === serial) error.value = errorMessage(failure) }
  finally { if (request === serial) loading.value = false }
}
function changeSection(next: Section) {
  section.value = next
  status.value = next === 'tasks' || next === 'comments' ? 'pending' : ''
  query.value = ''
  void load()
  if (next === 'offers') void api<{ meituan: boolean }>('adminSettings').then((data) => { meituan.value = data.meituan }).catch(() => {})
}
function changeStatus(next: string) { status.value = next; void load() }
function open(id = '', batch = false) { wx.navigateTo({ url: '/pages/ops/editor?section=' + section.value + '&id=' + encodeURIComponent(id) + '&batch=' + Number(batch) }) }
function description(row: Row) {
  if (section.value === 'shops') return [row.city, row.address].filter(Boolean).join(' · ')
  if (section.value === 'tasks') return row.type ? feedbackLabels[row.type] : '收录申请'
  if (section.value === 'offers') return '¥' + row.price
  return row.body || row.summary || row.platform || ''
}
function statusLabel(row: Row) {
  if (section.value === 'shops' && row.status === 'published' && row.verifyStatus) return verificationLabels[row.verifyStatus]
  const common: Record<string, string> = { draft: '草稿', published: '已发布', archived: '已下架', active: '可用', paused: '停用' }
  return filters.value.find(({ key }) => key === row.status)?.label || common[row.status] || ''
}
async function toggleMeituan(event: unknown) {
  changing.value = true
  try { meituan.value = (await api<{ enabled: boolean }>('adminSetMeituan', { enabled: controlValue(event) })).enabled }
  catch (failure) { wx.showToast({ title: errorMessage(failure), icon: 'none' }) }
  finally { changing.value = false }
}
onShow(() => { void load() })
</script>

<template>
  <view class="content-shell ops-page">
    <view class="ops-heading"><text class="section-title">{{ current.label }}</text><button v-if="current.create && !error" class="button small" @click="open()">{{ current.create }}</button></view>
    <scroll-view class="ops-nav" scroll-x :show-scrollbar="false"><button v-for="item in sections" :key="item.key" class="tab" :class="{ active: section === item.key }" @click="changeSection(item.key)">{{ item.label }}</button></scroll-view>
    <view v-if="section === 'offers'" class="platform"><text>美团团购</text><switch :checked="meituan" :disabled="changing" color="#164b39" @change="toggleMeituan"/><button class="button small secondary" @click="open('', true)">批量导入</button></view>
    <scroll-view v-if="filters.length" class="ops-nav" scroll-x :show-scrollbar="false"><button v-for="item in filters" :key="item.key" class="tab compact" :class="{ active: status === item.key }" @click="changeStatus(item.key)">{{ item.label }}</button></scroll-view>
    <input class="field" v-model="query" placeholder="在当前列表搜索" confirm-type="search" @confirm="load()"/>
    <view v-if="error" class="state"><view>{{ error }}</view><button class="button secondary" @click="load()">重试</button></view>
    <view v-else class="rows">
      <view v-if="!rows.length" class="state compact">{{ loading ? '加载中…' : '暂无记录' }}</view>
      <button v-for="row in rows" :key="row.id" class="row" @click="open(row.id)"><view><text class="row-name">{{ row.name || row.title || '门店评论' }}</text><text class="micro">{{ description(row) }}</text></view><text v-if="statusLabel(row)" class="badge">{{ statusLabel(row) }}</text><text>›</text></button>
    </view>
    <button v-if="rows.length && cursor !== null" class="button quiet more" :disabled="loading" @click="load(false)">查看更多</button>
  </view>
</template>

<style scoped>
.ops-page { padding: 24rpx; }
.ops-heading, .platform { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-bottom: 16rpx; }
.platform { padding: 15rpx; border: 2rpx solid var(--line); border-radius: 15rpx; background: var(--surface); }
.ops-nav { white-space: nowrap; margin-bottom: 15rpx; border-bottom: 2rpx solid var(--line); }
.tab { display: inline-flex; border-radius: 0; padding: 9rpx 14rpx; background: none; color: var(--muted); font-size: 25rpx; border-bottom: 5rpx solid transparent; }
.tab.active { border-color: var(--green); color: var(--green); font-weight: 780; }
.tab.compact { font-size: 23rpx; }
.rows { margin-top: 17rpx; border: 2rpx solid var(--line); border-radius: 18rpx; background: var(--surface); overflow: hidden; }
.row { display: flex; align-items: center; gap: 12rpx; padding: 17rpx; background: none; border-radius: 0; text-align: left; border-bottom: 2rpx solid var(--line); line-height: 1.4; }
.row:last-child { border-bottom: 0; }
.row view { flex: 1; min-width: 0; }
.row text { display: block; }
.row-name { font-weight: 750; font-size: 28rpx; }
.row .micro { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.state.compact { padding: 80rpx 20rpx; }
.more { margin-top: 14rpx; }
</style>
