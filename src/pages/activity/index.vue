<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { onLoad, onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { feedbackLabels, shopRequestOutcomes, type MyActivity, type PageResult } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import RefreshStatus from '../../components/RefreshStatus.vue'
import { api, errorMessage } from '../../lib/api'
import { sectionRevision } from '../../lib/content-revisions'
import { retainSignedImageUrl } from '../../lib/image-source'

const kind = ref<MyActivity['kind']>('comments')
const rows = shallowRef<MyActivity[]>([])
const next = ref<number | null>(null)
const loading = ref(false)
const refreshing = ref(false)
const loaded = ref(false)
const initialError = ref('')
const moreError = ref(false)

const commentStatus = { pending: '待审核', approved: '已公开', rejected: '未通过', hidden: '已下架' }
const feedbackStatus = { pending: '待处理', working: '处理中', done: '已处理' }
const activityTitles = { comments: '门店评论', feedback: '我的反馈', request: '收录申请' }
const emptyLabels = { comments: '暂无门店评论', feedback: '暂无反馈记录', request: '暂无收录申请' }
const skeletons = [1, 2, 3]
let loadedTaskRevision = -1

function formatTime(value: string) {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp)
    ? new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ')
    : ''
}

async function load(append = false) {
  if (loading.value || (append && next.value === null)) return
  const taskRevision = sectionRevision('tasks')
  loading.value = true
  refreshing.value = !append && loaded.value
  initialError.value = ''
  moreError.value = false
  try {
    const result = await api<PageResult<MyActivity>>('listMyActivity', { kind: kind.value, cursor: append ? next.value : 0 })
    if (append) {
      rows.value = [...new Map([...rows.value, ...result.rows].map((row) => [row.id, row])).values()]
    } else {
      const previousPhotos = new Map(rows.value.map(({ id, shop }) => [id, shop?.photo]))
      rows.value = result.rows.map((row) => row.shop ? ({
        ...row, shop: { ...row.shop, photo: retainSignedImageUrl(row.shop.photo, previousPhotos.get(row.id)) },
      }) : row)
      loadedTaskRevision = taskRevision
    }
    next.value = result.next
    loaded.value = true
  } catch (failure) {
    if (append) moreError.value = true
    else initialError.value = errorMessage(failure)
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

function openShop(shopId: string) {
  wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(shopId) })
}

function openRequest() {
  wx.navigateTo({ url: '/pages/submit/index?kind=request&from=records' })
}

function statusLabel(row: MyActivity) {
  if (row.kind === 'comments') return commentStatus[row.status]
  if (row.kind === 'request' && row.status === 'done' && row.outcome) return shopRequestOutcomes[row.outcome]
  return feedbackStatus[row.status]
}

onLoad((options) => {
  const type = options?.kind
  kind.value = type === 'feedback' || type === 'request' ? type : 'comments'
  wx.setNavigationBarTitle({ title: activityTitles[kind.value] })
  void load()
})

onShow(() => {
  if (kind.value === 'request' && loaded.value && loadedTaskRevision !== sectionRevision('tasks')) void load()
})

onPullDownRefresh(async () => {
  try { await load() }
  finally { wx.stopPullDownRefresh() }
})
</script>

<template>
  <view class="content-shell activity-page">
    <RefreshStatus :active="kind === 'request' && refreshing" />
    <view v-if="kind === 'request'" class="request-toolbar">
      <AppButton icon="plus" size="small" variant="secondary" @click="openRequest">申请收录</AppButton>
    </view>
    <view v-if="!loaded && !initialError" class="activity-list" aria-label="正在加载记录">
      <view v-for="slot in skeletons" :key="slot" class="activity-card activity-main">
        <view class="activity-copy">
          <view class="skeleton placeholder-line" />
          <view class="skeleton placeholder-time" />
        </view>
        <view class="shop-preview"><view class="shop-cover skeleton" /><view class="skeleton placeholder-shop" /></view>
      </view>
    </view>
    <view v-if="initialError" class="activity-error">
      <text>{{ initialError }}</text><AppButton size="small" variant="secondary" @click="load()">重试</AppButton>
    </view>
    <view v-if="rows.length" class="activity-list">
      <view v-for="row in rows" :key="row.id" class="activity-card">
        <view v-if="row.kind === 'request'" class="request-heading">
          <view class="activity-copy">
            <text class="request-name">{{ row.name }}</text>
            <text class="activity-time">{{ row.city }} · {{ formatTime(row.createdAt) }}</text>
          </view>
          <text class="activity-status" :class="'status-' + (row.outcome || row.status)">{{ statusLabel(row) }}</text>
        </view>
        <view v-else class="activity-main">
          <view class="activity-copy">
            <view class="activity-meta">
              <text v-if="row.kind === 'feedback'" class="feedback-type">{{ feedbackLabels[row.type] || '其他' }}</text>
              <text class="activity-status" :class="'status-' + row.status">
                {{ statusLabel(row) }}
              </text>
            </view>
            <text v-if="row.kind === 'comments' || row.note" class="activity-content">{{ row.kind === 'comments' ? row.body : row.note }}</text>
            <text class="activity-time">{{ formatTime(row.createdAt) }}</text>
          </view>
          <view class="shop-preview" :class="{ 'shop-link': !!row.shop.id }" :role="row.shop.id ? 'button' : undefined"
            :aria-label="row.shop.id ? '查看' + row.shop.name : row.shop.name + '，门店暂不可查看'"
            @tap="row.shop.id && openShop(row.shop.id)">
            <image v-if="row.shop.photo" class="shop-cover" :src="row.shop.photo" mode="aspectFill" lazy-load aria-hidden="true" />
            <view v-else class="shop-cover shop-placeholder" aria-hidden="true"><up-icon name="photo" size="18" color="#9B7377" /></view>
            <text class="shop-name">{{ row.shop.name }}</text>
          </view>
        </view>
        <template v-if="row.kind === 'request'">
          <view class="request-source">
            <text class="request-label">信息来源</text><text class="request-text">{{ row.source }}</text>
          </view>
          <view v-if="row.status === 'done'" class="feedback-result">
            <text class="result-label">处理结果</text>
            <text :class="{ muted: !row.reply }">{{ row.reply || '暂无公开回复' }}</text>
            <text v-if="row.reviewedAt" class="activity-time request-reviewed">{{ formatTime(row.reviewedAt) }}</text>
          </view>
          <button v-if="row.shop?.id" class="request-shop" @tap="openShop(row.shop.id)">
            <image v-if="row.shop.photo" class="shop-cover" :src="row.shop.photo" mode="aspectFill" lazy-load />
            <text>{{ row.shop.name }}</text><up-icon name="arrow-right" size="14" color="#73151D" />
          </button>
          <text v-else-if="row.outcome === 'accepted'" class="activity-time">门店暂不可查看</text>
        </template>
        <view v-if="row.kind === 'feedback'" class="feedback-result">
          <text class="result-label">反馈结果</text>
          <text :class="{ muted: !row.resolution }">{{ row.resolution || (row.status === 'done' ? '未填写处理结果' : '暂无处理结果') }}</text>
        </view>
      </view>
      <AppButton v-if="next !== null" variant="quiet" :loading="loading" @click="load(true)">{{ moreError ? '加载失败，重试' : '查看更多' }}</AppButton>
    </view>
    <view v-else-if="loaded && !initialError" class="activity-empty">
      <up-empty mode="list" :text="emptyLabels[kind]" icon-size="48" />
    </view>
  </view>
</template>

<style scoped>
.activity-page { min-height: 100vh; padding: 22rpx 24rpx calc(30rpx + env(safe-area-inset-bottom)); }
.activity-list { display: flex; flex-direction: column; gap: 18rpx; }
.request-toolbar { display: flex; justify-content: flex-end; margin-bottom: 16rpx; }
.request-heading { display: flex; align-items: flex-start; gap: 16rpx; }
.request-heading .activity-status { flex: none; }
.request-name { display: block; font-size: 30rpx; font-weight: 700; word-break: break-word; }
.request-source { display: flex; align-items: baseline; gap: 16rpx; margin-top: 16rpx; color: var(--ink); font-size: 25rpx; }
.request-label { flex: none; color: var(--muted); font-size: 22rpx; }
.request-text { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
.request-reviewed { margin-top: 0; }
.request-shop { display: flex; align-items: center; gap: 12rpx; margin-top: 16rpx; padding: 8rpx 12rpx; color: var(--brand); background: var(--paper); font-size: 25rpx; line-height: 1.35; text-align: left; }
.request-shop text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.activity-card { padding: 22rpx; border: 1px solid #ede4db; border-radius: 25rpx; background: var(--surface); }
.activity-main { display: flex; align-items: flex-start; justify-content: space-between; gap: 20rpx; }
.activity-copy { flex: 1; min-width: 0; }
.activity-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8rpx; }
.feedback-type { color: var(--ink); font-size: 25rpx; font-weight: 700; }
.activity-status { display: block; padding: 4rpx 12rpx; border-radius: 999px; background: #f4eadf; color: #795020; font-size: 20rpx; line-height: 1.4; }
.status-working { background: var(--brand-soft); color: var(--brand); }
.status-approved, .status-done, .status-accepted { background: #e9efe4; color: #40583c; }
.status-rejected, .status-hidden, .status-declined { background: #f2eeeb; color: #745f59; }
.activity-content, .feedback-result text { white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
.activity-content { display: block; margin: 10rpx 0 0; color: var(--ink); font-size: 28rpx; line-height: 1.55; }
.activity-time { display: block; margin-top: 10rpx; color: var(--muted); font-size: 21rpx; line-height: 1.35; }
.shop-preview { display: flex; align-items: center; flex: 0 0 242rpx; gap: 10rpx; min-height: 82rpx; padding: 8rpx; box-sizing: border-box; border-radius: 14rpx; background: #f7f2eb; }
.shop-link { color: var(--brand); }
.shop-cover { display: block; flex: none; width: 76rpx; height: 76rpx; border-radius: 10rpx; background: var(--brand-soft); }
.shop-placeholder { display: flex; align-items: center; justify-content: center; }
.shop-name { min-width: 0; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; word-break: break-word; font-size: 22rpx; line-height: 1.4; }
.feedback-result { display: flex; flex-direction: column; gap: 6rpx; margin-top: 16rpx; padding: 14rpx 16rpx; border-radius: 13rpx; background: #f7f1ec; color: var(--ink); font-size: 25rpx; line-height: 1.5; }
.feedback-result .result-label { color: var(--brand); font-size: 22rpx; font-weight: 700; }
.activity-empty { padding-top: 72rpx; }
.activity-error { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14rpx; margin-bottom: 18rpx; padding: 19rpx; border-radius: 15rpx; background: var(--brand-soft); color: var(--brand); }
.placeholder-line { width: 83%; height: 25rpx; margin-top: 6rpx; border-radius: 8rpx; }
.placeholder-time { width: 55%; height: 17rpx; margin-top: 17rpx; border-radius: 7rpx; }
.shop-cover.skeleton { background: var(--line); }
.placeholder-shop { flex: 1; height: 20rpx; border-radius: 7rpx; }
</style>
