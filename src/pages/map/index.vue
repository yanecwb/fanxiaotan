<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import type { Blogger, Bounds, CityPoint, MapData, Shop, ShopPoint } from '../../../shared/domain'
import type { Camera } from '../../../shared/map-layout'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import MapSurface, { type Pin } from '../../components/MapSurface.vue'
import UserAvatar from '../../components/UserAvatar.vue'
import { api, errorMessage } from '../../lib/api'
import { applyLocalBloggerOrder, getBloggerDirectory, HOME_BLOGGER_COUNT, loadBloggerDirectory } from '../../lib/blogger-directory'
import { sectionRevision } from '../../lib/content-revisions'
import { headerPadding } from '../../lib/layout'
import { loadMyProfile, myProfile } from '../../lib/user-profile'

const national = { lat: 34, lng: 110, zoom: 4 }
const imageRefreshInterval = 10 * 60 * 1000
const camera = ref<Camera>({ ...national })
const scale = ref(national.zoom)
const summary = ref<MapData>()
const nearby = ref<ShopPoint[]>([])
const filter = ref<Blogger>()
const creators = ref<Blogger[]>([])
const creatorLoading = ref(false)
const creatorError = ref(false)
const recommended = ref<Shop[]>([])
const recommendationCity = ref('')
const location = ref({ city: '', cityCode: '' })
const showLocation = ref(false)
const canOperate = ref(false)
const error = ref('')
const selected = ref<ShopPoint[]>([])
const padding = headerPadding()
const capsule = wx.getMenuButtonBoundingClientRect()
const headerRight = Math.max(96, wx.getWindowInfo().windowWidth - capsule.left + 8)
let viewport: Bounds | undefined
let viewportMoving = false
let mapRequest = 0
let pendingMap = ''
let loadedOverview = ''
let loadedShops = ''
let shopCoverage: { bounds: Bounds; bloggerId?: string } | undefined
let shopsLoadedAt = 0
let creatorRequest = 0
let recommendationRequest = 0
let pendingRecommendations: string | undefined
let loadedRecommendations: string | undefined
let recommendationsLoadedAt = 0
let locationRequest = 0
let pageActive = true
let lastPublicRevision = publicRevision()
let lastBloggerRevision = sectionRevision('bloggers')
let viewportTimer: ReturnType<typeof setTimeout> | undefined
const pinIds = new Map<string, number>()

function publicRevision() { return sectionRevision('shops') + sectionRevision('videos') + sectionRevision('bloggers') }
function needsImageRefresh(loadedAt: number) { return Date.now() - loadedAt >= imageRefreshInterval }

function pinId(key: string) {
  const id = pinIds.get(key) ?? pinIds.size + 1
  pinIds.set(key, id)
  return id
}

const cityMarkers = computed(() => new Map((summary.value?.cities || []).map((city) => [pinId('city:' + (city.cityCode || city.name)), city])))
const locationGroups = computed(() => {
  const cells = new Map<number, ShopPoint[]>()
  for (const shop of nearby.value) {
    const id = pinId('shop:' + shop.lat.toFixed(5) + ',' + shop.lng.toFixed(5))
    const group = cells.get(id) || []
    group.push(shop)
    cells.set(id, group)
  }
  return cells
})

const cityLayer = computed(() => scale.value < 9)
const pins = computed<Pin[]>(() => cityLayer.value
  ? [...cityMarkers.value].map(([id, city]) => ({ ...city, id, title: city.name + ' ' + city.count, city: true }))
  : [...locationGroups.value].map(([id, group]) => {
    const shop = group[0]
    const cardShop = group.find(({ photo, photoFileId }) => photo || photoFileId) ?? shop
    return {
      id, lat: shop.lat, lng: shop.lng,
      card: { name: cardShop.name, address: cardShop.address, photo: cardShop.photo, photoFileId: cardShop.photoFileId },
      title: group.length === 1 ? shop.name : group.length + ' 家门店',
      selected: selected.value.some(({ id }) => group.some((shop) => shop.id === id)),
    }
  }))

function bufferedBounds(bounds: Bounds): Bounds {
  const latitude = (bounds.north - bounds.south) / 4
  const longitude = Math.max(0, bounds.east - bounds.west) / 4
  return {
    north: Math.min(90, bounds.north + latitude), south: Math.max(-90, bounds.south - latitude),
    west: Math.max(-180, bounds.west - longitude), east: Math.min(180, bounds.east + longitude),
  }
}

function containsViewport(coverage: Bounds, bounds: Bounds) {
  return bounds.west < bounds.east && coverage.west <= bounds.west && coverage.east >= bounds.east &&
    coverage.south <= bounds.south && coverage.north >= bounds.north
}

function mapQuery() {
  if (viewportMoving) return undefined
  const bloggerId = filter.value?.id
  if (scale.value < 9) return { key: 'cities:' + (bloggerId || ''), layer: 'cities', bloggerId }
  if (!viewport) return undefined
  const { north, south, west, east } = viewport
  const key = ['shops', bloggerId || '', ...[north, south, west, east].map((value) => value.toFixed(5))].join(':')
  return { key, layer: 'shops', bounds: viewport, bloggerId }
}

async function fetchMapShops(bounds: Bounds, bloggerId: string | undefined, isCurrent: () => boolean, limit = 180) {
  const shops = new Map<string, ShopPoint>()
  let cursor: number | null | undefined = 0
  while (cursor != null && shops.size < limit && isCurrent()) {
    const page: MapData = await api('getMap', { layer: 'shops', bounds, bloggerId, cursor })
    for (const shop of page.shops) shops.set(shop.id, shop)
    cursor = page.next
  }
  return { shops, complete: cursor == null }
}

async function loadMap() {
  const query = mapQuery()
  if (!query) return
  const { key, layer, bounds, bloggerId } = query
  if (pendingMap === key || (layer === 'cities' ? loadedOverview === key : loadedShops === key && !needsImageRefresh(shopsLoadedAt))) return
  if (bounds && shopCoverage && shopCoverage.bloggerId === bloggerId && !needsImageRefresh(shopsLoadedAt) && containsViewport(shopCoverage.bounds, bounds)) return
  const request = ++mapRequest
  const isCurrent = () => request === mapRequest && mapQuery()?.key === key
  pendingMap = key
  error.value = ''
  try {
    if (layer === 'cities') {
      const result = await api<MapData>('getMap', { layer, bloggerId })
      if (!isCurrent()) return
      summary.value = result
      loadedOverview = key
      return
    }
    if (!bounds) return
    const coverage = bufferedBounds(bounds)
    const buffered = scale.value >= 12 ? await fetchMapShops(coverage, bloggerId, isCurrent, 60) : undefined
    if (!isCurrent()) return
    const result = buffered?.complete ? buffered : await fetchMapShops(bounds, bloggerId, isCurrent)
    if (!isCurrent()) return
    shopCoverage = result.complete ? { bounds: buffered?.complete ? coverage : bounds, bloggerId } : undefined
    nearby.value = [...result.shops.values()]
    selected.value = selected.value.map((shop) => result.shops.get(shop.id)).filter((shop): shop is ShopPoint => Boolean(shop))
    loadedShops = key
    shopsLoadedAt = Date.now()
  } catch (failure) {
    if (isCurrent()) error.value = errorMessage(failure)
  } finally {
    if (request === mapRequest) pendingMap = ''
  }
}

function resetMapRequest() {
  ++mapRequest
  pendingMap = ''
  if (viewportTimer) clearTimeout(viewportTimer)
}

function refreshMap() {
  resetMapRequest()
  loadedOverview = ''
  loadedShops = ''
  shopCoverage = undefined
  return loadMap()
}

function regionChanged(zoom: number, bounds: Bounds) {
  const previous = mapQuery()?.key
  viewportMoving = false
  scale.value = zoom
  viewport = bounds
  const visibleSelection = selected.value.filter((shop) => shop.lat >= bounds.south && shop.lat <= bounds.north && shop.lng >= bounds.west && shop.lng <= bounds.east)
  if (visibleSelection.length !== selected.value.length) selected.value = visibleSelection
  const current = mapQuery()?.key
  if (previous === current) return
  error.value = ''
  if (pendingMap && pendingMap !== current) resetMapRequest()
  if (viewportTimer) clearTimeout(viewportTimer)
  if (current) viewportTimer = setTimeout(() => { void loadMap() }, 240)
}

function regionStarted() {
  resetMapRequest()
  viewportMoving = true
}

function move(view: Camera, shops: ShopPoint[] = []) {
  regionStarted()
  camera.value = { ...view }
  error.value = ''
  selected.value = shops
}

function openCity(city: CityPoint) { move({ lat: city.lat, lng: city.lng, zoom: 13 }) }
function pick(id: number) {
  if (scale.value < 9) {
    const city = cityMarkers.value.get(id)
    if (city) openCity(city)
  } else {
    const group = locationGroups.value.get(id)
    if (group?.length) {
      const { lat, lng } = group[0]
      move({ lat, lng, zoom: Math.max(scale.value, 16) }, group)
    }
  }
}
function openShop(shop: Shop) { wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(shop.id) }) }
function openSearch() { wx.navigateTo({ url: '/pages/search/index' }) }
function openBloggers() { wx.navigateTo({ url: '/pages/bloggers/index' }) }
function openProfile() { wx.navigateTo({ url: '/pages/profile/index' }) }
function openOperations() { if (canOperate.value) wx.navigateTo({ url: '/pages/ops/index' }) }
function setBlogger(blogger: Blogger) { filter.value = blogger; summary.value = undefined; loadedOverview = ''; move(national) }
function toggleCreator(blogger: Blogger) {
  if (filter.value?.id === blogger.id) wx.navigateTo({ url: '/pages/blogger/index?id=' + encodeURIComponent(blogger.id) })
  else setBlogger(blogger)
}
function clearBlogger() { filter.value = undefined; summary.value = undefined; loadedOverview = ''; move(national) }

function showHomeCreators() {
  creators.value = applyLocalBloggerOrder(getBloggerDirectory().bloggers).slice(0, HOME_BLOGGER_COUNT)
}

async function loadCreators() {
  if (creatorLoading.value) return
  const request = ++creatorRequest
  creatorLoading.value = true
  creatorError.value = false
  try {
    await loadBloggerDirectory()
    if (request === creatorRequest) showHomeCreators()
  } catch { if (request === creatorRequest) creatorError.value = true }
  finally { if (request === creatorRequest) creatorLoading.value = false }
}

async function loadRecommendations(force = false) {
  const city = location.value
  const key = city.cityCode || city.city
  if (!force && (pendingRecommendations === key || (loadedRecommendations === key && !needsImageRefresh(recommendationsLoadedAt)))) return
  const request = ++recommendationRequest
  pendingRecommendations = key
  try {
    const result = await api<{ city: string; shops: Shop[] }>('recommendations', city)
    if (request !== recommendationRequest) return
    recommendationCity.value = result.city
    recommended.value = result.shops
    loadedRecommendations = key
    recommendationsLoadedAt = Date.now()
  } catch { /* Preserve the last successful results. */ }
  finally { if (request === recommendationRequest) pendingRecommendations = undefined }
}

function locate(recenter = true) {
  const request = ++locationRequest
  wx.getLocation({ type: 'gcj02', success: async ({ latitude, longitude }) => {
    if (request !== locationRequest) return
    showLocation.value = true
    if (recenter) move({ lat: latitude, lng: longitude, zoom: 14 })
    try {
      const city = await api<typeof location.value>('locateCity', { lat: latitude, lng: longitude })
      if (request === locationRequest) location.value = city
    }
    catch { /* The map can still show the current position. */ }
    if (request === locationRequest) void loadRecommendations()
  }, fail(failure) {
    if (request !== locationRequest) return
    showLocation.value = false
    if (!recenter || (!recommendationsLoadedAt && pendingRecommendations === undefined)) void loadRecommendations()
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

async function loadAccess() {
  try { canOperate.value = (await api<{ allowed: boolean }>('adminAccess')).allowed }
  catch { canOperate.value = false }
}

onLoad((query) => {
  uni.$on('select-blogger', setBlogger)
  if (query?.bloggerId && query.bloggerName) filter.value = { id: query.bloggerId, name: query.bloggerName, platform: '' }
  void loadMap()
  void loadCreators()
  void loadAccess()
  wx.getSetting({
    success: ({ authSetting }) => {
      if (!pageActive || locationRequest) return
      if (authSetting['scope.userLocation']) locate(false)
      else void loadRecommendations()
    },
    fail: () => { if (pageActive && !locationRequest) void loadRecommendations() },
  })
})
onShow(() => {
  void loadMyProfile(imageRefreshInterval).catch(() => { /* The profile button keeps its default icon. */ })
  showHomeCreators()
  const revision = publicRevision()
  const bloggerRevision = sectionRevision('bloggers')
  const { loadedAt: creatorsLoadedAt } = getBloggerDirectory()
  if (revision !== lastPublicRevision) {
    lastPublicRevision = revision
    void refreshMap()
    void loadRecommendations(true)
  } else {
    if (scale.value >= 9 && shopsLoadedAt && needsImageRefresh(shopsLoadedAt)) void loadMap()
    if (recommendationsLoadedAt && needsImageRefresh(recommendationsLoadedAt)) void loadRecommendations()
  }
  if (bloggerRevision !== lastBloggerRevision || (creatorsLoadedAt && needsImageRefresh(creatorsLoadedAt))) {
    lastBloggerRevision = bloggerRevision
    void loadCreators()
  }
})
onUnload(() => {
  pageActive = false
  resetMapRequest()
  ++creatorRequest
  ++recommendationRequest
  ++locationRequest
  uni.$off('select-blogger', setBlogger)
})
</script>

<template>
  <view class="explore-screen" :style="{ paddingTop: padding }">
    <view class="explore-header">
      <view class="headline" :style="{ paddingRight: headerRight + 'px' }">
        <button class="wordmark" @click="openOperations"><image class="brand-pin" src="/static/map2-fill.png" />饭小探</button>
        <button class="profile-icon" aria-label="用户中心" @click="openProfile">
          <UserAvatar :src="myProfile?.avatar" size="header" />
        </button>
      </view>
      <up-search placeholder="搜索店名或博主" disabled :show-action="false" height="74rpx" shape="square"
        bg-color="#fffefa" border-color="#dde3d8" search-icon-color="#55705f" @click="openSearch" />
      <view v-if="filter" class="filter"><up-tag :text="filter.name" size="mini" shape="circle" type="primary" closable
        bg-color="#164b39" border-color="#164b39" color="#fff" close-color="#164b39" @click="clearBlogger" @close="clearBlogger" /></view>
    </view>
    <view class="map-frame">
      <MapSurface :camera="camera" :pins="pins" :min-zoom="national.zoom" :show-national="scale >= 9" :show-location="showLocation"
        @pick="pick" @region-start="regionStarted" @region="regionChanged" @national="move(national)" @locate="locate()" />
      <cover-view v-if="error" class="map-error" @click="refreshMap()">{{ error }} · 重试</cover-view>
    </view>
    <view v-if="selected.length" class="selected-shops">
      <up-cell v-for="(shop, index) in selected" :key="shop.id" :title="shop.name" :label="shop.bloggers.map(({ name }) => name).join('、')"
        :border="index < selected.length - 1" is-link @click="openShop(shop)">
        <template v-if="shop.photo" #icon><up-image :src="shop.photo" mode="aspectFill" width="80rpx" height="68rpx" radius="10rpx" /></template>
      </up-cell>
    </view>
    <scroll-view v-if="summary?.cities.length" class="cities" scroll-x :show-scrollbar="false">
      <button v-for="city in summary.cities" :key="city.cityCode || city.name" class="city-chip" @click="openCity(city)">{{ city.name }} {{ city.count }}</button>
    </scroll-view>

    <view class="creators-panel">
      <view class="creators-heading">
        <text class="panel-title">探店博主</text>
        <button class="creators-more" @click="openBloggers">
          查看全部<up-icon name="arrow-right" size="10" color="#2f5e4c" />
        </button>
      </view>
      <view v-if="creatorLoading && !creators.length" class="creators-grid" aria-label="正在加载探店博主">
        <view v-for="slot in HOME_BLOGGER_COUNT" :key="slot" class="creator">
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
        <button v-if="creatorError" class="quiet-link" @click="loadCreators">加载失败，点此重试</button><text v-else>暂无已收录博主</text>
      </view>
    </view>

    <view class="recommend-panel">
      <text class="panel-title">{{ recommendationCity ? recommendationCity + '探店上新' : '店铺推荐' }}</text>
      <view class="recommend-grid">
        <button v-for="shop in recommended" :key="shop.id" class="recommend-card" @click="openShop(shop)">
          <up-image :src="shop.photo || ''" mode="aspectFill" width="100%" height="200rpx" lazy-load />
          <view class="recommend-caption"><text class="result-title">{{ shop.name }}</text><text class="micro">{{ shop.city }}{{ shop.category ? ' · ' + shop.category : '' }}</text></view>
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
.profile-icon { display: flex; align-items: center; justify-content: center; width: 62rpx; height: 62rpx; flex: none; padding: 0; border-radius: 50%; background: transparent; }
.filter { display: inline-flex; margin: 12rpx 10rpx 0 0; }
.map-frame { position: relative; height: 53vh; min-height: 520rpx; background: #dfe7d7; }
.map-error { position: absolute; top: 12rpx; left: 20rpx; right: 20rpx; padding: 14rpx; border-radius: 12rpx; background-color: #fff1e8; color: #742d19; font-size: 24rpx; }
.cities { white-space: nowrap; padding: 13rpx 24rpx 2rpx; box-sizing: border-box; }
.city-chip { display: none; margin-right: 10rpx; border-radius: 99rpx; background: var(--green-soft); color: var(--green); padding: 4rpx 14rpx; font-size: 22rpx; }
.empty-map { padding: 14rpx 26rpx; color: var(--muted); font-size: 24rpx; }
.selected-shops { max-height: 250rpx; overflow-y: auto; margin: 12rpx 23rpx 0; border: 1px solid var(--line); border-radius: 17rpx; background: var(--surface); }
.creators-panel, .recommend-panel { margin: 20rpx 24rpx 0; }
.panel-title { display: block; font-size: 34rpx; font-weight: 780; margin: 0 0 14rpx 2rpx; line-height: 1.25; }
.creators-heading { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8rpx; }
.creators-heading .panel-title { margin-bottom: 0; }
.creators-more { display: inline-flex; align-items: center; gap: 6rpx; min-height: 58rpx; padding: 0 4rpx 0 18rpx; background: transparent; color: var(--green); font-size: 24rpx; line-height: 1.25; }
.creators-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8rpx 10rpx; }
.creator { display: flex; align-items: center; flex-direction: column; justify-content: center; width: 100%; height: 138rpx; padding: 5rpx 3rpx; background: transparent; line-height: 1.25; color: var(--muted); font-size: 22rpx; }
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
.recommend-caption { padding: 14rpx; }
.recommend-card text { display: block; }
.result-title { font-size: 27rpx; font-weight: 750; color: var(--ink); }
.empty-recommendations { display: block; padding: 8rpx 0 35rpx; text-align: center; }
</style>
