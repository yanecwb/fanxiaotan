<script setup lang="ts">
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Bounds } from '../../shared/domain'
import { placeCovers, projectMapPoint, type Anchor } from '../../shared/map-layout'

export interface Pin { id: number; title: string; lat: number; lng: number; city?: boolean; selected?: boolean; photoFileId?: string }
export interface Camera { lat: number; lng: number; zoom: number }

const props = defineProps<{ pins: Pin[]; camera: Camera; showNational: boolean }>()
const emit = defineEmits<{ pick: [id: number]; region: [zoom: number, bounds: Bounds]; national: []; locate: [] }>()
const instance = getCurrentInstance()?.proxy as { $scope?: WechatMiniprogram.Component.TrivialInstance } | undefined
const photoWidth = 60
const photoHeight = 45
const photoGap = 6
const pinWidth = 19
const pinHeight = 22
const coverStyle = { width: photoWidth + 'px', height: photoHeight + 'px' }
const photoPaths = ref<Record<string, string>>({})
const imageCache = new Map<string, string>()
let map: WechatMiniprogram.MapContext
let zoom = 3
let generation = 0
let moving = false
let bounds: Bounds | undefined
let pendingCamera: Camera | undefined = props.camera
let viewRevision = 0
let viewTimer: ReturnType<typeof setTimeout> | undefined

function coverKey(pin: Pin) {
  return pin.photoFileId + '/' + pin.lat + '/' + pin.lng
}

function coverPath(pin: Pin) {
  return !pin.city && pin.photoFileId ? photoPaths.value[coverKey(pin)] : undefined
}

const covers = computed(() => props.pins.flatMap((pin) => {
  const path = coverPath(pin)
  return path ? [{ id: pin.id, path }] : []
}))

const markers = computed(() => props.pins.map((pin) => {
  const photo = coverPath(pin)
  return {
    id: pin.id, latitude: pin.lat, longitude: pin.lng,
    iconPath: pin.selected ? '/static/pin-selected.png' : '/static/pin.png',
    width: pin.city ? 16 : pinWidth, height: pin.city ? 16 : pinHeight,
    anchor: { x: 0.5, y: 1 }, zIndex: pin.selected ? 1000 : 1,
    customCallout: photo ? { display: 'ALWAYS', anchorY: -photoGap } : undefined,
    label: pin.city || pin.selected && !photo ? {
      content: pin.title, color: pin.city ? '#ffffff' : '#164b39', fontSize: 12, padding: 5,
      borderRadius: 7, bgColor: pin.city ? '#164b39' : '#fffefa', anchorX: -27, anchorY: -31,
    } : undefined,
  }
}))

function download(fileID: string): Promise<string> {
  const old = imageCache.get(fileID)
  if (old) return Promise.resolve(old)
  return new Promise((resolve) => {
    wx.cloud.downloadFile({ fileID, success(response) {
      if (!response.tempFilePath) { resolve(''); return }
      if (imageCache.size >= 60) imageCache.delete(imageCache.keys().next().value!)
      imageCache.set(fileID, response.tempFilePath)
      resolve(response.tempFilePath)
    }, fail: () => resolve('') })
  })
}

async function layoutCovers() {
  const revision = ++generation
  const viewport = bounds
  if (!viewport || moving || pendingCamera) return
  const candidates = new Map(props.pins.filter((pin) => !pin.city && pin.photoFileId).slice(0, 60).map((pin) => [pin.id, pin]))
  if (zoom < 12 || !candidates.size) { photoPaths.value = {}; return }
  const size = await new Promise<{ width: number; height: number } | undefined>((resolve) => {
    const query = wx.createSelectorQuery()
    if (instance?.$scope) query.in(instance.$scope)
    query.select('#native-explore-map').boundingClientRect((rect) => resolve(rect || undefined)).exec()
  })
  if (!size || revision !== generation) return
  const { width, height } = size
  const points: Anchor[] = []
  const exclusions = [
    { left: width - 68, top: height - 142, right: width, bottom: height },
    { left: 0, top: height - 23, right: 100, bottom: height },
  ]
  for (const pin of props.pins) {
    const point = projectMapPoint(pin.lat, pin.lng, viewport, width, height)
    if (!point) continue
    const { x, y } = point
    exclusions.push({ left: x - pinWidth / 2, top: y - pinHeight, right: x + pinWidth / 2, bottom: y })
    if (candidates.has(pin.id)) points.push({ id: pin.id, selected: pin.selected, x, y: y - pinHeight - photoGap })
  }
  const shown = placeCovers(points, width, height, exclusions, photoWidth, photoHeight)
  const paths = await Promise.all(shown.map(async (id) => {
    const pin = candidates.get(id)!
    return [coverKey(pin), await download(pin.photoFileId!)] as const
  }))
  if (revision === generation) photoPaths.value = Object.fromEntries(paths.filter(([, path]) => path))
}

function readRegion(revision: number, attempt = 0) {
  if (!map || revision !== viewRevision) return
  const retry = () => {
    if (revision === viewRevision && attempt < 6) viewTimer = setTimeout(() => readRegion(revision, attempt + 1), 120)
  }
  map.getScale({ fail: retry, success: ({ scale }) => {
    if (revision !== viewRevision) return
    const target = pendingCamera
    if (target && Math.abs(scale - target.zoom) > 0.25) { retry(); return }
    map.getRegion({ fail: retry, success: ({ northeast, southwest }) => {
      if (revision !== viewRevision) return
      const next = { north: northeast.latitude, east: northeast.longitude, south: southwest.latitude, west: southwest.longitude }
      if (target) {
        const center = projectMapPoint(target.lat, target.lng, next, 1, 1)
        if (!center || Math.abs(center.x - 0.5) > 0.2 || Math.abs(center.y - 0.5) > 0.2) { retry(); return }
      }
      const changed = !bounds || zoom !== scale || bounds.north !== next.north || bounds.east !== next.east ||
        bounds.south !== next.south || bounds.west !== next.west
      pendingCamera = undefined
      moving = false
      bounds = next
      zoom = scale
      if (changed) emit('region', scale, next)
      void layoutCovers()
    } })
  } })
}

function scheduleRegion() {
  if (viewTimer) clearTimeout(viewTimer)
  const revision = ++viewRevision
  viewTimer = setTimeout(() => readRegion(revision), 100)
}

function region(event: { type: string; causedBy?: string; detail?: { type?: string; causedBy?: string } }) {
  const type = event.detail?.type || event.type
  const cause = event.detail?.causedBy || event.causedBy
  const gesture = cause === 'gesture' || cause === 'drag' || cause === 'scale' || (!cause && !pendingCamera)
  if (type === 'begin' && gesture) {
    ++viewRevision
    if (viewTimer) clearTimeout(viewTimer)
    pendingCamera = undefined
    moving = true
    ++generation
  }
  if (type === 'end') scheduleRegion()
}

function pick(event: { detail: { markerId: number } }) { emit('pick', event.detail.markerId) }
onMounted(() => { map = wx.createMapContext('native-explore-map', instance?.$scope); scheduleRegion() })
onBeforeUnmount(() => { ++viewRevision; ++generation; if (viewTimer) clearTimeout(viewTimer) })
watch(() => props.camera, (camera) => {
  pendingCamera = camera
  bounds = undefined
  ++generation
  scheduleRegion()
}, { flush: 'post' })
watch(() => props.pins, () => { void layoutCovers() }, { flush: 'post' })
</script>

<template>
  <map id="native-explore-map" class="map-surface" :latitude="camera.lat" :longitude="camera.lng" :scale="camera.zoom"
    :markers="markers" :enable-poi="true" :enable-rotate="false" :enable-overlooking="false"
    @markertap="pick" @labeltap="pick" @callouttap="pick" @regionchange="region">
    <cover-view slot="callout">
      <cover-view v-for="cover in covers" :key="cover.id" :marker-id="cover.id">
        <cover-image class="shop-cover" :style="coverStyle" :src="cover.path" />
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
</template>

<style scoped>
.map-surface { display: block; position: relative; width: 100%; height: 100%; background: #cee3df; }
.shop-cover { border-radius: 5px; }
.map-actions { position: absolute; right: 14rpx; bottom: 51rpx; }
.map-action { width: 64rpx; height: 64rpx; margin-top: 4rpx; }
.action-icon { width: 50rpx; height: 50rpx; margin: 7rpx; }
</style>
