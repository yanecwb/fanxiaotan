<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { formatVideoCount, type VideoDetail } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import VideoCover from '../../components/VideoCover.vue'
import { api, errorMessage } from '../../lib/api'

const video = ref<VideoDetail>()
const loading = ref(false)
const openingVideo = ref(false)
const fallback = ref(false)
const expanded = ref(false)
const error = ref('')
let id = ''

const summary = computed(() => video.value?.summary?.trim() || '')
const canExpand = computed(() => summary.value.length > 60 || summary.value.split('\n').length > 3)
const metrics = computed(() => {
  const { view, like } = video.value?.stats ?? {}
  return [
    ...(view != null ? [{ label: '播放', count: view, icon: '/static/eye.png' }] : []),
    ...(like != null ? [{ label: '点赞', count: like, icon: '/static/zan.png' }] : []),
  ]
})

async function load() {
  if (loading.value) return
  if (!id) { error.value = '缺少视频编号'; return }
  error.value = ''
  loading.value = true
  try { video.value = await api<VideoDetail>('getVideo', { id }) }
  catch (failure) { error.value = errorMessage(failure) }
  finally { loading.value = false }
}

function play() {
  const item = video.value
  if (!item || openingVideo.value) return
  let { appId, path } = item
  if (item.aid && Number.isSafeInteger(item.aid) && item.aid > 0) {
    const timestamp = Date.now() * 10
    appId = 'wx7564fd5313d24844'
    path = 'pages/video/video?__preload_=' + (timestamp + 3) + '&__key_=' + (timestamp + 4) + '&avid=' + item.aid
  }
  if (!appId || !path) { fallback.value = true; return }
  openingVideo.value = true
  fallback.value = false
  wx.navigateToMiniProgram({
    appId, path,
    fail: ({ errMsg }) => { if (!errMsg.includes('cancel')) fallback.value = true },
    complete: () => { openingVideo.value = false },
  })
}

function copyLink() {
  if (video.value?.sourceUrl) wx.setClipboardData({ data: video.value.sourceUrl })
}

function openBlogger() {
  if (video.value) wx.navigateTo({ url: '/pages/blogger/index?id=' + encodeURIComponent(video.value.blogger.id) })
}

function openShop(shopId: string) {
  wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(shopId) })
}

function displayAddress(city: string, address: string) {
  return [city && !address?.includes(city) ? city : '', address].filter(Boolean).join(' · ')
}

onLoad((query) => { id = query?.id || ''; void load() })
</script>

<template>
  <view class="content-shell video-page">
    <view v-if="error" class="state">
      <up-alert type="error" :description="error" show-icon />
      <AppButton v-if="id" class="video-retry" variant="secondary" @click="load">重试</AppButton>
    </view>
    <view v-else-if="!video" class="video-card" aria-label="正在加载视频">
      <view class="play-cover skeleton" />
      <view class="video-info" aria-hidden="true">
        <view class="title-placeholder skeleton" />
        <view class="date-placeholder skeleton" />
        <view class="byline-placeholder skeleton" />
      </view>
    </view>
    <template v-else>
      <view class="video-card">
        <button class="play-cover" aria-label="播放原视频" hover-class="play-cover-pressed" @tap="play">
          <VideoCover :url="video.cover" :file-id="video.coverFileId" />
          <text v-if="video.platform" class="platform">{{ video.platform }}</text>
          <view class="play-mark" aria-hidden="true"><up-icon name="play-right-fill" color="#fff" size="25" /></view>
          <view class="cover-footer">
            <text class="play-label">播放原视频</text>
            <view v-if="metrics.length" class="cover-metrics">
              <view v-for="metric in metrics" :key="metric.label" class="metric" :aria-label="metric.label + metric.count">
                <image class="metric-icon" :src="metric.icon" mode="aspectFit" aria-hidden="true" />
                <text>{{ formatVideoCount(metric.count) }}</text>
              </view>
            </view>
          </view>
        </button>

        <view class="video-info">
          <text class="video-title">{{ video.title }}</text>
          <text v-if="video.visitDate" class="publish-date" :aria-label="'视频发布于 ' + video.visitDate">{{ video.visitDate }}</text>
          <view class="video-actions">
            <button class="byline" :aria-label="'查看博主 ' + video.blogger.name" hover-class="subtle-pressed" @tap="openBlogger">
              <view class="byline-avatar"><CreatorAvatar :blogger="video.blogger" /></view>
              <text class="creator-name">{{ video.blogger.name }}</text>
              <up-icon name="arrow-right" color="#87575B" size="12" />
            </button>
            <button v-if="video.sourceUrl" class="source-link" hover-class="source-link-pressed" @tap="copyLink">
              <up-icon name="attach" size="15" color="#73151D" />复制原链接
            </button>
          </view>

          <view v-if="fallback" class="fallback" role="status">
            <up-icon name="info-circle" color="#73151D" size="16" />
            <text>{{ video.sourceUrl ? '暂时无法直达播放，可复制原链接打开。' : '暂时无法打开原视频。' }}</text>
          </view>
          <view v-if="summary" class="summary-section">
            <text class="summary" :class="{ 'summary-collapsed': canExpand && !expanded }">{{ summary }}</text>
            <button v-if="canExpand" class="summary-toggle" :aria-expanded="expanded" @tap="expanded = !expanded">
              {{ expanded ? '收起简介' : '展开简介' }}
              <up-icon :name="expanded ? 'arrow-up' : 'arrow-down'" size="11" color="#73151D" />
            </button>
          </view>
        </view>
      </view>

      <view class="associated">
        <view class="shop-heading"><text class="shop-heading-title">关联商家</text><text class="shop-count">{{ video.shops.length }} 家</text></view>
        <view class="shop-list">
          <button v-for="item in video.shops" :key="item.id" class="shop-card" :aria-label="'查看' + item.name"
            hover-class="shop-card-pressed" @tap="openShop(item.id)">
            <view class="shop-photo">
              <VideoCover :url="item.photo" lazy>
                <template #fallback><up-icon name="photo" size="23" color="#9D7173" /></template>
              </VideoCover>
            </view>
            <view class="shop-detail">
              <text class="shop-name">{{ item.name }}</text>
              <text v-if="item.address || item.city" class="shop-address">{{ displayAddress(item.city, item.address) }}</text>
              <view v-if="item.category || item.avgPrice != null" class="shop-meta">
                <text v-if="item.category" class="shop-category">{{ item.category }}</text>
                <text v-if="item.avgPrice != null" class="shop-price">¥{{ item.avgPrice }}/人</text>
              </view>
            </view>
            <view class="shop-arrow" aria-hidden="true"><up-icon name="arrow-right" size="13" color="#87575B" /></view>
          </button>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.video-page { padding: 23rpx 23rpx calc(32rpx + env(safe-area-inset-bottom)); }
.video-card { overflow: hidden; border: 1px solid #ebdad5; border-radius: 30rpx; background: var(--surface); box-shadow: 0 8rpx 22rpx rgba(83, 34, 30, .08); }
.play-cover { display: block; position: relative; width: 100%; height: 395rpx; padding: 0; margin: 0; overflow: hidden; border-radius: 0; background: linear-gradient(130deg, #54171d, #83353a); color: #fff; line-height: 1.25; }
.play-cover.skeleton { background: var(--brand-soft); }
.platform { position: absolute; top: 17rpx; left: 18rpx; padding: 7rpx 15rpx; border: 1px solid rgba(255, 255, 255, .23); border-radius: 999px; background: rgba(58, 24, 23, .83); font-size: 22rpx; font-weight: 650; }
.play-mark { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); display: flex; justify-content: center; align-items: center; width: 98rpx; height: 98rpx; border: 3rpx solid rgba(255, 246, 240, .86); border-radius: 50%; background: rgba(79, 21, 26, .84); box-shadow: 0 5rpx 20rpx rgba(37, 17, 18, .3); }
.play-cover-pressed .play-mark { background: var(--brand); }
.cover-footer { position: absolute; bottom: 0; right: 0; left: 0; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 9rpx 15rpx; padding: 53rpx 22rpx 17rpx; color: #fff; background: linear-gradient(180deg, transparent, rgba(25, 12, 15, .63) 57%, rgba(20, 9, 13, .9)); }
.play-label { font-size: 25rpx; font-weight: 720; }
.cover-metrics, .metric { display: flex; align-items: center; }
.cover-metrics { gap: 18rpx; margin-left: auto; white-space: nowrap; }
.metric { gap: 6rpx; font-size: 23rpx; font-weight: 620; font-variant-numeric: tabular-nums; }
.metric-icon { flex: none; width: 25rpx; height: 25rpx; }
.video-info { padding: 22rpx 25rpx 19rpx; }
.video-title { display: block; color: var(--ink); font-size: 37rpx; font-weight: 780; line-height: 1.37; overflow-wrap: anywhere; word-break: break-word; }
.publish-date { display: block; margin-top: 7rpx; color: #756460; font-size: 23rpx; line-height: 1.35; }
.video-actions { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-top: 16rpx; padding-top: 13rpx; border-top: 1px solid #f0e5df; }
.byline { display: flex; flex: 1; align-items: center; gap: 12rpx; min-width: 0; min-height: 44px; margin: 0; padding: 0 7rpx 0 0; color: var(--ink); background: transparent; text-align: left; line-height: 1.3; }
.byline-avatar { flex: none; }
.byline-avatar :deep(.avatar) { width: 65rpx; height: 65rpx; font-size: 29rpx; }
.creator-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 28rpx; font-weight: 700; }
.subtle-pressed { background: #f9f0ec; }
.source-link { display: flex; flex: none; align-items: center; justify-content: center; gap: 7rpx; min-height: 38px; margin: 0; padding: 0 14rpx; border: 1px solid #f0dfdf; border-radius: 14rpx; background: #fbf0ef; color: var(--brand); font-size: 22rpx; line-height: 1.3; }
.source-link-pressed { background: #f4e2e1; }
.fallback { display: flex; align-items: center; gap: 9rpx; margin-top: 12rpx; padding: 12rpx 14rpx; border-radius: 12rpx; background: var(--brand-soft); color: var(--brand); font-size: 24rpx; line-height: 1.45; }
.summary-section { margin-top: 14rpx; padding-top: 13rpx; border-top: 1px solid #f0e5df; }
.summary { display: block; color: #665955; font-size: 26rpx; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.summary-collapsed { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.summary-toggle { display: flex; align-items: center; gap: 7rpx; min-height: 36px; margin: 0; padding: 0 12rpx 0 0; color: var(--brand); background: transparent; font-size: 23rpx; line-height: 1.3; }
.title-placeholder, .date-placeholder, .byline-placeholder { border-radius: 9rpx; }
.title-placeholder { width: 85%; height: 45rpx; }
.date-placeholder { width: 29%; height: 21rpx; margin-top: 12rpx; }
.byline-placeholder { width: 48%; height: 56rpx; margin-top: 20rpx; }
.video-retry { display: block; margin-top: 16rpx; }
.associated { margin-top: 29rpx; }
.shop-heading { display: flex; justify-content: space-between; align-items: baseline; padding: 0 3rpx; margin-bottom: 13rpx; }
.shop-heading-title { color: var(--ink); font-size: 33rpx; line-height: 1.25; font-weight: 760; }
.shop-count { color: #756460; font-size: 23rpx; }
.shop-list { display: flex; flex-direction: column; gap: 12rpx; }
.shop-card { display: flex; align-items: center; gap: 16rpx; width: 100%; min-height: 138rpx; margin: 0; padding: 14rpx; border: 1px solid #ede1da; border-radius: 20rpx; background: var(--surface); text-align: left; line-height: 1.4; }
.shop-card-pressed { background: #f9f0ec; }
.shop-photo { position: relative; flex: none; width: 114rpx; height: 106rpx; overflow: hidden; border-radius: 12rpx; background: var(--brand-soft); }
.shop-detail { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: 5rpx; }
.shop-name, .shop-address { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; word-break: break-word; }
.shop-name { color: var(--ink); font-weight: 730; font-size: 27rpx; }
.shop-address { color: #756460; font-size: 22rpx; }
.shop-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4rpx 13rpx; font-size: 21rpx; }
.shop-category { color: #705947; }
.shop-price { color: var(--brand); font-weight: 650; }
.shop-arrow { flex: none; padding-right: 2rpx; }
</style>
