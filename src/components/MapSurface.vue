<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, reactive, shallowRef, watch } from 'vue'
import type { Bounds } from '../../shared/domain'
import { distanceInMeters, formatDistance, type GeoPoint } from '../../shared/geo-distance'
import { cameraFrame, cameraStops, fitMapBounds, placeCovers, projectMapPoint, shopDetailZoom, viewportCamera, zoomCameraAt, type Anchor, type Camera, type CameraRequest, type CoverPlacement } from '../../shared/map-layout'
import { cardGap, cardHeight, cardWidth, downloadMapCover, pinHeight, pinWidth, shopCardAction, type ShopMapCard } from '../lib/map-cover'

export interface Pin { id: number; title: string; lat: number; lng: number; city?: boolean; selected?: boolean; card?: ShopMapCard }
type ShopPin = Pin & { card: ShopMapCard }

const props = defineProps<{ pins: Pin[]; camera: CameraRequest; size: { width: number; height: number }; minZoom: number; showNational: boolean; showLocation: boolean;
  outline?: { latitude: number; longitude: number }[][]; userPosition?: GeoPoint | null; loading?: boolean; loadingText?: string }>()
const emit = defineEmits<{ cityPick: [id: number]; shopPinPick: [id: number]; shopCardPick: [id: number]; interaction: []; regionStart: []; region: [] | [zoom: number, bounds: Bounds]; national: []; locate: [] }>()
const instance = getCurrentInstance()?.proxy as { $scope?: WechatMiniprogram.Component.TrivialInstance } | undefined
const cardZoom = shallowRef(props.camera.zoom)
const maxZoom = 20
const mapActionCooldownMs = 600
const showShopCards = computed(() => cardZoom.value >= shopDetailZoom)
const pinSize = { width: pinWidth, height: pinHeight, gap: cardGap }
const cardPlacements = shallowRef<Record<number, CoverPlacement>>({})
const coverSize = computed(() => ({ width: Math.min(cardWidth, props.size.width - 16), height: cardHeight }))
const shopCardStyle = computed(() => `width:${coverSize.value.width}px;height:${cardHeight}px`)
const displayedCamera = shallowRef(props.camera)
const renderedPins = shallowRef<Pin[]>([])
type LocalCover = { path: string; retryAt?: number }
const localCovers = reactive(new Map<string, LocalCover>())
const pendingCovers = new Set<string>()
const platform = wx.getDeviceInfo().platform
const nativeCamera = platform === 'ios' || platform === 'android'
type Corner = { latitude: number; longitude: number }
type NativeRegion = { northeast?: Corner; southwest?: Corner }
type Viewport = { zoom: number; bounds: Bounds; center?: Corner }
type CameraMove = { target: Camera; following?: Camera }
let map: WechatMiniprogram.MapContext
let disposed = false
let moving = false
let gestureBegan = false
let viewport: Viewport | undefined
let cameraMove: CameraMove | undefined
let commandRevision = 0
let readingCamera = false
let nextMapActionAt = 0
let pinTimer: ReturnType<typeof setTimeout> | undefined
let viewRevision = 0
let viewTimer: ReturnType<typeof setTimeout> | undefined

function canShowShopCard(pin: Pin): pin is ShopPin {
  return pin.card !== undefined && (showShopCards.value || Boolean(pin.selected && props.outline?.length))
}

function coverKey({ photo, photoFileId }: ShopMapCard) { return photoFileId || photo || '' }

function coverSource(card: ShopMapCard) {
  return localCovers.get(coverKey(card))?.path ?? (card.photoFileId ? '' : card.photo || '')
}

function cacheCover(key: string, cover: LocalCover) {
  if (!localCovers.has(key) && localCovers.size >= 60) localCovers.delete(localCovers.keys().next().value!)
  localCovers.set(key, cover)
}

async function loadLocalCover(card: ShopMapCard, failedSource?: string) {
  const key = coverKey(card)
  if (!key || pendingCovers.has(key) || failedSource !== undefined && failedSource !== coverSource(card)) return
  const cached = localCovers.get(key)
  if (cached?.path && failedSource) cacheCover(key, { path: '', retryAt: Date.now() + 20000 })
  if (cached?.path || (cached?.retryAt ?? 0) > Date.now()) return
  pendingCovers.add(key)
  if (failedSource) cacheCover(key, { path: '' })
  try {
    const path = await downloadMapCover(card)
    if (!disposed) cacheCover(key, path ? { path } : { path: '', retryAt: Date.now() + 20000 })
  } catch {
    if (!disposed) cacheCover(key, { path: '', retryAt: Date.now() + 20000 })
  }
  finally { pendingCovers.delete(key) }
}

function shortLine(value: string) {
  const chars = Array.from(value.trim().replace(/\s+/g, ' '))
  return chars.length > 12 ? chars.slice(0, 11).join('') + '…' : chars.join('')
}

function pinLabel(pin: Pin) {
  if (pin.city) return {
    content: pin.title, color: '#ffffff', fontSize: 10, padding: 4, borderRadius: 6,
    bgColor: '#73151D', anchorX: -20, anchorY: -27,
  }
  if (!pin.selected || !canShowShopCard(pin)) return
  const { name, address, shopCount } = pin.card
  return {
    content: [shortLine(name), shortLine(address), shopCardAction(shopCount)].filter(Boolean).join('\n'),
    color: '#73151D', fontSize: 12, padding: 5, borderRadius: 7, bgColor: '#fffefa',
    anchorX: -coverSize.value.width / 2 + 4, anchorY: -(cardHeight + cardGap + pinHeight),
  }
}

const markers = computed(() => renderedPins.value.map((pin) => {
  const placement = canShowShopCard(pin) ? cardPlacements.value[pin.id] : undefined
  return {
    id: pin.id, latitude: pin.lat, longitude: pin.lng,
    iconPath: pin.selected ? '/static/pin-selected.png' : '/static/pin.png', width: pin.city ? 16 : pinWidth, height: pin.city ? 16 : pinHeight,
    anchor: { x: 0.5, y: 1 },
    zIndex: pin.selected ? 1000 : 1,
    customCallout: placement ? {
      display: 'ALWAYS', anchorX: coverSize.value.width / 2 - placement.offsetX,
      anchorY: placement.below ? pinHeight + cardGap + cardHeight : -cardGap,
    } : undefined,
    label: placement ? undefined : pinLabel(pin),
  }
}))

const shopCards = computed(() => renderedPins.value.filter(canShowShopCard).flatMap(({ id, lat, lng, card }) => {
  if (!cardPlacements.value[id]) return []
  const { userPosition } = props
  const distance = userPosition === undefined ? '' : formatDistance(userPosition ? distanceInMeters(userPosition, { lat, lng }) : 0)
  return [{ id, card, photo: coverSource(card), distance }]
}))
const cityPolygons = computed(() => (props.outline || []).map((points) => ({
  points, strokeWidth: 2, strokeColor: '#73151D', fillColor: '#73151D12', level: 'belowlabels',
})))

function freezePins() {
  if (pinTimer) clearTimeout(pinTimer)
}

function updateCardZoom(zoom: number) {
  cardZoom.value = zoom
  if (!showShopCards.value && !props.outline?.length && Object.keys(cardPlacements.value).length) cardPlacements.value = {}
}

function schedulePins() {
  freezePins()
  if (!moving) pinTimer = setTimeout(layoutCards, 100)
}

function layoutCards() {
  const nextPins = props.pins
  const view = viewport
  if (!view || !nextPins.some(canShowShopCard)) {
    renderedPins.value = nextPins
    if (Object.keys(cardPlacements.value).length) cardPlacements.value = {}
    return
  }
  renderedPins.value = nextPins
  const { width, height } = props.size
  const candidates = new Map<number, ShopPin>()
  const points: Anchor[] = []
  const actionRows = props.showNational ? 4 : 3
  const actionsHeight = (100 + actionRows * 68) * width / 750
  const exclusions = [
    { left: width - 68, top: height - actionsHeight - 8, right: width, bottom: height },
    { left: 0, top: height - 23, right: 100, bottom: height },
  ]
  for (const pin of nextPins) {
    const point = projectMapPoint(pin.lat, pin.lng, view.bounds, width, height)
    if (!point) continue
    const { x, y } = point
    if (x < -pinWidth || x > width + pinWidth || y < 0 || y > height + pinHeight) continue
    exclusions.push({ left: x - pinWidth / 2, top: y - pinHeight, right: x + pinWidth / 2, bottom: y })
    if (canShowShopCard(pin)) {
      candidates.set(pin.id, pin)
      points.push({ id: pin.id, selected: pin.selected, x, y })
    }
  }
  const shown = placeCovers(points, width, height, exclusions, coverSize.value, pinSize)
  const previous = cardPlacements.value
  if (shown.length !== Object.keys(previous).length || shown.some(({ id, offsetX, below }) =>
    previous[id]?.offsetX !== offsetX || previous[id]?.below !== below)) {
    cardPlacements.value = Object.fromEntries(shown.map((placement) => [placement.id, placement]))
  }
  for (const { id } of shown) {
    const { card } = candidates.get(id)!
    if (card.photoFileId) void loadLocalCover(card)
  }
}

function normalizedViewport(scale: number | undefined, region: NativeRegion | undefined, center?: Corner): Viewport | undefined {
  if (typeof scale !== 'number' || !Number.isFinite(scale) || !region?.northeast || !region.southwest) return
  const { northeast, southwest } = region
  const bounds = { north: northeast.latitude, east: northeast.longitude, south: southwest.latitude, west: southwest.longitude }
  if (!Object.values(bounds).every(Number.isFinite) || bounds.north <= bounds.south || bounds.east === bounds.west) return
  return { zoom: scale, bounds, center }
}

function observedCamera(view: Viewport): Camera {
  const center = view.center
  return center ? { lat: center.latitude, lng: center.longitude, zoom: view.zoom } : viewportCamera(view.bounds, view.zoom)
}

function readNativeViewport(): Promise<Viewport | undefined> {
  return new Promise((resolve) => {
    let scale: number | undefined
    let bounds: NativeRegion | undefined
    const timeout = setTimeout(fail, 450)
    function fail() { clearTimeout(timeout); resolve(undefined) }
    function complete() {
      if (scale === undefined || !bounds) return
      clearTimeout(timeout)
      resolve(normalizedViewport(scale, bounds))
    }
    map.getScale({ success(result) { scale = result.scale; complete() }, fail })
    map.getRegion({ success(result) { bounds = result; complete() }, fail })
  })
}

function stopRegionRead() {
  ++viewRevision
  if (viewTimer) clearTimeout(viewTimer)
}

function finishViewport(next: Viewport, force = false) {
  updateCardZoom(next.zoom)
  const move = cameraMove
  if (move && !force) {
    const target = move.target
    const center = projectMapPoint(target.lat, target.lng, next.bounds, 1, 1)
    if (Math.abs(next.zoom - target.zoom) > 0.45 || !center || Math.abs(center.x - 0.5) > 0.06 || Math.abs(center.y - 0.5) > 0.06) return false
  }
  stopRegionRead()
  const previous = viewport
  viewport = next
  if (move?.following && !force) { applyCamera(move.following); return true }
  cameraMove = undefined
  const { bounds, zoom } = next
  const changed = moving || !previous || previous.zoom !== zoom ||
    bounds.north !== previous.bounds.north || bounds.south !== previous.bounds.south ||
    bounds.west !== previous.bounds.west || bounds.east !== previous.bounds.east
  moving = false
  if (changed) {
    emit('region', zoom, bounds)
    schedulePins()
  }
  return true
}

function scheduleRegion(delay = 70, attempt = 0) {
  stopRegionRead()
  const revision = viewRevision
  viewTimer = setTimeout(async () => {
    if (!map || revision !== viewRevision) return
    const next = await readNativeViewport()
    if (revision !== viewRevision) return
    if (next && finishViewport(next)) return
    if (attempt < 2) {
      scheduleRegion(120, attempt + 1)
    } else if (next) {
      finishViewport(next, true)
    } else {
      cameraMove = undefined
      moving = false
      schedulePins()
      emit('region')
    }
  }, delay)
}

async function writeCamera(move: CameraMove) {
  const target = move.target
  const from = viewport && observedCamera(viewport)
  const last = displayedCamera.value
  const needsSync = from && (
    target.zoom === last.zoom && Math.abs(target.zoom - from.zoom) > 0.05 ||
    target.lat === last.lat && Math.abs(target.lat - from.lat) > 0.00001 ||
    target.lng === last.lng && Math.abs(target.lng - from.lng) > 0.00001
  )
  if (needsSync) {
    // A gesture can change the native camera without changing its bound props.
    displayedCamera.value = from
    await nextTick()
    if (cameraMove !== move) return
  }
  displayedCamera.value = target
  scheduleRegion(180)
}

function applyCamera(target: Camera, following?: Camera, allowNative = true) {
  stopRegionRead()
  const points = allowNative && nativeCamera && viewport ? cameraFrame(viewport.bounds, viewport.zoom, target) : undefined
  const move = { target, following }
  cameraMove = move
  if (points) {
    scheduleRegion(550)
    map.includePoints({ points, padding: [0, 0, 0, 0], fail() {
      if (cameraMove === move) applyCamera(target, following, false)
    } })
    return
  }
  void writeCamera(move)
}

function cancelCameraCommand() {
  ++commandRevision
  readingCamera = false
  cameraMove = undefined
  stopRegionRead()
}

async function moveFromNativeView(plan: (view: Viewport, from: Camera) => Camera[]) {
  if (!map || disposed) return
  cancelCameraCommand()
  const revision = commandRevision
  readingCamera = true
  moving = true
  freezePins()
  let view = await readNativeViewport()
  if (revision !== commandRevision) return
  if (!view) view = await readNativeViewport()
  if (revision !== commandRevision) return
  readingCamera = false
  if (!view) { scheduleRegion(); return }
  viewport = view
  const [first, following] = plan(view, observedCamera(view))
  if (!first) { finishViewport(view); return }
  if (first.zoom < shopDetailZoom) updateCardZoom(first.zoom)
  applyCamera(first, following)
}

function animateCamera(camera: CameraRequest) {
  void moveFromNativeView((view, from) => {
    let target: Camera = camera
    if (camera.fit) target = fitMapBounds(camera.fit, props.size, props.minZoom, camera.zoom, view)
    if (camera.focusShop) {
      const zoom = props.outline?.length ? Math.min(from.zoom + 6, camera.zoom) : camera.zoom
      target = { lat: camera.lat, lng: camera.lng, zoom: Math.max(from.zoom, zoom) }
    }
    return cameraStops(from, target)
  })
}

function zoomBy(step: -1 | 1, anchor?: GeoPoint) {
  emit('regionStart')
  void moveFromNativeView((_view, from) => {
    const zoom = Math.max(props.minZoom, Math.min(maxZoom, from.zoom + step))
    if (zoom === from.zoom) return []
    return [anchor ? zoomCameraAt(from, anchor, zoom) : { ...from, zoom }]
  })
}

function handleMapAction(action: 'national' | 'locate' | 'zoomIn' | 'zoomOut') {
  const now = Date.now()
  if (now < nextMapActionAt) return
  if (action === 'zoomIn' || action === 'zoomOut') {
    zoomBy(action === 'zoomIn' ? 1 : -1)
  } else if (action === 'national') {
    emit('national')
  } else {
    interruptCamera()
    emit('locate')
  }
  nextMapActionAt = now + mapActionCooldownMs
}

function interruptCamera() {
  if (!cameraMove && !readingCamera) return
  cancelCameraCommand()
  scheduleRegion()
}

function onMapTouch() {
  emit('interaction')
  interruptCamera()
}

function startGesture() {
  cancelCameraCommand()
  emit('regionStart')
  moving = true
  freezePins()
}

function region(event: { type: string; causedBy?: string; detail?: {
  type?: string; causedBy?: string; scale?: number; region?: NativeRegion; centerLocation?: Corner
} }) {
  const detail = event.detail
  const type = detail?.type || event.type
  const cause = detail?.causedBy || event.causedBy
  const gesture = cause === 'gesture' || cause === 'drag' || cause === 'scale'
  if (type === 'begin' && (gesture || !cause && !cameraMove && !readingCamera)) {
    gestureBegan = true
    startGesture()
  }
  // A gesture can end with an update event. Use its viewport or read the current one.
  if (type !== 'end') return
  if (gesture && !gestureBegan && (!moving || cameraMove || readingCamera)) startGesture()
  gestureBegan = false
  if (readingCamera) return
  const next = normalizedViewport(detail?.scale, detail?.region, detail?.centerLocation)
  if (next) finishViewport(next)
  else if (!cameraMove) {
    if (typeof detail?.scale === 'number' && Number.isFinite(detail.scale)) updateCardZoom(detail.scale)
    scheduleRegion()
  }
}

function pickMarker({ detail: { markerId } }: { detail: { markerId: number } }) {
  const pin = renderedPins.value.find(({ id }) => id === markerId)
  if (!pin) return
  if (pin.city) emit('cityPick', markerId)
  else if (canShowShopCard(pin) && (pin.selected || cardPlacements.value[markerId])) {
    if (!readingCamera && !cameraMove) zoomBy(1, pin)
  } else if (pin.card && !pin.selected) emit('shopPinPick', markerId)
}
function pickLabel({ detail: { markerId } }: { detail: { markerId: number } }) {
  const pin = renderedPins.value.find(({ id }) => id === markerId)
  if (pin?.city) emit('cityPick', markerId)
  else if (pin?.selected && canShowShopCard(pin) && !cardPlacements.value[markerId]) emit('shopCardPick', markerId)
}
function pickShopCard({ detail: { markerId } }: { detail: { markerId: number } }) {
  const pin = renderedPins.value.find(({ id }) => id === markerId)
  if (pin && canShowShopCard(pin) && cardPlacements.value[markerId]) emit('shopCardPick', markerId)
}
onMounted(() => {
  map = wx.createMapContext('native-explore-map', instance?.$scope)
  scheduleRegion()
  schedulePins()
})
onBeforeUnmount(() => {
  disposed = true
  cancelCameraCommand()
  freezePins()
})
watch(() => props.camera, (camera) => animateCamera(camera), { flush: 'post' })
watch([() => props.pins, () => props.size], () => schedulePins(), { flush: 'post' })
</script>

<template>
  <view class="map-viewport" :style="{ height: size.height*2 +'rpx' }">
    <map id="native-explore-map" class="map-surface" :latitude="displayedCamera.lat" :longitude="displayedCamera.lng" :scale="displayedCamera.zoom"
      :min-scale="minZoom" :show-location="showLocation"
      :markers="markers" :polygons="cityPolygons" :enable-poi="true" :enable-rotate="false" :enable-overlooking="false"
      @touchstart="onMapTouch" @markertap="pickMarker" @labeltap="pickLabel" @callouttap="pickShopCard" @regionchange="region">
      <cover-view slot="callout">
        <cover-view v-for="item in shopCards" :key="item.id" :marker-id="item.id">
          <cover-view class="shop-callout" :style="shopCardStyle">
            <cover-view class="shop-callout-thumb">
              <cover-image v-if="item.photo" class="shop-callout-photo" :src="item.photo" mode="aspectFill"
                @error="loadLocalCover(item.card, item.photo)" />
            </cover-view>
            <cover-view class="shop-callout-copy">
              <cover-view class="shop-callout-title">{{ item.card.name }}</cover-view>
              <cover-view v-if="item.card.address" class="shop-callout-address">{{ item.card.address }}</cover-view>
              <cover-view class="shop-callout-footer">
                <cover-view v-if="item.distance" class="shop-callout-distance">{{ item.distance }}</cover-view>
                <cover-view class="shop-callout-action">{{ shopCardAction(item.card.shopCount) }}</cover-view>
              </cover-view>
            </cover-view>
          </cover-view>
        </cover-view>
      </cover-view>
    </map>
    <view :style="{ display: loading ? 'block' : 'none' }" class="map-loading">
      <view class="map-loading-content">
        <text class="map-loading-text">{{ loadingText || '正在加载地图数据' }}</text>
        <image class="map-loading-icon spin-around" src="/static/map_loading.png" mode="aspectFit" />
      </view>
    </view>
    <view class="map-actions">
      <button v-if="showNational" class="map-action" aria-label="查看全国" @click="handleMapAction('national')">
        <image class="action-icon" src="/static/map2-fill.png" mode="aspectFit" />
      </button>
      <button class="map-action map-zoom-action" aria-label="放大地图" @click="handleMapAction('zoomIn')">
        <image class="action-icon" src="/static/enlarge.png" mode="aspectFit" />
      </button>
      <button class="map-action map-zoom-action" aria-label="缩小地图" @click="handleMapAction('zoomOut')">
        <image class="action-icon" src="/static/shrink.png" mode="aspectFit" />
      </button>
      <button class="map-action" aria-label="回到当前定位" @click="handleMapAction('locate')">
        <image class="action-icon" src="/static/my_local.png" mode="aspectFit" />
      </button>
    </view>
  </view>
</template>

<style scoped>
.map-viewport { position: relative; width: 100%; }
.map-surface { display: block; position: relative; width: 100%; height: 100%; background: #cee3df; }
.shop-callout { display: flex; align-items: center; box-sizing: border-box; background: #fffefa; border: 1px solid #E0C8CB; border-radius: 8px; padding: 5px 7px; overflow: hidden; }
.shop-callout-thumb { flex: none; width: 40px; height: 40px; margin-right: 7px; border-radius: 6px; overflow: hidden; background: #F5E8E9; }
.shop-callout-photo { display: block; width: 40px; height: 40px; }
.shop-callout-copy { display: flex; flex: 1; flex-direction: column; width: 0; min-width: 0; }
.shop-callout-title, .shop-callout-address { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shop-callout-title { color: #5A1219; font-size: 13px; line-height: 16px; font-weight: bold; }
.shop-callout-address { color: #72565A; font-size: 11px; line-height: 15px; }
.shop-callout-footer { display: flex; align-items: center; margin-top: 1px; }
.shop-callout-distance { color: #72565A; font-size: 10px; line-height: 17px; white-space: nowrap; }
.shop-callout-action { flex: none; margin-left: auto; padding: 0 5px; border-radius: 5px; background: #F5E8E9; color: #73151D; font-size: 11px; line-height: 17px; font-weight: bold; }
.map-loading { position: absolute; z-index: 1; top: 50%; left: 50%; transform: translate(-50%, -200%); padding: 0 8rpx; border: 1px solid #e0c8cb; border-radius: 24rpx; background: var(--surface); color: var(--brand); pointer-events: none; }
.map-loading-content { display: flex; align-items: center; gap: 8rpx; min-height: 40rpx; }
.map-loading-text { display: block; font-size: 22rpx; line-height: 30rpx; white-space: nowrap; }
.map-loading-icon { display: block; flex: none; width: 30rpx; height: 30rpx; will-change: transform; }
.map-actions { position: absolute; z-index: 1; right: 36rpx; bottom: 170rpx; display: flex; flex-direction: column; gap: 30rpx; pointer-events: none; }
.map-action { display: flex; align-items: center; justify-content: center; padding: 0; background: transparent; pointer-events: auto; }
/* .map-zoom-action, .map-zoom-action[disabled] { box-shadow: 0 2rpx 7rpx rgba(67, 27, 32, .16); } */
.action-icon { display: block; width: 42rpx; height: 42rpx; }
</style>
