<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onReachBottom } from '@dcloudio/uni-app'
import type { Blogger, Video } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import CardWaterfall from '../../components/CardWaterfall.vue'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import EmptyState from '../../components/EmptyState.vue'
import VideoCard from '../../components/VideoCard.vue'
import { api, errorMessage } from '../../lib/api'

const profile = ref<Blogger>()
const videos = ref<Video[]>([])
const cities = ref<string[]>([])
const cursor = ref<number | null>(0)
const error = ref('')
const busy = ref(false)
let id = ''

async function load() {
  if (busy.value || cursor.value === null) return
  busy.value = true
  error.value = ''
  try {
    const result = await api<{ blogger: Blogger; videos: Video[]; cities: string[]; next: number | null }>('getBlogger', { id, cursor: cursor.value })
    profile.value = result.blogger
    cities.value = [...new Set([...cities.value, ...result.cities])]
    videos.value = [...new Map([...videos.value, ...result.videos].map((video) => [video.id, video])).values()]
    cursor.value = result.next
  } catch (failure) { error.value = errorMessage(failure) }
  finally { busy.value = false }
}

function showMap() {
  if (!profile.value) return
  const blogger = profile.value
  const stack = getCurrentPages()
  const home = stack.findIndex((page) => page.route === 'pages/map/index')
  if (home >= 0 && home < stack.length - 1) {
    uni.$emit('select-blogger', blogger)
    wx.navigateBack({ delta: stack.length - home - 1 })
  } else wx.reLaunch({ url: '/pages/map/index?bloggerId=' + encodeURIComponent(blogger.id) + '&bloggerName=' + encodeURIComponent(blogger.name) })
}
onLoad((query) => { id = query?.id || ''; void load() })
onReachBottom(() => { void load() })
</script>

<template>
  <view class="content-shell profile-page">
    <view v-if="!profile && error" class="state">
      <up-alert type="error" :description="error" show-icon />
      <AppButton class="profile-retry" variant="secondary" @click="load">重试</AppButton>
    </view>
    <view v-else class="profile-header" :class="{ 'profile-loading': !profile }">
      <view class="profile-banner" aria-hidden="true" />
      <view v-if="profile" class="profile-content">
        <view class="identity">
          <view class="avatar-frame"><CreatorAvatar :blogger="profile" /></view>
          <view class="identity-copy">
            <text class="profile-name">{{ profile.name }}</text>
            <text v-if="profile.platform" class="platform">{{ profile.platform }}</text>
          </view>
        </view>
        <text v-if="profile.bio" class="bio">{{ profile.bio }}</text>
        <view v-if="cities.length" class="city-list" aria-label="探店城市">
          <text v-for="city in cities" :key="city" class="city-tag">{{ city }}</text>
        </view>
        <button class="map-link" hover-class="map-link-pressed" @tap="showMap">
          <view class="map-icon" aria-hidden="true"><up-icon name="map" color="#73151D" size="20" /></view>
          <text>查看探店地图</text>
          <view class="map-arrow" aria-hidden="true"><up-icon name="arrow-right" color="#73151D" size="14" /></view>
        </button>
      </view>
      <view v-else class="profile-content" aria-label="正在加载博主资料">
        <view class="identity" aria-hidden="true">
          <view class="avatar-frame"><view class="avatar-placeholder skeleton" /></view>
          <view class="identity-copy">
            <view class="name-placeholder skeleton" />
            <view class="platform-placeholder skeleton" />
          </view>
        </view>
        <view class="map-placeholder skeleton" aria-hidden="true" />
      </view>
    </view>
    <template v-if="profile">
      <view class="video-list">
        <view class="section-title">探店视频</view>
        <CardWaterfall v-if="videos.length" :items="videos">
          <template #default="{ item }"><VideoCard :video="item" /></template>
        </CardWaterfall>
        <EmptyState v-if="!videos.length" compact title="暂无已发布视频" />
        <up-loadmore v-else-if="cursor !== null" :status="busy ? 'loading' : 'loadmore'" :loadmore-text="error || '查看更多'" @loadmore="load" />
      </view>
    </template>
  </view>
</template>

<style scoped>
.profile-page { padding: 23rpx; }
.profile-header { overflow: hidden; border: 1px solid #ebdad5; border-radius: 30rpx; background: var(--surface); box-shadow: 0 10rpx 26rpx rgba(83, 34, 30, .08); }
.profile-banner { position: relative; height: 112rpx; overflow: hidden; background: linear-gradient(112deg, #531218 4%, #73151D 55%, #a04343 100%); }
.profile-banner::after { content: ''; position: absolute; width: 350rpx; height: 350rpx; right: -26rpx; top: -158rpx; border: 1px solid rgba(255, 226, 209, .22); border-radius: 50%; box-shadow: 0 0 0 25rpx rgba(255, 226, 209, .09), 0 0 0 51rpx rgba(255, 226, 209, .06); }
.profile-content { position: relative; padding: 0 26rpx 25rpx; }
.identity { display: flex; align-items: flex-start; gap: 21rpx; }
.avatar-frame { flex: none; margin-top: -49rpx; padding: 5rpx; border-radius: 50%; background: var(--surface); box-shadow: 0 5rpx 14rpx rgba(71, 27, 27, .19); }
.avatar-frame :deep(.avatar), .avatar-placeholder { width: 112rpx; height: 112rpx; border-radius: 50%; font-size: 45rpx; }
.identity-copy { flex: 1; min-width: 0; padding-top: 13rpx; }
.profile-name { display: block; color: var(--ink); font-size: 39rpx; line-height: 1.2; font-weight: 780; overflow-wrap: anywhere; word-break: break-word; }
.platform { display: inline-block; margin-top: 8rpx; padding: 3rpx 13rpx; border-radius: 999px; color: #79444a; background: #f7eceb; font-size: 22rpx; line-height: 1.45; }
.bio { display: block; margin-top: 19rpx; color: #574e4a; font-size: 26rpx; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.city-list { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 17rpx; }
.city-tag { padding: 4rpx 14rpx; border: 1px solid #eee5db; border-radius: 999px; background: #fbf6ef; color: #705947; font-size: 22rpx; line-height: 1.4; }
.map-link { display: flex; align-items: center; gap: 14rpx; width: 100%; min-height: 44px; margin-top: 21rpx; padding: 10rpx 16rpx; border: 1px solid #efdbdb; border-radius: 17rpx; background: #f9efed; color: var(--brand); text-align: left; font-size: 27rpx; line-height: 1.3; font-weight: 700; }
.map-link-pressed { background: #f0dcdb; }
.map-icon { display: flex; flex: none; align-items: center; justify-content: center; width: 56rpx; height: 56rpx; border-radius: 50%; background: var(--surface); }
.map-arrow { margin-left: auto; }
.profile-loading .profile-banner { background: var(--brand-soft); }
.profile-loading .profile-banner::after { display: none; }
.profile-loading .avatar-frame { box-shadow: none; }
.name-placeholder, .platform-placeholder { border-radius: 999px; }
.name-placeholder { width: 57%; height: 34rpx; margin-top: 5rpx; }
.platform-placeholder { width: 29%; height: 22rpx; margin-top: 10rpx; }
.map-placeholder { height: 44px; margin-top: 23rpx; border-radius: 17rpx; }
.profile-retry { display: block; margin-top: 22rpx; }
.video-list { margin-top: 27rpx; }
</style>
