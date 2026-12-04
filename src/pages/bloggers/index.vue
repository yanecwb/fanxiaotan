<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import type { Blogger } from '../../../shared/domain'
import AppSearch from '../../components/AppSearch.vue'
import CreatorAvatar from '../../components/CreatorAvatar.vue'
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
const bloggers = ref(applyLocalBloggerOrder(getBloggerDirectory().bloggers))
const query = ref('')
const loading = ref(true)
const failed = ref(false)
const drag = ref<Drag>()
const scrollTarget = ref(0)
const keyword = computed(() => query.value.trim().normalize('NFKC').toLowerCase())
const visibleBloggers = computed(() => keyword.value
  ? bloggers.value.filter(({ name }) => name.normalize('NFKC').toLowerCase().includes(keyword.value))
  : bloggers.value)
const homeIds = computed(() => new Set(bloggers.value.slice(0, HOME_BLOGGER_COUNT).map(({ id }) => id)))

let bounds: GridBounds | undefined
let dragScroll: WechatMiniprogram.ScrollViewContext | undefined
let scrollTop = 0
let scrollTimer: ReturnType<typeof setInterval> | undefined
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
  active.targetIndex = Math.min(visibleBloggers.value.length - 1, index)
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
      rowHeight: grid.height / Math.ceil(visibleBloggers.value.length / columns),
      topInset: grid.top - viewport.top + scrollTop,
      maxScroll: Math.max(0, grid.bottom - viewport.bottom + scrollTop),
    }
    updateTarget()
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
}

function onScroll(event: { detail: { scrollTop: number } }) {
  scrollTop = event.detail.scrollTop
  updateTarget()
}

function cancelDrag() {
  if (scrollTimer) clearInterval(scrollTimer)
  scrollTimer = undefined
  if (dragScroll) dragScroll.scrollEnabled = true
  dragScroll = undefined
  bounds = undefined
  if (drag.value) lastDragEnd = Date.now()
  drag.value = undefined
}

function finishDrag(event: TouchEvent) {
  const active = drag.value
  if (!active) return
  const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === active.identifier)
  if (!touch) return
  moveDrag({ touches: [touch], changedTouches: [] })
  cancelDrag()

  const visible = [...visibleBloggers.value]
  const fromIndex = visible.findIndex(({ id }) => id === active.blogger.id)
  if (fromIndex < 0 || fromIndex === active.targetIndex) return
  const [moved] = visible.splice(fromIndex, 1)
  visible.splice(active.targetIndex, 0, moved)

  // 搜索时只调整当前可见博主占用的位置，保留其他博主的顺序。
  const visibleIds = new Set(visible.map(({ id }) => id))
  let nextVisible = 0
  const ordered = bloggers.value.map((blogger) => visibleIds.has(blogger.id) ? visible[nextVisible++] : blogger)
  try {
    saveLocalBloggerOrder(ordered)
    bloggers.value = ordered
  } catch {
    uni.showToast({ title: '排序保存失败，请重试', icon: 'none' })
  }
}

watch(keyword, async () => {
  cancelDrag()
  scrollTarget.value = scrollTop
  await nextTick()
  scrollTarget.value = 0
})
onLoad(loadBloggers)
onUnload(cancelDrag)
</script>

<template>
  <view class="directory-screen" @touchmove="moveDrag" @touchend="finishDrag" @touchcancel="cancelDrag">
    <RefreshStatus :active="loading && !!bloggers.length" />
    <view class="directory-header">
      <AppSearch v-model="query" placeholder="搜索博主名字" />
      <view v-if="bloggers.length" class="directory-guide">
        <text>{{ drag ? '拖到新位置后松手' : '长按头像拖动排序' }}</text>
        <text class="home-note">前 {{ HOME_BLOGGER_COUNT }} 位显示在首页</text>
      </view>
    </view>

    <scroll-view id="blogger-scroll" class="directory-scroll" scroll-y enhanced :scroll-top="scrollTarget"
      :show-scrollbar="false" @scroll="onScroll">
      <view v-if="loading && !bloggers.length" class="directory-grid" aria-label="正在加载博主">
        <view v-for="slot in HOME_BLOGGER_COUNT" :key="slot" class="directory-cell">
          <view class="directory-avatar-skeleton skeleton" /><view class="directory-name-skeleton skeleton" />
        </view>
      </view>
      <view v-else-if="visibleBloggers.length" id="blogger-grid" class="directory-grid">
        <button v-for="(blogger, index) in visibleBloggers" :key="blogger.id" class="directory-cell"
          :class="{ 'home-cell': homeIds.has(blogger.id), 'source-cell': drag?.blogger.id === blogger.id, 'drop-cell': drag?.targetIndex === index }"
          :aria-label="blogger.name" @click="selectBlogger(blogger)" @longpress="startDrag(blogger, index, $event)">
          <CreatorAvatar :blogger="blogger" />
          <text class="directory-name">{{ blogger.name }}</text>
        </button>
      </view>
      <view v-else class="state">
        <button v-if="failed" class="directory-retry" @click="loadBloggers">加载失败，点此重试</button>
        <text v-else>{{ keyword ? '没有找到相关博主' : '暂无已收录博主' }}</text>
      </view>
    </scroll-view>

    <view v-if="drag" class="directory-cell drag-preview" :style="{ left: drag.x + 'px', top: drag.y + 'px' }">
      <CreatorAvatar :blogger="drag.blogger" />
      <text class="directory-name">{{ drag.blogger.name }}</text>
    </view>
  </view>
</template>

<style scoped>
.directory-screen { display: flex; flex-direction: column; height: 100vh; box-sizing: border-box; background: var(--paper); padding-bottom: env(safe-area-inset-bottom); }
.directory-header { flex: none; padding: 20rpx 24rpx 10rpx; }
.directory-guide { display: flex; justify-content: space-between; align-items: center; gap: 12rpx; min-height: 64rpx; color: var(--muted); font-size: 23rpx; }
.home-note { flex-shrink: 0; padding: 5rpx 13rpx; border-radius: 99rpx; background: var(--brand-soft); color: var(--brand); font-size: 22rpx; }
.directory-scroll { flex: 1; height: 0; min-height: 0; }
.directory-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0 24rpx; }
.directory-cell { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 146rpx; padding: 0 5rpx; border-radius: 21rpx; box-sizing: border-box; background: transparent; color: var(--ink); line-height: 1.3; }
.directory-cell :deep(.avatar) { width: 88rpx; height: 88rpx; }
.directory-name { display: block; width: 100%; margin-top: 9rpx; color: inherit; font-size: 22rpx; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.home-cell { color: var(--brand); }
.drop-cell { box-shadow: inset 0 0 0 2rpx #B4777F; background: var(--brand-soft); }
.source-cell :deep(.avatar), .source-cell .directory-name { opacity: .35; }
.drag-preview { position: fixed; z-index: 2; width: 126rpx; height: 134rpx; pointer-events: none; transform: translate(-50%, -48%); background: var(--surface); color: var(--brand); box-shadow: 0 10rpx 30rpx rgba(115, 21, 29, .20); }
.directory-avatar-skeleton { width: 88rpx; height: 88rpx; border-radius: 50%; }
.directory-name-skeleton { width: 62%; height: 14rpx; margin: 13rpx 0 3rpx; border-radius: 7rpx; }
.directory-retry { display: inline-block; background: transparent; color: var(--brand); font-size: 26rpx; }
</style>
