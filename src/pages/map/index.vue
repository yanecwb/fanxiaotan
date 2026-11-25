<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import type { Blogger, Bounds, CityPoint, MapData, Shop, ShopPoint } from '../../../shared/domain'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import MapSurface, { type Camera, type Pin } from '../../components/MapSurface.vue'
import { api, errorMessage } from '../../lib/api'
import { headerPadding } from '../../lib/layout'

const national = { lat: 34, lng: 110, zoom: 4 }
const camera = ref<Camera>({ ...national })
const scale = ref(national.zoom)
const summary = ref<MapData>()
const nearby = ref<ShopPoint[]>([])
const filter = ref<Blogger>()
const creators = ref<Blogger[]>([])
const creatorCursor = ref<number | null>(0)
const creatorLoading = ref(false)
const creatorError = ref(false)
const recommended = ref<Shop[]>([])
const recommendationCity = ref('')
const location = ref({ city: '', cityCode: '' })
const canOperate = ref(false)
const error = ref('')
const loadingMap = ref(false)
const selected = ref<ShopPoint[]>([])
const padding = headerPadding()
const capsule = wx.getMenuButtonBoundingClientRect()
const headerRight = Math.max(96, wx.getWindowInfo().windowWidth - capsule.left + 8)
let viewport: Bounds | undefined
let mapRequest = 0
let recommendationRequest = 0
let viewportTimer: ReturnType<typeof setTimeout> | undefined

const locationGroups = computed(() => {
  const cells = new Map<string, ShopPoint[]>()
  for (const shop of nearby.value) {
    const key = shop.lat.toFixed(5) + ',' + shop.lng.toFixed(5)
    const group = cells.get(key) || []
    group.push(shop)
    cells.set(key, group)
  }
  return [...cells.values()]
})

const pins = computed<Pin[]>(() => scale.value < 9
  ? (summary.value?.cities || []).map((city, index) => ({ ...city, id: index + 1, title: city.name + ' ' + city.count, city: true }))
  : locationGroups.value.map((group, index) => ({
    id: index + 1, lat: group[0].lat, lng: group[0].lng, photoFileId: group.length === 1 ? group[0].photoFileId : undefined,
    photo: group.length === 1 ? group[0].photo : undefined,
    title: group.length === 1 ? group[0].name : group.length + ' 家门店',
    selected: selected.value.some(({ id }) => group.some((shop) => shop.id === id)),
  })))

async function loadMap(forceSummary = false) {
  const request = ++mapRequest
  const showCities = scale.value < 9 || forceSummary
  const bloggerId = filter.value?.id
  loadingMap.value = true
  error.value = ''
  try {
    const overview = showCities ? await api<MapData>('getMap', { layer: 'cities', bloggerId }) : undefined
    if (request !== mapRequest) return
    if (overview) summary.value = overview
    if (scale.value < 9 || !viewport) return
    const result = await api<MapData>('getMap', { layer: 'shops', bounds: viewport, bloggerId })
    if (request !== mapRequest) return
    nearby.value = result.shops
    const ids = new Set(selected.value.map(({ id }) => id))
    selected.value = result.shops.filter(({ id }) => ids.has(id))
    const bounds = viewport
    let cursor = result.next
    while (cursor != null && nearby.value.length < 180 && request === mapRequest) {
      const next = await api<MapData>('getMap', { layer: 'shops', bounds, bloggerId, cursor })
      if (request !== mapRequest) return
      nearby.value = [...new Map([...nearby.value, ...next.shops].map((shop) => [shop.id, shop])).values()]
      cursor = next.next
    }
  } catch (failure) {
    if (request === mapRequest) error.value = errorMessage(failure)
  } finally {
    if (request === mapRequest) loadingMap.value = false
  }
}

function regionChanged(zoom: number, bounds: Bounds) {
  scale.value = zoom
  viewport = bounds
  if (viewportTimer) clearTimeout(viewportTimer)
  if (zoom >= 9 || !summary.value) viewportTimer = setTimeout(() => { void loadMap() }, 160)
}

function move(view: Camera) {
  ++mapRequest
  camera.value = { ...view }
  scale.value = view.zoom
  selected.value = []
  nearby.value = []
  viewport = undefined
  if (viewportTimer) clearTimeout(viewportTimer)
  if (view.zoom < 9 || !summary.value) void loadMap()
}

function openCity(city: CityPoint) { move({ lat: city.lat, lng: city.lng, zoom: 13 }) }
function pick(id: number) {
  if (scale.value < 9) {
    const city = summary.value?.cities[id - 1]
    if (city) openCity(city)
  } else selected.value = locationGroups.value[id - 1] || []
}
function openShop(shop: Shop) { wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(shop.id) }) }
function openSearch() { wx.navigateTo({ url: '/pages/search/index' }) }
function openProfile() { wx.navigateTo({ url: '/pages/profile/index' }) }
function openOperations() { if (canOperate.value) wx.navigateTo({ url: '/pages/ops/index' }) }
function setBlogger(blogger: Blogger) { filter.value = blogger; summary.value = undefined; move(national) }
function toggleCreator(blogger: Blogger) {
  if (filter.value?.id === blogger.id) wx.navigateTo({ url: '/pages/blogger/index?id=' + encodeURIComponent(blogger.id) })
  else setBlogger(blogger)
}
function clearBlogger() { filter.value = undefined; summary.value = undefined; move(national) }

async function loadCreators(reset = false) {
  if (creatorLoading.value || (!reset && creatorCursor.value === null)) return
  creatorLoading.value = true
  creatorError.value = false
  try {
    const result = await api<{ results: Blogger[]; next: number | null }>('listBloggers', { cursor: reset ? 0 : creatorCursor.value })
    creators.value = reset ? result.results : [...new Map([...creators.value, ...result.results].map((blogger) => [blogger.id, blogger])).values()]
    creatorCursor.value = result.next
  } catch { creatorError.value = true }
  finally { creatorLoading.value = false }
}

async function loadRecommendations() {
  const request = ++recommendationRequest
  try {
    const result = await api<{ city: string; shops: Shop[] }>('recommendations', location.value)
    if (request !== recommendationRequest) return
    recommendationCity.value = result.city
    recommended.value = result.shops
  } catch { if (request === recommendationRequest) recommended.value = [] }
}

function locate(recenter = true) {
  wx.getLocation({ type: 'gcj02', success: async ({ latitude, longitude }) => {
    if (recenter) move({ lat: latitude, lng: longitude, zoom: 14 })
    try { location.value = await api('locateCity', { lat: latitude, lng: longitude }); void loadRecommendations() }
    catch { /* The map can still show the current position. */ }
  }, fail(failure) {
    if (!recenter) return
    const { errno, errMsg } = failure as { errno?: number; errMsg: string }
    if (errno === 112 || errMsg.includes('api scope is not declared in the privacy agreement')) {
      wx.showModal({
        title: '定位暂不可用',
        content: canOperate.value
          ? '请在微信公众平台的「用户隐私保护指引」中添加「位置信息」，生效后再试。'
          : '小程序的定位声明暂未生效，你仍可在地图上查看门店。',
        showCancel: false,
      })
      return
    }
    wx.showToast({ title: '当前无法获取定位', icon: 'none' })
  } })
}

onLoad((query) => {
  uni.$on('select-blogger', setBlogger)
  if (query?.bloggerId && query.bloggerName) filter.value = { id: query.bloggerId, name: query.bloggerName, platform: '' }
  wx.getSetting({ success: ({ authSetting }) => { if (authSetting['scope.userLocation']) locate(false) } })
})
onShow(() => {
  void loadMap(true)
  void loadCreators(true)
  void loadRecommendations()
  void api<{ allowed: boolean }>('adminAccess').then(({ allowed }) => { canOperate.value = allowed }).catch(() => { canOperate.value = false })
})
onUnload(() => {
  ++mapRequest
  ++recommendationRequest
  if (viewportTimer) clearTimeout(viewportTimer)
  uni.$off('select-blogger', setBlogger)
})
</script>

<template>
  <view class="explore-screen" :style="{ paddingTop: padding }">
    <view class="explore-header">
      <view class="headline" :style="{ paddingRight: headerRight + 'px' }">
        <button class="wordmark" @click="openOperations"><image class="brand-pin" src="/static/map2-fill.png" />饭小探</button>
        <button class="profile-icon" aria-label="用户中心" @click="openProfile"><view class="profile-head"/><view class="profile-body"/></button>
      </view>
      <button class="search-bar" @click="openSearch"><view class="search-icon" />搜索店名或博主</button>
      <button v-if="filter" class="filter" @click="clearBlogger">{{ filter.name }} <text>×</text></button>
    </view>
    <view class="map-frame">
      <MapSurface :camera="camera" :pins="pins" :min-zoom="national.zoom" :show-national="scale >= 9"
        @pick="pick" @region="regionChanged" @national="move(national)" @locate="locate()" />
      <cover-view v-if="error" class="map-error" @click="loadMap(true)">{{ error }} · 重试</cover-view>
    </view>
    <view v-if="selected.length" class="selected-shops">
      <button v-for="shop in selected" :key="shop.id" class="selected-shop" @click="openShop(shop)">
        <image v-if="shop.photo" :src="shop.photo" mode="aspectFill"/><view><text class="result-title">{{ shop.name }}</text><text class="micro">{{ shop.bloggers.map(({ name }) => name).join('、') }}</text></view><text>›</text>
      </button>
    </view>
    <scroll-view v-if="summary?.cities.length" class="cities" scroll-x :show-scrollbar="false">
      <button v-for="city in summary.cities" :key="city.cityCode || city.name" class="city-chip" @click="openCity(city)">{{ city.name }} {{ city.count }}</button>
    </scroll-view>
    <!-- <view v-else-if="summary && !loadingMap && !error" class="empty-map">暂无已收录门店</view> -->

    <view class="creators-panel">
      <text class="panel-title">探店博主</text>
      <scroll-view class="creators-scroll" scroll-y :show-scrollbar="false" @scrolltolower="loadCreators()">
        <view v-if="creatorLoading && !creators.length" class="creators-grid" aria-label="正在加载探店博主">
          <view v-for="slot in 10" :key="slot" class="creator">
            <view class="avatar-border"><view class="creator-skeleton-avatar skeleton" /></view>
            <view class="creator-skeleton-name skeleton" />
          </view>
        </view>
        <view v-else-if="creators.length" class="creators-grid">
          <button v-for="blogger in creators" :key="blogger.id" class="creator" :class="{ active: filter?.id === blogger.id }" @click="toggleCreator(blogger)">
            <view class="avatar-border"><CreatorAvatar :blogger="blogger" /></view><text>{{ blogger.name }}</text>
          </button>
        </view>
        <view v-else class="creator-empty">
          <button v-if="creatorError" class="quiet-link" @click="loadCreators(true)">加载失败，点此重试</button><text v-else>暂无已收录博主</text>
        </view>
      </scroll-view>
    </view>

    <view class="recommend-panel">
      <text class="panel-title">{{ recommendationCity ? recommendationCity + '探店上新' : '店铺推荐' }}</text>
      <view class="recommend-grid">
        <button v-for="shop in recommended" :key="shop.id" class="recommend-card" @click="openShop(shop)">
          <image :src="shop.photo" mode="aspectFill" lazy-load /><view><text class="result-title">{{ shop.name }}</text><text class="micro">{{ shop.city }}{{ shop.category ? ' · ' + shop.category : '' }}</text></view>
        </button>
      </view>
      <text v-if="!recommended.length" class="micro empty-recommendations">暂无已发布门店</text>
    </view>
  </view>
</template>

<style scoped>
.explore-screen { background: var(--paper); min-height: 100vh; padding-bottom: calc(34rpx + env(safe-area-inset-bottom)); box-sizing: border-box; }
.explore-header { padding: 10rpx 26rpx 17rpx; }
.headline { display: flex; justify-content: space-between; align-items: center; gap: 14rpx; min-height: 71rpx; margin: 0 1rpx 11rpx; }
.wordmark { padding: 0; background: transparent; display: flex; align-items: center; gap: 14rpx; color: var(--ink); font-size: 36rpx; font-weight: 820; line-height: initial; white-space: nowrap; }
.brand-pin { width: 60rpx; height: 60rpx; }
.profile-icon { position: relative; width: 62rpx; height: 62rpx; flex: none; padding: 0; border-radius: 50%; background: #e7efe3; }
.profile-head { position: absolute; left: 22rpx; top: 13rpx; width: 17rpx; height: 17rpx; border-radius: 50%; background: var(--green); }
.profile-body { position: absolute; left: 16rpx; top: 34rpx; width: 29rpx; height: 13rpx; border-radius: 14rpx 14rpx 7rpx 7rpx; background: var(--green); }
.search-bar { display: flex; align-items: center; gap: 20rpx; min-height: 70rpx; padding: 0 24rpx; border: 2rpx solid var(--line); border-radius: 12rpx; text-align: left; color: var(--muted); background: var(--surface); font-size: 27rpx; }
.search-icon { position: relative; border: 3rpx solid #66736a; width: 22rpx; height: 22rpx; border-radius: 50%; }
.search-icon::after { content: ''; position: absolute; right: -8rpx; bottom: -4rpx; width: 13rpx; height: 3rpx; transform: rotate(47deg); background: #66736a; }
.filter { display: inline-flex; align-items: center; gap: 13rpx; margin-top: 13rpx; padding: 5rpx 16rpx; border-radius: 99rpx; background: var(--green); color: #fff; font-size: 24rpx; line-height: 1.5; }
.map-frame { position: relative; height: 53vh; min-height: 520rpx; background: #dfe7d7; }
.map-error { position: absolute; top: 12rpx; left: 20rpx; right: 20rpx; padding: 14rpx; border-radius: 12rpx; background-color: #fff1e8; color: #742d19; font-size: 24rpx; }
.cities { white-space: nowrap; padding: 13rpx 24rpx 2rpx; box-sizing: border-box; }
.city-chip { display: none; margin-right: 10rpx; border-radius: 99rpx; background: var(--green-soft); color: var(--green); padding: 4rpx 14rpx; font-size: 22rpx; }
.empty-map { padding: 14rpx 26rpx; color: var(--muted); font-size: 24rpx; }
.selected-shops { max-height: 250rpx; overflow-y: auto; margin: 12rpx 23rpx 0; border: 1px solid var(--line); border-radius: 17rpx; background: var(--surface); }
.selected-shop { display: flex; align-items: center; text-align: left; gap: 16rpx; min-height: 85rpx; padding: 13rpx 22rpx; background: transparent; line-height: 1.35; }
.selected-shop image { flex: 0 0 77rpx; width: 77rpx; height: 65rpx; border-radius: 11rpx; }
.selected-shop view { flex: 1; }
.selected-shop text { display: block; }
.creators-panel, .recommend-panel { margin: 20rpx 24rpx 0; }
.panel-title { display: block; font-size: 34rpx; font-weight: 780; margin: 0 0 14rpx 2rpx; line-height: 1.25; }
.creators-scroll { height: 190rpx; box-sizing: border-box; }
.creators-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0 6rpx; gap: 10rpx; height: 100%; }
.creator { display: flex; align-items: center; flex-direction: column; justify-content: center; height: 136rpx; padding: 5rpx 3rpx; background: transparent; line-height: 1.25; color: var(--muted); font-size: 22rpx; }
.creator > text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; width: 100%; margin-top: 6rpx; }
.creator.active { color: var(--green); font-weight: 750; }
.avatar-border { border: 3rpx solid transparent; border-radius: 50%; padding: 3rpx; }
.creator.active .avatar-border { border-color: var(--green); }
.avatar-border :deep(.avatar) { width: 90rpx; height: 90rpx; }
.creator-skeleton-avatar { width: 90rpx; height: 90rpx; border-radius: 50%; }
.creator-skeleton-name { width: 64%; height: 14rpx; margin: 13rpx 0 7rpx; border-radius: 7rpx; }
.creator-empty { display: flex; align-items: center; justify-content: center; height: 245rpx; font-size: 24rpx; }
.quiet-link { color: var(--green); background: transparent; font-size: 25rpx; }
.recommend-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 17rpx; }
.recommend-card { display: flex; width: 100%; flex-direction: column; padding: 0; background: var(--surface); overflow: hidden; border: 2rpx solid var(--line); border-radius: 18rpx; text-align: left; line-height: 1.4; }
.recommend-card image { display: block; width: 100%; height: 200rpx; background: var(--green-soft); }
.recommend-card view { padding: 14rpx; }
.recommend-card text { display: block; }
.result-title { font-size: 27rpx; font-weight: 750; color: var(--ink); }
.empty-recommendations { display: block; padding: 8rpx 0 35rpx; text-align: center; }
</style>
