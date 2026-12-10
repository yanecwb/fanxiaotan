<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { onLoad, onReachBottom, onResize } from '@dcloudio/uni-app'
import type { Blogger, Video } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import CardWaterfall from '../../components/CardWaterfall.vue'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import EmptyState from '../../components/EmptyState.vue'
import VideoCard from '../../components/VideoCard.vue'
import { api, errorMessage } from '../../lib/api'
import { compactProfileHeader, exploreHeaderHeight } from '../../lib/layout'
import { retainSignedImageUrl } from '../../lib/image-source'
import { mergePageRows } from '../../lib/paged-records'
import { backToExplore } from '../../lib/public-navigation'

type CityShopCount = { name: string; count: number }
type BloggerResult = {
  blogger: Blogger
  videos: Video[]
  cities: string[]
  cityShopCounts?: CityShopCount[]
  next: number | null
}

const profile = shallowRef<Blogger>()
const videos = shallowRef<Video[]>([])
const cities = shallowRef<{ name: string; count?: number }[]>([])
const cursor = ref<number | null>(0)
const error = ref('')
const busy = ref(false)
const header = ref(readHeaderLayout())
let id = ''

function readHeaderLayout() {
  const window = wx.getWindowInfo()
  const capsule = wx.getMenuButtonBoundingClientRect()
  return {
    height: exploreHeaderHeight(window) + 'px',
    compact: compactProfileHeader(window),
    navTop: (capsule.top || (window.statusBarHeight ?? 20) + 4) + 'px',
    navSize: (capsule.height || 32) + 'px',
  }
}

async function load() {
  if (busy.value || cursor.value === null) return
  busy.value = true
  error.value = ''
  try {
    const result = await api<BloggerResult>('getBlogger', { id, cursor: cursor.value })
    result.blogger.avatar = retainSignedImageUrl(result.blogger.avatar, profile.value?.avatar)
    profile.value = result.blogger
    if (result.cityShopCounts) cities.value = result.cityShopCounts
    else if (result.cities.length) {
      const seen = new Set(cities.value.map(({ name }) => name))
      cities.value = [...cities.value, ...result.cities.filter((name) => !seen.has(name)).map((name) => ({ name }))]
    }
    videos.value = mergePageRows(videos.value, result.videos)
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
onResize(() => { header.value = readHeaderLayout() })
</script>

<template>
  <view class="profile-page" :style="{ '--explore-header-height': header.height }">
    <view class="profile-banner" :class="{ 'profile-banner--compact': header.compact }">
      <button class="profile-back" :style="{ top: header.navTop, width: header.navSize, height: header.navSize }"
        aria-label="返回" @tap="backToExplore">
        <image style="width: 36rpx; height: 36rpx;" src="/static/back.png" mode="aspectFit" />
      </button>
    </view>
    <view class="content-shell profile-body">
      <view v-if="!profile && error" class="state">
        <up-alert type="error" :description="error" show-icon />
        <AppButton class="profile-retry" variant="secondary" @click="load">重试</AppButton>
      </view>
      <view v-if="profile">
        <view class="identity">
          <view class="avatar-frame"><CreatorAvatar :blogger="profile" :size="168" /></view>
          <view class="identity-copy">
            <text class="profile-name">{{ profile.name }}</text>
          </view>
          <button class="map-link" hover-class="map-link-pressed" aria-label="查看探店地图" @tap="showMap">
            <image style="width: 36rpx; height: 36rpx;" src="/static/pin.png" mode="aspectFit" />
            <text>探店地图</text>
          </button>
        </view>
        <view class="jjcard">
          <text v-if="profile.bio" class="bio">{{ profile.bio }}</text>
          <view v-if="cities.length" class="city-list" aria-label="探店城市"></view>
          <view style="display: flex; flex-wrap: wrap; gap: 8rpx;">
            <view v-for="city in cities" :key="city.name" class="city-tag">
              <text>{{ city.name }}</text>
              <text v-if="city.count !== undefined" class="city-count">{{ city.count }}</text>
            </view>
          </view>
        </view>
      </view>
      <view v-else-if="!error" class="profile-content" aria-label="正在加载博主资料">
        <view class="identity" aria-hidden="true">
          <view class="avatar-frame"><view class="avatar-placeholder skeleton" /></view>
          <view class="identity-copy">
            <view class="name-placeholder skeleton" />
          </view>
          <view class="map-placeholder skeleton" />
        </view>
      </view>
      <view v-if="profile" class="video-list">
        <view class="section-title">探店视频</view>
        <CardWaterfall v-if="videos.length" :items="videos">
          <template #default="{ item }"><VideoCard :video="item" /></template>
        </CardWaterfall>
        <EmptyState v-if="!videos.length" compact title="暂无已发布视频" />
        <up-loadmore v-else-if="cursor !== null" :status="busy ? 'loading' : 'loadmore'" :loadmore-text="error || '查看更多'" @loadmore="load" />
      </view>
    </view>
  </view>
</template>

<style scoped>
.profile-page { min-height: 100vh; background: var(--paper); }
.profile-banner { position: relative; }
.profile-back { position: absolute; z-index: 1; left: 33rpx; display: flex; align-items: center; justify-content: center; padding: 0; border-radius: 50%; background: rgba(0, 0, 0, .3); line-height: 1; }
.profile-body { position: relative; padding: 0 24rpx 34rpx; }
.jjcard { margin-top: 22rpx; padding: 24rpx; border-radius: 16rpx; background: var(--surface); box-shadow: 0 6rpx 18rpx rgba(70, 18, 24, .13); }
.identity { display: flex; align-items: center; gap: 22rpx; }
.avatar-frame { flex: none; margin-top: -82rpx; padding: 5rpx; border-radius: 50%; background: var(--surface); box-shadow: 0 6rpx 18rpx rgba(70, 18, 24, .13); }
.avatar-placeholder { width: 168rpx; height: 168rpx; border-radius: 50%; }
.identity-copy { flex: 1; min-width: 0; }
.profile-name { display: block; color: var(--ink); font-size: 39rpx; line-height: 1.2; font-weight: 780; overflow-wrap: anywhere; word-break: break-word; }
.bio { display: block; color: #574e4a; font-size: 26rpx; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.city-list { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 17rpx; }
.city-tag { display: flex; align-items: baseline; gap: 8rpx; padding: 5rpx 14rpx; border: 1px solid #eee5db; border-radius: 999px; background: var(--surface); color: #705947; font-size: 22rpx; line-height: 1.4; white-space: nowrap; }
.city-count { color: var(--brand); font-weight: 650; }
.map-link { display: flex; flex: none; align-items: center; justify-content: center; gap: 6rpx; min-height: 34px; padding: 0 16rpx; border: 1px solid #efdbdb; border-radius: 999px; background: #f9efed; color: var(--brand); font-size: 23rpx; line-height: 1.2; font-weight: 650; white-space: nowrap; }
.map-link-pressed { background: #f0dcdb; }
.name-placeholder { width: 57%; height: 34rpx; border-radius: 999px; }
.map-placeholder { flex: none; width: 174rpx; height: 34px; border-radius: 999px; }
.profile-retry { display: block; margin-top: 22rpx; }
.video-list { margin-top: 27rpx; }
</style>
