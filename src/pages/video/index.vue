<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { VideoDetail } from '../../../shared/domain'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import { api, errorMessage } from '../../lib/api'

const video = ref<VideoDetail>()
const fallback = ref(false)
const error = ref('')
let id = ''
async function load() {
  error.value = ''
  try { video.value = await api('getVideo', { id }) }
  catch (failure) { error.value = errorMessage(failure) }
}
function play() {
  const item = video.value
  if (!item) return
  if (item.appId && item.path) {
    wx.navigateToMiniProgram({ appId: item.appId, path: item.path, fail: () => { fallback.value = true } })
  } else fallback.value = true
}
function copyLink() { if (video.value) wx.setClipboardData({ data: video.value.sourceUrl }) }
function blogger() { if (video.value) wx.navigateTo({ url: '/pages/blogger/index?id=' + encodeURIComponent(video.value.blogger.id) }) }
function shop(id: string) { wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(id) }) }
onLoad((query) => { id = query?.id || ''; void load() })
</script>

<template>
  <view class="content-shell video-page">
    <view v-if="!video" class="state"><view>{{ error || '加载视频…' }}</view><button v-if="error" class="button secondary" @click="load">重试</button></view>
    <template v-else>
      <button class="play-cover" aria-label="在来源平台播放" @click="play">
        <image v-if="video.cover" :src="video.cover" mode="aspectFill"/>
        <view class="play">▶</view><text class="cover-caption">在{{ video.platform }}观看</text>
      </button>
      <view class="video-info">
        <text class="section-title">{{ video.title }}</text><text v-if="video.summary" class="summary">{{ video.summary }}</text>
        <button class="byline" @click="blogger"><CreatorAvatar :blogger="video.blogger"/><text>{{ video.blogger.name }}</text><text class="micro">{{ video.visitDate }}</text><text>›</text></button>
        <view v-if="fallback" class="fallback"><text>当前无法直达播放页，可复制原视频链接打开。</text><button class="button small secondary" @click="copyLink">复制原链接</button></view>
      </view>
      <view class="associated">
        <text class="section-title">关联商家</text>
        <button v-for="item in video.shops" :key="item.id" class="shop-row" @click="shop(item.id)">
          <image v-if="item.photo" :src="item.photo" mode="aspectFill"/>
          <view><text class="shop-name">{{ item.name }}</text><text class="micro">{{ item.city }} · {{ item.address }}</text></view><text>›</text>
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.video-page { padding: 23rpx; }
.play-cover { padding: 0; width: 100%; height: 395rpx; border-radius: 22rpx; background: #173f31; position: relative; color: white; overflow: hidden; }
.play-cover image { width: 100%; height: 100%; }
.play { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 100rpx; height: 100rpx; border-radius: 50%; display: flex; justify-content: center; align-items: center; background: #132c23b8; font-size: 46rpx; }
.cover-caption { position: absolute; bottom: 15rpx; right: 16rpx; border-radius: 90rpx; padding: 0 15rpx; font-size: 23rpx; background: #1c3029b8; }
.video-info { margin-top: 16rpx; padding: 23rpx; border-radius: 20rpx; border: 2rpx solid var(--line); background: var(--surface); }
.summary { display: block; margin-top: 9rpx; line-height: 1.5; color: var(--muted); }
.byline { display: flex; gap: 12rpx; align-items: center; padding: 13rpx 0 0; background: none; font-size: 27rpx; line-height: 1.4; }
.byline .micro { margin-left: auto; }
.byline :deep(.avatar) { width: 58rpx; height: 58rpx; }
.fallback { display: flex; gap: 11rpx; align-items: center; margin-top: 16rpx; padding: 12rpx; border-radius: 12rpx; background: var(--green-soft); color: var(--green); font-size: 22rpx; }
.associated { margin-top: 24rpx; }
.shop-row { display: flex; align-items: center; gap: 16rpx; margin-top: 11rpx; padding: 15rpx; background: var(--surface); border: 2rpx solid var(--line); border-radius: 18rpx; text-align: left; line-height: 1.4; }
.shop-row image { width: 119rpx; height: 96rpx; border-radius: 11rpx; flex: none; }
.shop-row view { flex: 1; }
.shop-row text { display: block; }
.shop-name { font-size: 29rpx; font-weight: 750; }
</style>
