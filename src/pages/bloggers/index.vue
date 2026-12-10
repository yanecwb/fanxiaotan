<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import type { Blogger } from '../../../shared/domain'
import BloggerTile from '../../components/BloggerTile.vue'
import EmptyState from '../../components/EmptyState.vue'
import RefreshStatus from '../../components/RefreshStatus.vue'
import { applyLocalBloggerOrder, getBloggerDirectory, HOME_BLOGGER_COUNT, loadBloggerDirectory, saveLocalBloggerOrder } from '../../lib/blogger-directory'

type TouchPoint = { identifier: number; clientX: number; clientY: number }
type TouchEvent = { touches: ArrayLike<TouchPoint>; changedTouches: ArrayLike<TouchPoint> }
type Drag = { blogger: Blogger; identifier: number; x: number; y: number; targetIndex: number }
type GridBounds = {
  top: number
  bottom: number
  left: number
  width: number
  rowHeight: number
  topInset: number
  maxScroll: number
}

const columns = 5
const bloggers = shallowRef(applyLocalBloggerOrder(getBloggerDirectory().bloggers))
const loading = ref(true)
const failed = ref(false)
const drag = shallowRef<Drag>()
const dragPreview = shallowRef({ left: '', top: '' })
const dropIndex = ref(-1)
const scrollTarget = ref(0)
const homeIds = computed(() => new Set(bloggers.value.slice(0, HOME_BLOGGER_COUNT).map(({ id }) => id)))

let bounds: GridBounds | undefined
let dragScroll: WechatMiniprogram.ScrollViewContext | undefined
let scrollTop = 0
let scrollTimer: ReturnType<typeof setInterval> | undefined
let previewTimer: ReturnType<typeof setTimeout> | undefined
let lastDragEnd = 0

async function loadBloggers() {
  loading.value = true
  failed.value = false
  try {
    const directory = await loadBloggerDirectory()
    bloggers.value = applyLocalBloggerOrder(directory.bloggers)
  } catch { failed.value = true }
  finally { loading.value = false }
}

function selectBlogger(blogger: Blogger) {
  if (drag.value || Date.now() - lastDragEnd < 300) return
  uni.$emit('select-blogger', blogger)
  uni.navigateBack({
    fail: () => uni.reLaunch({
      url: '/pages/map/index?bloggerId=' + encodeURIComponent(blogger.id) + '&bloggerName=' + encodeURIComponent(blogger.name),
    }),
  })
}

function updateTarget() {
  const active = drag.value
  if (!active || !bounds) return
  const column = Math.floor((active.x - bounds.left) / (bounds.width / columns))
  const row = Math.floor((active.y - bounds.top - bounds.topInset + scrollTop) / bounds.rowHeight)
  const index = Math.max(0, row) * columns + Math.min(columns - 1, Math.max(0, column))
  active.targetIndex = Math.min(bloggers.value.length - 1, index)
}

function paintDragPreview() {
  const active = drag.value
  if (!active) return
  const left = active.x + 'px'
  const top = active.y + 'px'
  if (dragPreview.value.left !== left || dragPreview.value.top !== top) dragPreview.value = { left, top }
  dropIndex.value = active.targetIndex
}

function scheduleDragPreview() {
  if (previewTimer !== undefined) return
  previewTimer = setTimeout(() => {
    previewTimer = undefined
    paintDragPreview()
  }, 24)
}

function scrollAtEdge() {
  const active = drag.value
  if (!active || !bounds) return
  const edge = Math.min(56, (bounds.bottom - bounds.top) / 4)
  const distanceUp = active.y - bounds.top
  const distanceDown = bounds.bottom - active.y
  const distance = Math.min(distanceUp, distanceDown)
  if (distance >= edge) return
  const step = Math.ceil(18 * Math.min(1, (edge - distance) / edge))
  const next = Math.max(0, Math.min(bounds.maxScroll, scrollTop + (distanceUp < distanceDown ? -step : step)))
  if (next === scrollTop) return
  if (dragScroll) dragScroll.scrollTo({ top: next, animated: false })
  else scrollTarget.value = next
}

function startDrag(blogger: Blogger, index: number, event: TouchEvent) {
  const touch = event.touches[0] || event.changedTouches[0]
  if (!touch || drag.value) return
  drag.value = { blogger, identifier: touch.identifier, x: touch.clientX, y: touch.clientY, targetIndex: index }
  paintDragPreview()
  const active = drag.value
  const selector = uni.createSelectorQuery()
  selector.select('#blogger-scroll').fields({ rect: true, size: true, scrollOffset: true, node: true }, () => {})
  selector.select('#blogger-grid').boundingClientRect()
  selector.exec(([viewport, grid]) => {
    if (drag.value !== active || !viewport?.height || !grid?.height) return
    if (viewport.node?.scrollTo) {
      dragScroll = viewport.node
      viewport.node.scrollEnabled = false
    }
    scrollTop = viewport.scrollTop
    bounds = {
      top: viewport.top, bottom: viewport.bottom, left: grid.left, width: grid.width,
      rowHeight: grid.height / Math.ceil(bloggers.value.length / columns),
      topInset: grid.top - viewport.top + scrollTop,
      maxScroll: Math.max(0, grid.bottom - viewport.bottom + scrollTop),
    }
    updateTarget()
    scheduleDragPreview()
    scrollTimer = setInterval(scrollAtEdge, 32)
  })
}

function moveDrag(event: TouchEvent) {
  const active = drag.value
  if (!active) return
  const touch = Array.from(event.touches).find(({ identifier }) => identifier === active.identifier)
  if (!touch) return
  active.x = touch.clientX
  active.y = touch.clientY
  updateTarget()
  scheduleDragPreview()
}

function onScroll(event: { detail: { scrollTop: number } }) {
  scrollTop = event.detail.scrollTop
  updateTarget()
  if (drag.value) scheduleDragPreview()
}

function cancelDrag() {
  if (scrollTimer) clearInterval(scrollTimer)
  scrollTimer = undefined
  if (previewTimer !== undefined) clearTimeout(previewTimer)
  previewTimer = undefined
  if (dragScroll) dragScroll.scrollEnabled = true
  dragScroll = undefined
  bounds = undefined
  if (drag.value) lastDragEnd = Date.now()
  drag.value = undefined
  dropIndex.value = -1
}

function finishDrag(event: TouchEvent) {
  const active = drag.value
  if (!active) return
  const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === active.identifier)
  if (!touch) return
  moveDrag({ touches: [touch], changedTouches: [] })
  cancelDrag()

  const ordered = [...bloggers.value]
  const fromIndex = ordered.findIndex(({ id }) => id === active.blogger.id)
  if (fromIndex < 0 || fromIndex === active.targetIndex) return
  const [moved] = ordered.splice(fromIndex, 1)
  ordered.splice(active.targetIndex, 0, moved)
  try {
    saveLocalBloggerOrder(ordered)
    bloggers.value = ordered
  } catch {
    uni.showToast({ title: '排序保存失败，请重试', icon: 'none' })
  }
}

onLoad(loadBloggers)
onUnload(cancelDrag)
</script>

<template>
  <view class="directory-screen" @touchmove="moveDrag" @touchend="finishDrag" @touchcancel="cancelDrag">
    <RefreshStatus :active="loading && !!bloggers.length" />
    <view v-if="bloggers.length" class="directory-guide">
      <text>{{ drag ? '拖到新位置后松手' : '长按头像拖动排序' }}</text>
      <text class="home-note">前 {{ HOME_BLOGGER_COUNT }} 位显示在首页</text>
    </view>

    <scroll-view id="blogger-scroll" class="directory-scroll" scroll-y enhanced :scroll-top="scrollTarget"
      :show-scrollbar="false" @scroll="onScroll">
      <view v-if="loading && !bloggers.length" class="blogger-grid directory-grid" aria-label="正在加载博主">
        <BloggerTile v-for="slot in HOME_BLOGGER_COUNT" :key="slot" />
      </view>
      <view v-else-if="bloggers.length" id="blogger-grid" class="blogger-grid directory-grid">
        <button v-for="(blogger, index) in bloggers" :key="blogger.id" class="blogger-grid-button"
          :class="{ 'home-cell': homeIds.has(blogger.id), 'source-cell': drag?.blogger.id === blogger.id, 'drop-cell': dropIndex === index }"
          :aria-label="blogger.name" @click="selectBlogger(blogger)" @longpress="startDrag(blogger, index, $event)">
          <BloggerTile :blogger="blogger" />
        </button>
      </view>
      <view v-else-if="failed" class="state">
        <button class="directory-retry" @click="loadBloggers">加载失败，点此重试</button>
      </view>
      <EmptyState v-else title="暂无已收录博主" />
    </scroll-view>

    <view v-if="drag" class="drag-preview" :style="dragPreview">
      <BloggerTile :blogger="drag.blogger" />
    </view>
  </view>
</template>

<style scoped>
.directory-screen { display: flex; flex-direction: column; height: 100vh; box-sizing: border-box; background: var(--paper); padding-bottom: env(safe-area-inset-bottom); }
.directory-guide { display: flex; flex: none; justify-content: space-between; align-items: center; gap: 12rpx; min-height: 64rpx; padding: 20rpx 24rpx 10rpx; color: var(--muted); font-size: 23rpx; }
.home-note { flex-shrink: 0; padding: 5rpx 13rpx; border-radius: 99rpx; background: var(--brand-soft); color: var(--brand); font-size: 22rpx; }
.directory-scroll { flex: 1; height: 0; min-height: 0; }
.directory-grid { margin: 0 24rpx; }
.home-cell { color: var(--brand); }
.drop-cell { box-shadow: inset 0 0 0 2rpx #B4777F; background: var(--brand-soft); }
.source-cell :deep(.blogger-tile) { opacity: .35; }
.drag-preview { position: fixed; z-index: 2; width: 126rpx; pointer-events: none; transform: translate(-50%, -48%); border-radius: 21rpx; background: var(--surface); color: var(--brand); box-shadow: 0 10rpx 30rpx rgba(115, 21, 29, .20); }
.directory-retry { display: inline-block; background: transparent; color: var(--brand); font-size: 26rpx; }
</style>
