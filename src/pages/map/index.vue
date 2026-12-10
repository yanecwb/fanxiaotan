<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import type { Blogger, Bounds, CityOutline, CityPoint, MapData, Shop, ShopCategory, ShopPoint } from '../../../shared/domain'
import type { CameraRequest } from '../../../shared/map-layout'
import { shopDetailZoom } from '../../../shared/map-layout'
import AppTabBar from '../../components/AppTabBar.vue'
import CardSkeleton from '../../components/CardSkeleton.vue'
import CardWaterfall from '../../components/CardWaterfall.vue'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
import EmptyState from '../../components/EmptyState.vue'
import HomeShopSearchResults from '../../components/HomeShopSearchResults.vue'
import RefreshStatus from '../../components/RefreshStatus.vue'
import MapSurface, { type Pin } from '../../components/MapSurface.vue'
import ProfilePanel from '../../components/ProfilePanel.vue'
import ShopCard from '../../components/ShopCard.vue'
import ShopCategorySheet from '../../components/ShopCategorySheet.vue'
import { hasAdminAccess, loadAdminAccess } from '../../lib/admin-access'
import { api, errorMessage } from '../../lib/api'
import { getBloggerDirectory, getHomeBloggers, HOME_BLOGGER_COUNT, loadBloggerDirectory } from '../../lib/blogger-directory'
import { publicCatalogRevision, sectionRevision } from '../../lib/content-revisions'
import { appTabBarHeight, compactProfileHeader, exploreHeaderHeight, exploreHeaderLayout as headerLayout } from '../../lib/layout'
import { loadCityOverview } from '../../lib/map-overview'
import { userPosition } from '../../lib/user-location'
import { retainSignedImageUrl } from '../../lib/image-source'

const fontLoaded = ref(false)
const national = { lat: 34, lng: 110, zoom: 4 }
const shopPinFocusZoom = 16
const imageRefreshInterval = 10 * 60 * 1000
const maxSelectedBloggers = 3
const camera = ref<CameraRequest>({ ...national })
const scale = ref(national.zoom)
const cityFocus = shallowRef<{ city: CityPoint; outline: CityOutline | null }>()
const cityOutlines = new Map<string, CityOutline>()
const cityOutlineLoading = ref(false)
let cameraIntent = 0
const summary = shallowRef<MapData>()
const nearby = shallowRef<ShopPoint[]>([])
const selectedBloggers = ref<Blogger[]>([])
const selectedCategory = shallowRef<ShopCategory>()
const categoryPickerOpen = ref(false)
const bloggerIds = computed(() => selectedBloggers.value.map(({ id }) => id).sort())
const mapFilter = computed(() => ({
  ...(bloggerIds.value.length > 1 ? { bloggerIds: bloggerIds.value } : { bloggerId: bloggerIds.value[0] }),
  city: cityFocus.value?.city.name,
  cityCode: cityFocus.value?.city.cityCode,
  categoryId: selectedCategory.value?.id,
}))
const creators = shallowRef<Blogger[]>([])
const homeCreators = computed(() => {
  const extra = selectedBloggers.value.filter(({ id }) => !creators.value.some((blogger) => blogger.id === id))
  if (!extra.length) return creators.value
  const overflow = Math.max(0, creators.value.length + extra.length - HOME_BLOGGER_COUNT)
  const replaced = creators.value.filter(({ id }) => !bloggerIds.value.includes(id)).reverse().slice(0, overflow)
  return [...creators.value.filter((blogger) => !replaced.includes(blogger)), ...extra]
})
const creatorState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const recommended = shallowRef<Shop[]>([])
const recommendationCity = ref('')
const recommendationState = ref<'loading' | 'ready' | 'error'>('loading')
const recommendationsRefreshing = ref(false)
const location = ref({ city: '', cityCode: '' })
const error = ref('')
const selectedPinId = ref<number>()
const searchKeyword = ref('')
const submittedSearch = ref('')
const mapSize = shallowRef(mapWindowSize())
const activeTab = ref<0 | 1>(0)
const profileOpened = ref(false)
let viewport: Bounds | undefined
let viewportMoving = false
let mapRequest = 0
const pendingMap = ref('')
const emptyCategory = computed(() => !!selectedCategory.value && !pendingMap.value && !error.value &&
  (cityLayer.value ? summary.value?.cities.length === 0 : shopsLoadedAt > 0 && nearby.value.length === 0))
const showMapLoading = ref(false)
type CachedShops = { shops: ShopPoint[]; bounds: Bounds; complete: boolean; filterKey: string; loadedAt: number }
const overviewCache = new Map<string, { data: MapData; loadedAt: number }>()
const shopCache = new Map<string, CachedShops>()
let shopsLoadedAt = 0
let creatorRequest = 0
let recommendationRequest = 0
let pendingRecommendations: string | undefined
let loadedRecommendations: string | undefined
let recommendationsLoadedAt = 0
let locationRequest = 0
let locationPending = false
let locationSettingsPending = false
const mapLocationIntent = ref<number>()
const locatingFromMap = computed(() => mapLocationIntent.value !== undefined)
let openingOperations = false
let pageActive = true
let lastPublicRevision = publicCatalogRevision()
let lastBloggerRevision = sectionRevision('bloggers')
let viewportTimer: ReturnType<typeof setTimeout> | undefined
let windowLayoutTimers: ReturnType<typeof setTimeout>[] = []
const pinIds = new Map<string, number>()

function mapWindowSize(window = wx.getWindowInfo()) {
  const { windowWidth, windowHeight, statusBarHeight = 20 } = window
  const tabBarHeight = appTabBarHeight(window)
  const headerHeight = exploreHeaderHeight(window)
  const availableHeight = windowHeight - headerHeight - tabBarHeight
  return {
    width: windowWidth,
    height: Math.max(availableHeight * 0.75, windowWidth * 520 / 750),
    headerHeight,
    statusBarHeight,
    tabBarHeight,
    compactProfile: compactProfileHeader(window, tabBarHeight),
  }
}

function resizeMap(expected?: WechatMiniprogram.Size) {
  const window = wx.getWindowInfo()
  if (!(window.windowWidth > 0 && window.windowHeight > 0)) return
  if (expected && (Math.abs(window.windowWidth - expected.windowWidth) > 1 || Math.abs(window.windowHeight - expected.windowHeight) > 1)) return
  const next = mapWindowSize(window)
  if (Object.entries(next).some(([key, value]) => value !== mapSize.value[key as keyof typeof next])) mapSize.value = next
}

function cancelWindowLayout() {
  windowLayoutTimers.forEach((timer) => clearTimeout(timer))
  windowLayoutTimers = []
}

function syncWindowLayout(event?: WechatMiniprogram.OnWindowResizeListenerResult) {
  cancelWindowLayout()
  resizeMap(event?.size)
  // Android can report the resized window before its safe area settles.
  windowLayoutTimers = [
    setTimeout(() => resizeMap(event?.size), 100),
    setTimeout(() => resizeMap(), 350),
  ]
}

function selectTab(index: 0 | 1) {
  if (index === activeTab.value) return
  if (index === 1) profileOpened.value = true
  activeTab.value = index
}

watch(() => Boolean(pendingMap.value || cityOutlineLoading.value), (loading, _previous, onCleanup) => {
  if (!loading) {
    showMapLoading.value = false
    return
  }
  const delay = setTimeout(() => { showMapLoading.value = true }, 220)
  onCleanup(() => clearTimeout(delay))
})

function needsImageRefresh(loadedAt: number) { return Date.now() - loadedAt >= imageRefreshInterval }

function rememberMapResult<T>(cache: Map<string, T>, key: string, value: T) {
  cache.delete(key)
  if (cache.size >= 6) cache.delete(cache.keys().next().value!)
  cache.set(key, value)
}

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

const cityLayer = computed(() => scale.value < shopDetailZoom && !cityFocus.value)
const pins = computed<Pin[]>(() => cityLayer.value
  ? [...cityMarkers.value].map(([id, city]) => ({
    ...city, id, title: `${city.name.replace(/市$/, '')} ${city.count}`, city: true,
  }))
  : [...locationGroups.value].map(([id, group]) => {
    const shop = group[0]
    const cardShop = group.find(({ photo, photoFileId }) => photo || photoFileId) ?? shop
    return {
      id, lat: shop.lat, lng: shop.lng,
      card: { name: cardShop.name, address: cardShop.address, photo: cardShop.photo, photoFileId: cardShop.photoFileId, shopCount: group.length },
      title: group.length === 1 ? shop.name : group.length + ' 家店铺',
      selected: selectedPinId.value === id,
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

function intersectViewport(a: Bounds, b: Bounds) {
  return a.west < b.east && a.east > b.west && a.south < b.north && a.north > b.south
}

function mapQuery() {
  if (viewportMoving) return undefined
  const filterKey = JSON.stringify([bloggerIds.value, cityFocus.value?.city.cityCode || cityFocus.value?.city.name, selectedCategory.value?.id])
  const filter = mapFilter.value
  if (cityLayer.value) return { key: 'cities:' + filterKey, layer: 'cities', filter, filterKey }
  if (!viewport) return undefined
  const { north, south, west, east } = viewport
  const key = ['shops', filterKey, ...[north, south, west, east].map((value) => value.toFixed(5))].join(':')
  return { key, layer: 'shops', bounds: viewport, filter, filterKey }
}

async function requestMap(layer: 'cities' | 'shops', filter: typeof mapFilter.value, bounds?: Bounds, cursor?: number) {
  if (layer === 'cities' && !('bloggerIds' in filter) && !filter.bloggerId && !filter.categoryId) return loadCityOverview()
  const result = await api<MapData>('getMap', { layer, ...filter, bounds, cursor, compact: layer === 'shops' })
  if ('bloggerIds' in filter && JSON.stringify(result.appliedBloggerIds) !== JSON.stringify(filter.bloggerIds)) {
    throw new Error('多博主筛选暂不可用')
  }
  if (filter.categoryId && result.appliedCategoryId !== filter.categoryId) throw new Error('店铺分类筛选暂不可用')
  return result
}

async function fetchMapShops(bounds: Bounds, filter: typeof mapFilter.value, isCurrent: () => boolean, limit = 180) {
  const shops = new Map<string, ShopPoint>()
  let cursor: number | null | undefined = 0
  while (cursor != null && shops.size < limit && isCurrent()) {
    const page = await requestMap('shops', filter, bounds, cursor)
    for (const shop of page.shops) shops.set(shop.id, shop)
    cursor = page.next
  }
  return { shops, complete: cursor == null }
}

function showMapShops(result: CachedShops) {
  nearby.value = result.shops
  shopsLoadedAt = result.loadedAt
  if (selectedPinId.value !== undefined && !locationGroups.value.has(selectedPinId.value)) selectedPinId.value = undefined
}

async function loadMap() {
  const query = mapQuery()
  if (!query) return
  const { key, layer, bounds, filter, filterKey } = query
  if (pendingMap.value === key) return
  let denseArea = false
  if (layer === 'cities') {
    const cached = overviewCache.get(key)
    if (cached && !needsImageRefresh(cached.loadedAt)) { summary.value = cached.data; return }
  } else if (bounds) {
    for (const [entryKey, entry] of [...shopCache].reverse()) {
      if (entry.filterKey !== filterKey || needsImageRefresh(entry.loadedAt)) continue
      if (entryKey === key || (entry.complete && containsViewport(entry.bounds, bounds))) {
        showMapShops(entry)
        return
      }
      denseArea ||= entry.shops.length >= 60 && intersectViewport(entry.bounds, bounds)
    }
  }
  const request = ++mapRequest
  const isCurrent = () => request === mapRequest && mapQuery()?.key === key
  pendingMap.value = key
  error.value = ''
  try {
    if (layer === 'cities') {
      const result = await requestMap(layer, filter)
      if (!isCurrent()) return
      rememberMapResult(overviewCache, key, { data: result, loadedAt: Date.now() })
      summary.value = result
      return
    }
    if (!bounds) return
    const coverage = bufferedBounds(bounds)
    const buffered = scale.value >= 12 && !denseArea ? await fetchMapShops(coverage, filter, isCurrent, 60) : undefined
    if (!isCurrent()) return
    const result = buffered?.complete ? buffered : await fetchMapShops(bounds, filter, isCurrent)
    if (!isCurrent()) return
    const cached = { shops: [...result.shops.values()], bounds: buffered?.complete ? coverage : bounds,
      complete: result.complete, filterKey, loadedAt: Date.now(),
    }
    rememberMapResult(shopCache, key, cached)
    showMapShops(cached)
  } catch (failure) {
    if (isCurrent()) error.value = errorMessage(failure)
  } finally {
    if (request === mapRequest) pendingMap.value = ''
  }
}

function resetMapRequest() {
  ++mapRequest
  pendingMap.value = ''
  if (viewportTimer) clearTimeout(viewportTimer)
}

function refreshMap() {
  resetMapRequest()
  overviewCache.clear()
  shopCache.clear()
  return loadMap()
}

function regionChanged(zoom?: number, bounds?: Bounds) {
  const previous = mapQuery()?.key
  viewportMoving = false
  if (zoom === undefined || !bounds) {
    selectedPinId.value = undefined
    return
  }
  const zoomingOut = zoom < scale.value
  scale.value = zoom
  viewport = bounds
  if (zoomingOut && zoom < shopDetailZoom) {
    cityFocus.value = undefined
  }
  if (selectedPinId.value !== undefined) {
    const shop = locationGroups.value.get(selectedPinId.value)?.[0]
    if (cityLayer.value || !shop || shop.lat < bounds.south || shop.lat > bounds.north || shop.lng < bounds.west || shop.lng > bounds.east) {
      selectedPinId.value = undefined
    }
  }
  const current = mapQuery()?.key
  if (previous === current) return
  error.value = ''
  if (pendingMap.value && pendingMap.value !== current) resetMapRequest()
  if (viewportTimer) clearTimeout(viewportTimer)
  if (current) viewportTimer = setTimeout(() => { void loadMap() }, 240)
}

function invalidateCameraIntent() {
  ++cameraIntent
  cityOutlineLoading.value = false
  mapLocationIntent.value = undefined
  return cameraIntent
}

function regionStarted() {
  invalidateCameraIntent()
  resetMapRequest()
  viewportMoving = true
}

function move(view: CameraRequest, pinId?: number) {
  regionStarted()
  camera.value = { ...view }
  error.value = ''
  selectedPinId.value = pinId
}

async function openCity(city: CityPoint) {
  const request = invalidateCameraIntent()
  const key = city.cityCode || city.name
  let outline = cityOutlines.get(key) || null
  cityOutlineLoading.value = !outline
  if (!outline) {
    try {
      outline = await api<CityOutline | null>('getCityOutline', { cityCode: city.cityCode, name: city.name })
      if (outline) cityOutlines.set(key, outline)
    } catch { /* The known shop coordinates still provide a useful viewport. */ }
  }
  if (!pageActive || request !== cameraIntent) return
  const shops = city.shopBounds || { north: city.lat, south: city.lat, east: city.lng, west: city.lng }
  const area = outline?.bounds
  const fit = area ? {
    north: Math.max(area.north, shops.north), south: Math.min(area.south, shops.south),
    east: Math.max(area.east, shops.east), west: Math.min(area.west, shops.west),
  } : shops
  cityFocus.value = { city, outline }
  nearby.value = []
  move({ lat: city.lat, lng: city.lng, zoom: 13, fit })
}

function returnToNational() {
  cityFocus.value = undefined
  move(national)
}

function pickCityMarker(id: number) {
  if (!cityLayer.value) return
  const city = cityMarkers.value.get(id)
  if (city) void openCity(city)
}
function focusStorePin(id: number) {
  if (cityLayer.value || selectedPinId.value === id) return
  const shop = locationGroups.value.get(id)?.[0]
  if (!shop) return
  move({ lat: shop.lat, lng: shop.lng, zoom: shopPinFocusZoom, focusShop: true }, id)
}
function pickStoreCard(id: number) {
  if (cityLayer.value) return
  const group = locationGroups.value.get(id)
  if (group?.length) openShopsAtPin(group)
}
function openShop(shop: Shop) { wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(shop.id) }) }
function openShopsAtPin(shops: ShopPoint[], start = 0) {
  if (shops.length === 1) { openShop(shops[0]); return }
  const remaining = shops.length - start
  const page = shops.slice(start, start + (remaining > 6 ? 5 : 6))
  const itemList = page.map(({ name }) => name)
  if (remaining > page.length) itemList.push('查看更多店铺')
  wx.showActionSheet({
    itemList,
    success: ({ tapIndex }) => {
      if (tapIndex === page.length) openShopsAtPin(shops, start + page.length)
      else if (page[tapIndex]) openShop(page[tapIndex])
    },
  })
}
function openSearch() {
  submittedSearch.value = searchKeyword.value.trim()
  if (submittedSearch.value) wx.hideKeyboard()
}
function selectCategory(category: ShopCategory | null) {
  categoryPickerOpen.value = false
  if (selectedCategory.value?.id === category?.id) return
  invalidateCameraIntent()
  resetMapRequest()
  selectedCategory.value = category || undefined
  selectedPinId.value = undefined
  summary.value = undefined
  nearby.value = []
  shopsLoadedAt = 0
  error.value = ''
  void loadMap()
}
watch(searchKeyword, (value) => {
  if (value.trim() !== submittedSearch.value) submittedSearch.value = ''
})
function openBloggers() { wx.navigateTo({ url: '/pages/bloggers/index' }) }
async function openOperations() {
  if (openingOperations) return
  openingOperations = true
  try {
    if (await loadAdminAccess() && pageActive) await wx.navigateTo({ url: '/pages/ops/index' })
  } catch (failure) { wx.showToast({ title: errorMessage(failure), icon: 'none' }) }
  finally { openingOperations = false }
}
function applyBloggerSelection(next: Blogger[]) {
  invalidateCameraIntent()
  resetMapRequest()
  selectedBloggers.value = next
  summary.value = undefined
  nearby.value = []
  selectedPinId.value = undefined
  void loadMap()
}

function addBlogger(blogger: Blogger) {
  if (bloggerIds.value.includes(blogger.id)) return
  if (selectedBloggers.value.length >= maxSelectedBloggers) {
    wx.showToast({ title: '最多可选 3 位博主', icon: 'none' })
    return
  }
  applyBloggerSelection([...selectedBloggers.value, blogger])
}

function openCreatorProfile(id: string) { wx.navigateTo({ url: '/pages/blogger/index?id=' + encodeURIComponent(id) }) }

function removeBlogger(id: string) { applyBloggerSelection(selectedBloggers.value.filter((blogger) => blogger.id !== id)) }

function showHomeCreators() {
  creators.value = getHomeBloggers()
}

async function loadCreators() {
  if (creatorState.value === 'loading') return
  const request = ++creatorRequest
  creatorState.value = 'loading'
  try {
    await loadBloggerDirectory()
    if (request !== creatorRequest) return
    showHomeCreators()
    creatorState.value = 'ready'
  } catch { if (request === creatorRequest) creatorState.value = 'error' }
}

async function loadRecommendations(force = false) {
  const city = location.value
  const key = city.cityCode || city.city
  if (!force && (pendingRecommendations === key || (loadedRecommendations === key && !needsImageRefresh(recommendationsLoadedAt)))) return
  const request = ++recommendationRequest
  recommendationsRefreshing.value = true
  pendingRecommendations = key
  if (loadedRecommendations !== key) recommendationState.value = 'loading'
  try {
    const result = await api<{ city: string; shops: Shop[] }>('recommendations', city)
    if (request !== recommendationRequest) return
    recommendationCity.value = result.city
    const previous = new Map(recommended.value.map((shop) => [shop.id, shop]))
    recommended.value = result.shops.map((shop) => ({ ...shop, photo: retainSignedImageUrl(shop.photo, previous.get(shop.id)?.photo) }))
    loadedRecommendations = key
    recommendationsLoadedAt = Date.now()
    recommendationState.value = 'ready'
  } catch {
    if (request === recommendationRequest) recommendationState.value = recommendationsLoadedAt ? 'ready' : 'error'
  }
  finally {
    if (request === recommendationRequest) {
      pendingRecommendations = undefined
      recommendationsRefreshing.value = false
    }
  }
}

function useNationalRecommendations() {
  userPosition.value = null
  location.value = { city: '', cityCode: '' }
  void loadRecommendations()
}

function finishMapLocation() {
  const recenter = mapLocationIntent.value === cameraIntent
  mapLocationIntent.value = undefined
  return recenter
}

function locate() {
  if (!pageActive || locationPending) return
  locationPending = true
  const request = ++locationRequest
  wx.getLocation({ type: 'gcj02', success: async ({ latitude, longitude }) => {
    if (request !== locationRequest) return
    locationPending = false
    userPosition.value = { lat: latitude, lng: longitude }
    if (finishMapLocation()) {
      cityFocus.value = undefined
      move({ lat: latitude, lng: longitude, zoom: 14 })
    }
    try {
      const city = await api<typeof location.value>('locateCity', { lat: latitude, lng: longitude })
      if (request === locationRequest) location.value = city
    }
    catch { /* The map can still show the current position. */ }
    if (request === locationRequest) void loadRecommendations()
  }, fail(failure) {
    if (request !== locationRequest) return
    locationPending = false
    useNationalRecommendations()
    if (!finishMapLocation()) return
    const { errno, errMsg } = failure as { errno?: number; errMsg: string }
    if (errno === 112 || errMsg.includes('api scope is not declared in the privacy agreement')) {
      wx.showModal({
        title: '定位暂不可用',
        content: hasAdminAccess()
          ? '请在微信公众平台的「用户隐私保护指引」中添加「位置信息」，生效后再试。'
          : '小程序的定位声明暂未生效，你仍可在地图上查看店铺。',
        showCancel: false,
      })
      return
    }
    wx.showToast({ title: '当前无法获取定位', icon: 'none' })
  } })
}

function locateFromMap() {
  if (locatingFromMap.value || locationSettingsPending) return
  const intent = invalidateCameraIntent()
  mapLocationIntent.value = intent
  if (locationPending) return
  locationSettingsPending = true
  const finishSettings = () => {
    locationSettingsPending = false
    if (!locationPending && mapLocationIntent.value === intent) mapLocationIntent.value = undefined
  }
  wx.getSetting({
    success: ({ authSetting }) => {
      if (!pageActive || intent !== cameraIntent) { finishSettings(); return }
      if (authSetting['scope.userLocation'] !== false) {
        locate()
        finishSettings()
        return
      }
      useNationalRecommendations()
      wx.showModal({
        title: '开启定位权限',
        content: '开启后可查看你与店铺的直线距离，并推荐附近店铺。',
        confirmText: '去设置',
        success: ({ confirm }) => {
          if (!confirm || !pageActive || intent !== cameraIntent) { finishSettings(); return }
          wx.openSetting({
            success: ({ authSetting: updated }) => { if (updated['scope.userLocation'] && intent === cameraIntent) locate() },
            complete: finishSettings,
          })
        },
        fail: finishSettings,
      })
    },
    fail: () => {
      if (intent === cameraIntent) locate()
      finishSettings()
    },
  })
}

async function loadTaglineFont() {
  const fileID = 'cloud://cloud1-d5ghf8a8if918ca0b.636c-cloud1-d5ghf8a8if918ca0b-1539100770/compressed-ShanHaiXiaRiYanHuoW-2.ttf'
  const [major, minor, patch] = (wx.getAppBaseInfo?.().SDKVersion ?? '0.0.0').split('.').map(Number)
  const supportsDataUrl = major > 3 || (major === 3 && (minor > 7 || (minor === 7 && patch >= 9)))
  try {
    let source: string
    if (supportsDataUrl) {
      const { tempFilePath } = await wx.cloud.downloadFile({ fileID })
      if (!tempFilePath) throw new Error('云存储没有返回本地字体文件')
      const files = wx.getFileSystemManager()
      try {
        if (!pageActive) return
        const data = await new Promise<string>((resolve, reject) => {
          files.readFile({
            filePath: tempFilePath,
            encoding: 'base64',
            success: ({ data }) => {
              if (typeof data === 'string' && data) resolve(data)
              else reject(new Error('本地字体文件为空'))
            },
            fail: reject,
          })
        })
        source = `url("data:font/ttf;base64,${data}")`
      } finally {
        files.unlink({ filePath: tempFilePath, fail: () => {} })
      }
    } else {
      const { fileList } = await wx.cloud.getTempFileURL({ fileList: [fileID] })
      const file = fileList[0]
      if (file?.status !== 0 || !file.tempFileURL?.startsWith('https://')) throw new Error('云存储没有返回 HTTPS 字体地址')
      source = `url("${file.tempFileURL}")`
    }
    if (!pageActive) return
    await wx.loadFontFace({ family: 'shanhaixia-riyanhuow', source, scopes: ['webview'] })
    if (pageActive) fontLoaded.value = true
  } catch (error) {
    if (pageActive) console.warn('首页字体加载失败', error)
  }
}

onLoad((query) => {
  wx.onWindowResize(syncWindowLayout)
  uni.$on('select-blogger', addBlogger)
  if (query?.bloggerId && query.bloggerName) selectedBloggers.value = [{ id: query.bloggerId, name: query.bloggerName, platform: '' }]
  void loadMap()
  void loadCreators()
  wx.getSetting({
    success: ({ authSetting }) => {
      if (!pageActive || locationRequest) return
      if (authSetting['scope.userLocation'] === false) useNationalRecommendations()
      else locate()
    },
    fail: () => { if (pageActive && !locationRequest) locate() },
  })
  void loadTaglineFont()
})
onShow(() => {
  syncWindowLayout()
  showHomeCreators()
  const revision = publicCatalogRevision()
  const bloggerRevision = sectionRevision('bloggers')
  const { loadedAt: creatorsLoadedAt } = getBloggerDirectory()
  if (revision !== lastPublicRevision) {
    lastPublicRevision = revision
    void refreshMap()
    void loadRecommendations(true)
  } else {
    if (!cityLayer.value && shopsLoadedAt && needsImageRefresh(shopsLoadedAt)) void loadMap()
    if (recommendationsLoadedAt && needsImageRefresh(recommendationsLoadedAt)) void loadRecommendations()
  }
  if (bloggerRevision !== lastBloggerRevision || (creatorsLoadedAt && needsImageRefresh(creatorsLoadedAt))) {
    lastBloggerRevision = bloggerRevision
    void loadCreators()
  }
})
onHide(cancelWindowLayout)
onUnload(() => {
  wx.offWindowResize(syncWindowLayout)
  cancelWindowLayout()
  pageActive = false
  invalidateCameraIntent()
  resetMapRequest()
  ++creatorRequest
  ++recommendationRequest
  ++locationRequest
  uni.$off('select-blogger', addBlogger)
})
</script>

<template>
  <view class="explore-screen" :style="{
    '--explore-status-bar': mapSize.statusBarHeight + 'px',
    '--explore-header-height': mapSize.headerHeight + 'px',
    '--explore-brand-height': headerLayout.brandHeight + 'rpx',
    '--explore-search-gap': headerLayout.searchGap + 'rpx',
    '--explore-search-height': headerLayout.searchHeight + 'rpx',
    '--explore-map-height': mapSize.height + 'px',
    '--explore-tabbar-height': mapSize.tabBarHeight + 'px',
  }">
    <RefreshStatus v-if="activeTab === 0" :active="(creatorState === 'loading' && !!homeCreators.length) || (recommendationsRefreshing && !!recommended.length)" />
    <view v-show="activeTab === 0" class="explore-header">
      <button class="wordmark" aria-label="饭小探" hover-class="none" @click="openOperations">
        <image class="brand-pin" src="https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/e86e50d1-cbb7-44d6-820d-f3f78d275843.png"
          mode="aspectFit" aria-hidden="true" />
        <view class="wordmark-copy">
          <text class="wordmark-title" :style="{ fontFamily: fontLoaded ? 'shanhaixia-riyanhuow' : 'cursive' }">饭小探</text>
          <text class="wordmark-tagline" :style="{ fontFamily: fontLoaded ? 'shanhaixia-riyanhuow' : 'cursive' }">用脚步，发现美味！</text>
        </view>
      </button>
      <view class="header-search-area">
        <form @submit="openSearch">
          <view class="header-search">
            <image class="header-search-icon" src="/static/search.png" mode="aspectFit" aria-hidden="true" />
            <input v-model="searchKeyword" class="header-search-input" type="text" maxlength="60" confirm-type="search"
              :adjust-position="false" placeholder="搜索店名" placeholder-class="header-search-placeholder" aria-label="搜索店名" @confirm="openSearch" />
            <button class="header-search-submit" form-type="submit" hover-class="header-search-pressed">搜索</button>
          </view>
        </form>
        <view v-if="submittedSearch" class="header-search-results">
          <HomeShopSearchResults :keyword="submittedSearch" :category-id="selectedCategory?.id"
            :initial-city="cityFocus?.city.name" @close="submittedSearch = ''" />
        </view>
      </view>
    </view>
    <view v-show="activeTab === 0" class="map-frame">
      <MapSurface :camera="camera" :pins="pins" :size="mapSize" :min-zoom="national.zoom" :show-national="!cityLayer" :show-location="!!userPosition"
        :outline="cityFocus?.outline?.rings" :user-position="userPosition" :loading="locatingFromMap || (showMapLoading && !error)"
        :loading-text="locatingFromMap ? '正在定位…' : undefined"
        @city-pick="pickCityMarker" @shop-pin-pick="focusStorePin" @shop-card-pick="pickStoreCard"
        @interaction="invalidateCameraIntent" @region-start="regionStarted" @region="regionChanged"
        @national="returnToNational" @locate="locateFromMap" />
      <button class="map-category" :class="{ 'map-category-active': selectedCategory }" aria-label="筛选店铺分类" @tap="categoryPickerOpen = true">
        <text class="map-category-name">{{ selectedCategory?.name || '分类' }}</text>
        <up-icon name="arrow-down" color="var(--brand)" size="12" />
      </button>
      <cover-view v-if="error" class="map-error" @click="refreshMap()">{{ error }} · 重试</cover-view>
      <view v-else-if="emptyCategory" class="map-category-empty">当前范围暂无这个分类的店铺</view>
    </view>
    <view class="creators-recommend">
      <view class="gesture-bar"></view>
      <view class="creators-panel">
        <view class="creators-heading">
          <text class="panel-title">探店博主</text>
          <button class="creators-more" @click="openBloggers">
            查看全部<up-icon name="arrow-right" size="10" color="#73151D" />
          </button>
        </view>
        <view v-if="!homeCreators.length && (creatorState === 'idle' || creatorState === 'loading')" class="creators-grid" aria-label="正在加载探店博主">
          <view v-for="slot in HOME_BLOGGER_COUNT" :key="slot" class="creator">
            <view class="avatar-border"><view class="creator-skeleton-avatar skeleton" /></view>
            <view class="creator-skeleton-name skeleton" />
          </view>
        </view>
        <view v-else-if="homeCreators.length" class="creators-grid">
          <view v-for="blogger in homeCreators" :key="blogger.id" class="creator-entry" :class="{ active: bloggerIds.includes(blogger.id) }">
            <view class="creator">
              <button class="creator-avatar-button" :aria-label="'筛选' + blogger.name + '探过的店铺'"
                :aria-pressed="bloggerIds.includes(blogger.id)" hover-class="none" @tap="addBlogger(blogger)">
                <view class="avatar-border"><CreatorAvatar :blogger="blogger" :size="90" /></view>
              </button>
              <button class="creator-profile" :aria-label="'查看' + blogger.name + '的主页'" hover-class="creator-profile-pressed"
                @tap="openCreatorProfile(blogger.id)">
                <text class="creator-name">{{ blogger.name }}</text>
                <up-icon class="creator-profile-arrow" name="arrow-right" color="var(--creator-link-color)" size="10" aria-hidden="true" />
              </button>
            </view>
            <button v-if="bloggerIds.includes(blogger.id)" class="creator-remove" :aria-label="'取消选中' + blogger.name" @click.stop="removeBlogger(blogger.id)">
              <text class="creator-remove-icon" aria-hidden="true">×</text>
            </button>
          </view>
        </view>
        <view v-else class="creator-empty">
          <button v-if="creatorState === 'error'" class="quiet-link" @click="loadCreators">加载失败，点此重试</button>
          <EmptyState v-else compact title="暂无已收录博主" />
        </view>
      </view>

      <view class="recommend-panel">
        <text class="panel-title">{{ recommendationCity ? recommendationCity + '探店上新' : '店铺推荐' }}</text>
        <CardWaterfall v-if="recommended.length" :items="recommended">
          <template #default="{ item }"><ShopCard :shop="item" @select="openShop(item)" /></template>
        </CardWaterfall>
        <CardSkeleton v-else-if="recommendationState === 'loading'" />
        <view v-else class="empty-recommendations">
          <button v-if="recommendationState === 'error'" class="quiet-link" @click="loadRecommendations()">加载失败，点此重试</button>
          <EmptyState v-else compact title="暂无已发布店铺" />
        </view>
      </view>
    </view>
    <view class="tabbar-space" />
    <view v-if="profileOpened" v-show="activeTab === 1" class="profile-tab" @touchmove.stop>
      <ProfilePanel :active="activeTab === 1" :compact="mapSize.compactProfile" />
    </view>
    <AppTabBar :active="activeTab" :height="mapSize.tabBarHeight" @update:active="selectTab" />
    <ShopCategorySheet v-if="categoryPickerOpen" :selected-id="selectedCategory?.id || ''"
      @select="selectCategory" @close="categoryPickerOpen = false" />
  </view>
</template>

<style scoped>
.explore-screen {
  --explore-panel-top: calc(var(--explore-header-height) + var(--explore-map-height) - 12rpx);
  background: var(--paper);
  min-height: 100vh;
  padding-top: var(--explore-panel-top);
  box-sizing: border-box;
}
.explore-header {
  position: fixed;
  z-index: 10;
  top: 0;
  right: 0;
  left: 0;
  height: var(--explore-header-height);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--explore-search-gap);
  padding-top: var(--explore-status-bar);
  overflow: visible;
  background: #fff4ea url('https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/regrgergt.png') bottom / cover no-repeat;
}
.wordmark { display: flex; align-items: center; justify-content: center; flex: none; height: var(--explore-brand-height); gap: 12rpx; padding: 0; overflow: visible; background: transparent; color: #24202d; text-align: left; line-height: 1.1; }
.brand-pin { flex: none; width: 146rpx; height: 100%; transform: scale(1.3); transform-origin: right 80%; }
.wordmark-copy { white-space: nowrap; }
.wordmark-title { display: block; font-size: 52rpx; font-weight: 900; letter-spacing: 1rpx; }
.wordmark-tagline { display: block; margin-top: 3rpx; font-size: 34rpx; font-weight: 650; }
.header-search-area { position: relative; flex: none; width: calc(100% - 142rpx); }
.header-search-results { position: absolute; top: calc(100% + 8rpx); right: 0; left: 0; }
.header-search { display: flex; align-items: center; gap: 12rpx; height: var(--explore-search-height); padding: 0 20rpx; border-radius: 999px; background: #fffefa; box-sizing: border-box; box-shadow: 0 4rpx 14rpx #60418524; }
.header-search-icon { flex: none; width: 44rpx; height: 44rpx; }
.header-search-input { flex: 1; min-width: 0; height: 100%; font-size: 26rpx; color: #24202d; }
.header-search-placeholder { color: #746788; }
.header-search-submit { flex: none; display: flex; align-items: center; justify-content: center; height: 62rpx; padding: 0 34rpx; border-radius: 999px; background: var(--brand); color: #fff; font-size: 22rpx; font-weight: 600; line-height: 1; }
.header-search-pressed { background: #581017; }
.map-frame { position: fixed; z-index: 1; top: var(--explore-header-height); right: 0; left: 0; background: #dfe7d7; }
.profile-tab { position: fixed; z-index: 15; inset: 0; overflow: hidden; background: var(--paper); }
.tabbar-space { height: var(--explore-tabbar-height); }
.map-category { position: absolute; top: calc(var(--explore-search-height) / 2 + 14rpx); left: 22rpx; z-index: 2; display: flex; align-items: center; gap: 10rpx; min-height: 60rpx; max-width: 56%; padding: 0 20rpx; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--brand); box-shadow: 0 3rpx 12rpx rgba(55, 30, 24, .13); font-size: 25rpx; line-height: 1.3; }
.map-category-active { border-color: #d5a7ac; background: var(--brand-soft); font-weight: 700; }
.map-category-name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.map-category-empty { position: absolute; top: calc(var(--explore-search-height) / 2 + 88rpx); left: 22rpx; padding: 10rpx 16rpx; border-radius: 12rpx; background: var(--surface); color: var(--muted); font-size: 22rpx; pointer-events: none; }
.map-error { position: absolute; top: calc(var(--explore-search-height) / 2 + 88rpx); left: 20rpx; right: 20rpx; padding: 14rpx; border-radius: 12rpx; background-color: #fff1e8; color: #742d19; font-size: 24rpx; }
.empty-map { padding: 14rpx 26rpx; color: var(--muted); font-size: 24rpx; }
.creators-recommend { position: relative; top: -36rpx; z-index: 2; min-height: calc(100vh - var(--explore-panel-top) - var(--explore-tabbar-height)); padding: 24rpx 24rpx 16rpx; box-sizing: border-box; border-radius: 40rpx 40rpx 0 0; background: var(--paper); }
.gesture-bar { position: absolute; z-index: 1; top: 8rpx; left: 50%; transform: translateX(-50%); width: 90rpx; height: 8rpx; border-radius: 4rpx; background: var(--line); }
.recommend-panel { margin-top: 20rpx; }
.panel-title { display: block; font-size: 34rpx; font-weight: 780; margin: 0 0 14rpx 2rpx; line-height: 1.25; }
.creators-heading { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8rpx; }
.creators-heading .panel-title { margin-bottom: 0; }
.creators-more { display: inline-flex; align-items: center; gap: 6rpx; min-height: 58rpx; padding: 0 4rpx 0 18rpx; background: transparent; color: var(--brand); font-size: 24rpx; line-height: 1.25; }
.creators-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 13rpx 10rpx; }
.creator-entry { position: relative; min-width: 0; border-radius: 22rpx; }
.creator-entry.active { background: #F2E1E4; box-shadow: 0 3rpx 0 #D8B0B5, 0 8rpx 14rpx rgba(115, 21, 29, .13); }
.creator { display: flex; align-items: center; flex-direction: column; justify-content: center; width: 100%; height: 138rpx; box-sizing: border-box; padding: 3rpx; }
.creator-avatar-button { display: flex; flex: none; justify-content: center; width: 100%; padding: 0; background: transparent; }
.creator-profile { --creator-link-color: var(--muted); display: flex; flex: 1; align-items: center; justify-content: center; gap: 4rpx; width: 100%; min-height: 0; padding: 0 2rpx; border-radius: 9rpx; background: transparent; color: var(--creator-link-color); line-height: 1.25; font-size: 22rpx; }
.creator-name { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.creator-profile-arrow { flex: none; }
.creator-profile-pressed { background: var(--brand-soft); }
.creator-entry.active .creator-profile { --creator-link-color: var(--brand); font-weight: 750; }
.avatar-border { border: 3rpx solid transparent; border-radius: 50%; padding: 3rpx; }
.creator-entry .avatar-border { box-shadow: 0 4rpx 8rpx rgba(69, 15, 22, .17); }
.creator-entry.active .avatar-border { border-color: #fffefa; background: #fffefa; box-shadow: 0 5rpx 12rpx rgba(115, 21, 29, .24); }
.creator-remove { position: absolute; z-index: 1; top: -7rpx; right: 0; display: flex; align-items: center; justify-content: center; width: 54rpx; height: 54rpx; padding: 0; background: transparent; }
.creator-remove-icon { width: 31rpx; height: 31rpx; box-sizing: border-box; border: 2rpx solid #fffefa; border-radius: 50%; background: #73151D; color: #fff; font-size: 26rpx; font-weight: 650; line-height: 26rpx; text-align: center; box-shadow: 0 2rpx 5rpx rgba(115, 21, 29, .22); }
.creator-skeleton-avatar { width: 90rpx; height: 90rpx; border-radius: 50%; }
.creator-skeleton-name { width: 64%; height: 14rpx; margin: 13rpx 0 7rpx; border-radius: 7rpx; }
.creator-empty { display: flex; align-items: center; justify-content: center; height: 245rpx; font-size: 24rpx; }
.quiet-link { color: var(--brand); background: transparent; font-size: 25rpx; }
.empty-recommendations { display: block; padding: 8rpx 0 35rpx; text-align: center; }
</style>
