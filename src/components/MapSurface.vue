<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, reactive, shallowRef, watch } from 'vue'
import type { Bounds } from '../../shared/domain'
import { cameraFrame, cameraStops, placeCovers, projectMapPoint, viewportCamera, type Anchor, type Camera, type CoverPlacement } from '../../shared/map-layout'
import { cardGap, cardHeight, cardWidth, pinHeight, pinWidth, shopCardAction, type ShopMapCard } from '../lib/map-cover'

export interface Pin { id: number; title: string; lat: number; lng: number; city?: boolean; selected?: boolean; card?: ShopMapCard }
type ShopPin = Pin & { card: ShopMapCard }

const props = defineProps<{ pins: Pin[]; camera: Camera; minZoom: number; showNational: boolean; showLocation: boolean }>()
const emit = defineEmits<{ pick: [id: number, opensDetails: boolean]; regionStart: []; region: [zoom: number, bounds: Bounds]; national: []; locate: [] }>()
const instance = getCurrentInstance()?.proxy as { $scope?: WechatMiniprogram.Component.TrivialInstance } | undefined
const shopCardZoom = 11
const coverSize = { width: cardWidth, height: cardHeight }
const pinSize = { width: pinWidth, height: pinHeight, gap: cardGap }
const cardPlacements = shallowRef<Record<number, CoverPlacement>>({})
const mapSize = shallowRef(mapWindowSize())
const displayedCamera = shallowRef(props.camera)
const renderedPins = shallowRef<Pin[]>([])
const localCovers = reactive(new Map<string, string>())
const pendingCovers = new Set<string>()
const platform = wx.getDeviceInfo().platform
const nativeCamera = platform === 'ios' || platform === 'android'
type Corner = { latitude: number; longitude: number }
type NativeRegion = { northeast?: Corner; southwest?: Corner }
type Viewport = { zoom: number; bounds: Bounds; center?: Corner }
type CameraMove = { target: Camera; following?: Camera; native: boolean }
let map: WechatMiniprogram.MapContext
let disposed = false
let moving = false
let viewport: Viewport | undefined
let cameraMove: CameraMove | undefined
let pinTimer: ReturnType<typeof setTimeout> | undefined
let viewRevision = 0
let viewTimer: ReturnType<typeof setTimeout> | undefined

function pinIcon(pin: Pin) { return pin.selected ? '/static/pin-selected.png' : '/static/pin.png' }

function hasShopCard(pin: Pin): pin is ShopPin { return pin.card !== undefined }

function mapWindowSize() {
  const { windowWidth, windowHeight } = wx.getWindowInfo()
  return { width: windowWidth, height: Math.max(windowHeight * 0.53, windowWidth * 520 / 750) }
}

function coverKey({ photo, photoFileId }: ShopMapCard) { return (photoFileId || '') + '\n' + (photo || '') }

function coverSource(card: ShopMapCard) { return localCovers.get(coverKey(card)) ?? card.photo ?? '' }

async function loadLocalCover(card: ShopMapCard, failedSource?: string) {
  const key = coverKey(card)
  if (failedSource !== undefined && failedSource !== coverSource(card)) return
  if (pendingCovers.has(key)) return
  if (localCovers.has(key) || !card.photoFileId) {
    localCovers.set(key, '')
    return
  }
  pendingCovers.add(key)
  if (localCovers.size >= 60) localCovers.delete(localCovers.keys().next().value!)
  localCovers.set(key, '')
  try {
    const { tempFilePath } = await wx.cloud.downloadFile({ fileID: card.photoFileId })
    if (!disposed && tempFilePath) localCovers.set(key, tempFilePath)
  } catch { /* Keep the card and its placeholder visible if the file is unavailable. */ }
  finally { pendingCovers.delete(key) }
}

function shortLine(value: string) {
  const chars = Array.from(value.trim().replace(/\s+/g, ' '))
  return chars.length > 12 ? chars.slice(0, 11).join('') + '…' : chars.join('')
}

function pinLabel(pin: Pin) {
  if (pin.city) return { content: pin.title, color: '#ffffff', fontSize: 12, padding: 5, borderRadius: 7, bgColor: '#73151D', anchorX: -27, anchorY: -31 }
  if (!pin.card || !pin.selected) return
  const { name, address, shopCount } = pin.card
  return {
    content: [shortLine(name), shortLine(address), shopCardAction(shopCount)].filter(Boolean).join('\n'),
    color: '#73151D', fontSize: 12, padding: 5, borderRadius: 7, bgColor: '#fffefa',
    anchorX: -cardWidth / 2 + 4, anchorY: -(cardHeight + cardGap + pinHeight),
  }
}

const markers = computed(() => renderedPins.value.map((pin) => {
  const placement = cardPlacements.value[pin.id]
  return {
    id: pin.id, latitude: pin.lat, longitude: pin.lng,
    iconPath: pinIcon(pin), width: pin.city ? 16 : pinWidth, height: pin.city ? 16 : pinHeight,
    anchor: { x: 0.5, y: 1 },
    zIndex: pin.selected ? 1000 : 1,
    customCallout: placement ? {
      display: 'ALWAYS', anchorX: cardWidth / 2 - placement.offsetX,
      anchorY: placement.below ? pinHeight + cardGap + cardHeight : -cardGap,
    } : undefined,
    label: placement ? undefined : pinLabel(pin),
  }
}))

const shopCards = computed(() => renderedPins.value.filter(hasShopCard).flatMap(({ id, card }) =>
  cardPlacements.value[id] ? [{ id, card, photo: coverSource(card) }] : []))

function freezePins() {
  if (pinTimer) clearTimeout(pinTimer)
}

function schedulePins() {
  freezePins()
  if (!moving) pinTimer = setTimeout(layoutCards, 100)
}

function layoutCards() {
  const nextPins = props.pins
  const view = viewport
  if (!view || view.zoom < shopCardZoom || !nextPins.some(hasShopCard)) {
    renderedPins.value = nextPins
    cardPlacements.value = {}
    return
  }
  renderedPins.value = nextPins
  const { width, height } = mapSize.value
  const candidates = new Map<number, ShopPin>()
  const points: Anchor[] = []
  const exclusions = [
    { left: width - 68, top: height - 142, right: width, bottom: height },
    { left: 0, top: height - 23, right: 100, bottom: height },
  ]
  for (const pin of nextPins) {
    const point = projectMapPoint(pin.lat, pin.lng, view.bounds, width, height)
    if (!point) continue
    const { x, y } = point
    if (x < -pinWidth || x > width + pinWidth || y < 0 || y > height + pinHeight) continue
    exclusions.push({ left: x - pinWidth / 2, top: y - pinHeight, right: x + pinWidth / 2, bottom: y })
    if (hasShopCard(pin)) {
      candidates.set(pin.id, pin)
      points.push({ id: pin.id, selected: pin.selected, x, y })
    }
  }
  const shown = placeCovers(points, width, height, exclusions, coverSize, pinSize)
  cardPlacements.value = Object.fromEntries(shown.map((placement) => [placement.id, placement]))
  for (const { id } of shown) {
    const { card } = candidates.get(id)!
    if (!card.photo && card.photoFileId && !localCovers.has(coverKey(card))) void loadLocalCover(card)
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

function stopRegionRead() {
  ++viewRevision
  if (viewTimer) clearTimeout(viewTimer)
}

function finishViewport(next: Viewport, force = false) {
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
  let receivedReply = false
  function received(next?: Viewport) {
    if (receivedReply || revision !== viewRevision) return
    receivedReply = true
    if (next && finishViewport(next)) return
    if (cameraMove?.native) {
      applyCamera(cameraMove.target, cameraMove.following, false)
    } else if (attempt < 2) {
      scheduleRegion(120, attempt + 1)
    } else {
      if (!next && cameraMove?.following) { applyCamera(cameraMove.following, undefined, false); return }
      const lastView = next ?? viewport
      if (lastView) { finishViewport(lastView, true); return }
      cameraMove = undefined
      moving = false
      schedulePins()
    }
  }
  viewTimer = setTimeout(() => {
    if (!map || revision !== viewRevision) return
    viewTimer = setTimeout(() => received(), 220)
    map.getScale({ fail: () => received(), success: ({ scale }) => {
      if (revision !== viewRevision) return
      map.getRegion({ fail: () => received(), success: (region) => received(normalizedViewport(scale, region)) })
    } })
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
  const move = { target, following, native: Boolean(points) }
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

function animateCamera(target: Camera) {
  if (!map) { displayedCamera.value = target; return }
  moving = true
  freezePins()
  const from = viewport ? observedCamera(viewport) : displayedCamera.value
  const [first, following] = cameraStops(from, target)
  applyCamera(first, following)
}

function startGesture() {
  stopRegionRead()
  cameraMove = undefined
  if (!moving) emit('regionStart')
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
  if (type === 'begin' && (gesture || !cause && !cameraMove)) startGesture()
  // A gesture can end with an update event. Use its viewport or read the current one.
  if (type !== 'end') return
  if (gesture && (!moving || cameraMove)) startGesture()
  const next = normalizedViewport(detail?.scale, detail?.region, detail?.centerLocation)
  if (next) finishViewport(next)
  else if (!cameraMove) scheduleRegion()
}

function resizeMap() {
  mapSize.value = mapWindowSize()
  schedulePins()
}

function pick(event: { detail: { markerId: number } }) {
  const { markerId } = event.detail
  const pin = renderedPins.value.find(({ id }) => id === markerId)
  emit('pick', markerId, Boolean(cardPlacements.value[markerId] || pin?.selected))
}
onMounted(() => {
  map = wx.createMapContext('native-explore-map', instance?.$scope)
  wx.onWindowResize(resizeMap)
  scheduleRegion()
  schedulePins()
})
onBeforeUnmount(() => {
  disposed = true
  cameraMove = undefined
  freezePins()
  stopRegionRead()
  wx.offWindowResize(resizeMap)
})
watch(() => props.camera, animateCamera, { flush: 'post' })
watch(() => props.pins, () => schedulePins(), { flush: 'post' })
</script>

<template>
  <view class="map-viewport" :style="{ height: mapSize.height + 'px' }">
    <map id="native-explore-map" class="map-surface" :latitude="displayedCamera.lat" :longitude="displayedCamera.lng" :scale="displayedCamera.zoom"
      :min-scale="minZoom" :show-location="showLocation"
      :markers="markers" :enable-poi="true" :enable-rotate="false" :enable-overlooking="false"
      @markertap="pick" @labeltap="pick" @callouttap="pick" @regionchange="region">
      <cover-view slot="callout">
        <cover-view v-for="item in shopCards" :key="item.id" :marker-id="item.id" class="shop-callout"
          :style="{ width: cardWidth + 'px', height: cardHeight + 'px' }">
          <cover-view class="shop-callout-thumb">
            <cover-image v-if="item.photo" :key="item.photo" class="shop-callout-photo" :src="item.photo" mode="aspectFill"
              @error="loadLocalCover(item.card, item.photo)" />
          </cover-view>
          <cover-view class="shop-callout-copy">
            <cover-view class="shop-callout-title">{{ item.card.name }}</cover-view>
            <cover-view v-if="item.card.address" class="shop-callout-address">{{ item.card.address }}</cover-view>
            <cover-view class="shop-callout-action">{{ shopCardAction(item.card.shopCount) }}</cover-view>
          </cover-view>
        </cover-view>
      </cover-view>
      <cover-view class="map-actions">
        <cover-view v-if="showNational" class="map-action" aria-label="查看全国" @click="emit('national')">
          <cover-image class="action-icon" src="/static/map2-fill.png" />
        </cover-view>
        <cover-view class="map-action" aria-label="回到当前定位" @click="emit('locate')">
          <cover-image class="action-icon" src="/static/my_local.png" />
        </cover-view>
      </cover-view>
    </map>
  </view>
</template>

<style scoped>
.map-viewport { width: 100%; }
.map-surface { display: block; position: relative; width: 100%; height: 100%; background: #cee3df; }
.shop-callout { display: flex; align-items: center; box-sizing: border-box; background: #fffefa; border: 1px solid #E0C8CB; border-radius: 8px; padding: 5px 7px; overflow: hidden; }
.shop-callout-thumb { flex: none; width: 40px; height: 40px; margin-right: 7px; border-radius: 6px; overflow: hidden; background: #F5E8E9; }
.shop-callout-photo { display: block; width: 40px; height: 40px; }
.shop-callout-copy { display: flex; flex: 1; flex-direction: column; width: 0; min-width: 0; }
.shop-callout-title, .shop-callout-address { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shop-callout-title { color: #5A1219; font-size: 13px; line-height: 16px; font-weight: bold; }
.shop-callout-address { color: #72565A; font-size: 11px; line-height: 15px; }
.shop-callout-action { align-self: flex-end; margin-top: 1px; padding: 0 6px; border-radius: 5px; background: #F5E8E9; color: #73151D; font-size: 11px; line-height: 17px; font-weight: bold; }
.map-actions { position: absolute; right: 14rpx; bottom: 51rpx; }
.map-action { width: 64rpx; height: 64rpx; margin-top: 4rpx; }
.action-icon { width: 50rpx; height: 50rpx; margin: 7rpx; }
</style>
