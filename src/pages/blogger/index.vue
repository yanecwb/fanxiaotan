<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onReachBottom } from '@dcloudio/uni-app'
import type { Blogger, Video } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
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
    wx.setNavigationBarTitle({ title: result.blogger.name })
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
    <view v-if="!profile" class="state">
      <up-loading-icon v-if="!error" text="加载博主…" />
      <template v-else><up-alert type="error" :description="error" show-icon /><AppButton class="map-link" variant="secondary" @click="load">重试</AppButton></template>
    </view>
    <template v-else>
      <view class="profile-header">
        <view class="identity"><CreatorAvatar :blogger="profile" /><view><text class="profile-name">{{ profile.name }}</text><text class="platform">{{ profile.platform }}</text></view></view>
        <text v-if="profile.bio" class="bio">{{ profile.bio }}</text>
        <view v-if="cities.length" class="city-list"><up-tag v-for="city in cities" :key="city" :text="city" size="mini" shape="circle" bg-color="#F5E8E9" border-color="#F5E8E9" color="#73151D" /></view>
        <AppButton class="map-link" variant="quiet" icon="map" @click="showMap">查看探店地图</AppButton>
      </view>
      <view class="video-list"><text class="section-title">探店视频</text><view class="video-grid"><VideoCard v-for="video in videos" :key="video.id" :video="video"/></view>
        <up-empty v-if="!videos.length" mode="list" text="暂无已发布视频" icon-size="45" />
        <up-loadmore v-else-if="cursor !== null" :status="busy ? 'loading' : 'loadmore'" :loadmore-text="error || '查看更多'" @loadmore="load" />
      </view>
    </template>
  </view>
</template>

<style scoped>
.profile-page { padding: 23rpx; }
.profile-header { padding: 29rpx; border-radius: 25rpx; background: #5A1219; color: #fff; }
.identity { display: flex; align-items: center; gap: 19rpx; }
.identity :deep(.avatar) { width: 109rpx; height: 109rpx; border: 3rpx solid #F0D9DC; }
.profile-name { display: block; font-size: 42rpx; font-weight: 810; }
.platform, .bio { display: block; margin-top: 8rpx; color: #F0D9DC; font-size: 26rpx; }
.bio { margin-top: 16rpx; line-height: 1.5; }
.city-list { display: flex; flex-wrap: wrap; gap: 9rpx; margin-top: 15rpx; }
.map-link { display: block; margin-top: 22rpx; }
.video-list { margin-top: 27rpx; }
.video-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13rpx; margin-top: 14rpx; }
</style>
