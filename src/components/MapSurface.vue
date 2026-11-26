<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { Bounds } from '../../shared/domain'
import { cameraFrame, cameraStops, placeCovers, projectMapPoint, viewportCamera, type Anchor, type Camera } from '../../shared/map-layout'
import { cardGap, cardHeight, cardMarkerHeight, cardWidth, createCardMarker, pinHeight, pinWidth, type ShopMapCard } from '../lib/map-cover'

export interface Pin { id: number; title: string; lat: number; lng: number; city?: boolean; selected?: boolean; card?: ShopMapCard }
type ShopPin = Pin & { card: ShopMapCard }

const props = defineProps<{ pins: Pin[]; camera: Camera; minZoom: number; showNational: boolean; showLocation: boolean }>()
const emit = defineEmits<{ pick: [id: number]; regionStart: []; region: [zoom: number, bounds: Bounds]; national: []; locate: [] }>()
const instance = getCurrentInstance()?.proxy as { $scope?: WechatMiniprogram.Component.TrivialInstance } | undefined
const shopCardZoom = 11
const cardMarkers = ref<Record<number, string>>({})
const displayedCamera = shallowRef(props.camera)
const renderedPins = shallowRef<Pin[]>([])
const cardCache = new Map<string, string>()
const pendingCards = new Map<string, Promise<string | undefined>>()
const platform = wx.getDeviceInfo().platform
const nativeCamera = platform === 'ios' || platform === 'android'
type Corner = { latitude: number; longitude: number }
type NativeRegion = { northeast?: Corner; southwest?: Corner }
type Viewport = { zoom: number; bounds: Bounds; center?: Corner }
type CameraMove = { target: Camera; following?: Camera; native: boolean }
let map: WechatMiniprogram.MapContext
let disposed = false
let generation = 0
let moving = false
let viewport: Viewport | undefined
let cameraMove: CameraMove | undefined
let mapSize: { width: number; height: number } | undefined
let sizeRetries = 0
let pinTimer: ReturnType<typeof setTimeout> | undefined
let viewRevision = 0
let viewTimer: ReturnType<typeof setTimeout> | undefined

function pinIcon(pin: Pin) { return pin.selected ? '/static/pin-selected.png' : '/static/pin.png' }

function hasShopCard(pin: Pin): pin is ShopPin { return pin.card !== undefined }

function cardKey(pin: ShopPin) {
  const { name, address, photo, photoFileId } = pin.card
  return JSON.stringify([name, address, photoFileId || photo?.split('?')[0], pinIcon(pin)])
}

const markers = computed(() => renderedPins.value.map((pin) => {
  const card = cardMarkers.value[pin.id]
  return {
    id: pin.id, latitude: pin.lat, longitude: pin.lng,
    iconPath: card || pinIcon(pin),
    width: card ? cardWidth : (pin.city ? 16 : pinWidth),
    height: card ? cardMarkerHeight : (pin.city ? 16 : pinHeight),
    anchor: { x: 0.5, y: 1 }, zIndex: pin.selected ? 1000 : 1,
    label: pin.city || pin.selected && !card ? {
      content: pin.title, color: pin.city ? '#ffffff' : '#164b39', fontSize: 12, padding: 5,
      borderRadius: 7, bgColor: pin.city ? '#164b39' : '#fffefa', anchorX: -27, anchorY: -31,
    } : undefined,
  }
}))

function loadCardMarker(pin: ShopPin) {
  const key = cardKey(pin)
  const previous = pendingCards.get(key)
  if (previous) return previous
  const pending = createCardMarker(pin.card, pinIcon(pin)).then((path) => {
    if (disposed) return
    const oldest = cardCache.keys().next().value
    if (cardCache.size >= 60 && oldest) cardCache.delete(oldest)
    cardCache.set(key, path)
    return path
  }).catch(() => undefined).finally(() => pendingCards.delete(key))
  pendingCards.set(key, pending)
  return pending
}

function setCardMarkers(next: Record<number, string>) {
  const previous = cardMarkers.value
  const entries = Object.entries(next)
  if (entries.length === Object.keys(previous).length && entries.every(([id, path]) => previous[Number(id)] === path)) return
  cardMarkers.value = next
}

function freezePins() {
  ++generation
  if (pinTimer) clearTimeout(pinTimer)
}

function schedulePins(delay = 180, retry = false) {
  freezePins()
  if (!moving) pinTimer = setTimeout(() => { void layoutCards(retry) }, delay)
}

async function layoutCards(retry: boolean) {
  const revision = ++generation
  const nextPins = props.pins
  const view = viewport
  if (!view || view.zoom < shopCardZoom || !nextPins.some(hasShopCard)) {
    renderedPins.value = nextPins
    setCardMarkers({})
    return
  }
  const size = mapSize ?? await new Promise<{ width: number; height: number } | undefined>((resolve) => {
    const timer = setTimeout(() => resolve(undefined), 250)
    const query = wx.createSelectorQuery()
    if (instance?.$scope) query.in(instance.$scope)
    query.select('#explore-map-viewport').boundingClientRect((rect) => {
      clearTimeout(timer)
      resolve(rect || undefined)
    }).exec()
  })
  if (revision !== generation) return
  renderedPins.value = nextPins
  if (!size?.width || !size.height) {
    setCardMarkers({})
    if (sizeRetries++ < 2) schedulePins()
    return
  }
  sizeRetries = 0
  mapSize = size
  const { width, height } = size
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
      points.push({ id: pin.id, selected: pin.selected, x, y: y - pinHeight - cardGap })
    }
  }
  const shown = placeCovers(points, width, height, exclusions, cardWidth, cardHeight)
  const paths: Record<number, string> = {}
  const queued: ShopPin[] = []
  for (const id of shown) {
    const pin = candidates.get(id)!
    const path = cardCache.get(cardKey(pin))
    if (path) paths[id] = path
    else queued.push(pin)
  }
  setCardMarkers({ ...paths })
  let failed = false
  for (let offset = 0; offset < queued.length; offset += 3) {
    const batch = queued.slice(offset, offset + 3)
    const images = await Promise.all(batch.map(loadCardMarker))
    if (revision !== generation) return
    images.forEach((path, index) => {
      if (path) paths[batch[index].id] = path
      else failed = true
    })
    setCardMarkers({ ...paths })
  }
  if (failed && !retry) schedulePins(950, true)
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
  if (type !== 'end' || moving && !cameraMove && cause === 'update') return
  if (gesture && (!moving || cameraMove)) startGesture()
  const next = normalizedViewport(detail?.scale, detail?.region, detail?.centerLocation)
  if (next) finishViewport(next)
  else if (!cameraMove) scheduleRegion()
}

function resizeMap() {
  mapSize = undefined
  sizeRetries = 0
  schedulePins()
}

function pick(event: { detail: { markerId: number } }) { emit('pick', event.detail.markerId) }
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
  <view id="explore-map-viewport" class="map-viewport">
    <map id="native-explore-map" class="map-surface" :latitude="displayedCamera.lat" :longitude="displayedCamera.lng" :scale="displayedCamera.zoom"
      :min-scale="minZoom" :show-location="showLocation"
      :markers="markers" :enable-poi="true" :enable-rotate="false" :enable-overlooking="false"
      @markertap="pick" @labeltap="pick" @regionchange="region">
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
.map-viewport { width: 100%; height: 100%; }
.map-surface { display: block; position: relative; width: 100%; height: 100%; background: #cee3df; }
.map-actions { position: absolute; right: 14rpx; bottom: 51rpx; }
.map-action { width: 64rpx; height: 64rpx; margin-top: 4rpx; }
.action-icon { width: 50rpx; height: 50rpx; margin: 7rpx; }
</style>
