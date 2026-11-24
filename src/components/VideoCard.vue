<script setup lang="ts">
import type { Video } from '../../shared/domain'
import CreatorAvatar from './CreatorAvatar.vue'

const props = defineProps<{ video: Video }>()
function open() { wx.navigateTo({ url: '/pages/video/index?id=' + encodeURIComponent(props.video.id) }) }
</script>

<template>
  <button class="video-card" @click="open">
    <view class="cover"><image v-if="video.cover" :src="video.cover" mode="aspectFill" lazy-load/><text>▶</text></view>
    <view class="caption">
      <text class="title">{{ video.title }}</text>
      <view class="caption-by"><CreatorAvatar :blogger="video.blogger" /><text>{{ video.blogger.name }}</text><text v-if="video.platform"> · {{ video.platform }}</text></view>
    </view>
  </button>
</template>

<style scoped>
.video-card { display: block; padding: 0; width: 100%; overflow: hidden; background: var(--surface); border: 2rpx solid var(--line); border-radius: 17rpx; text-align: left; color: var(--ink); line-height: 1.4; }
.cover { height: 200rpx; display: flex; align-items: center; justify-content: center; position: relative; background: var(--green-soft); }
.cover image { width: 100%; height: 100%; }
.cover > text { position: absolute; right: 10rpx; bottom: 10rpx; border-radius: 50%; padding: 4rpx 8rpx; color: white; background: #1c3029b8; font-size: 23rpx; }
.caption { padding: 13rpx; }
.title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 26rpx; font-weight: 750; min-height: 70rpx; }
.caption-by { display: flex; align-items: center; gap: 6rpx; margin-top: 9rpx; color: var(--muted); white-space: nowrap; overflow: hidden; font-size: 19rpx; }
.caption-by :deep(.avatar) { width: 33rpx; height: 33rpx; font-size: 17rpx; }
</style>
