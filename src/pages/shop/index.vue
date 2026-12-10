<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { onLoad, onPageScroll, onResize, onShareAppMessage, onShow } from '@dcloudio/uni-app'
import type { Comment, MiniProgramTarget, Offer, PageResult, ShopDetail, VisitRatings } from '../../../shared/domain'
import { chinaDate, chinaDateTime, verificationLabels, visitRatingLabels, visitRatingSources } from '../../../shared/domain'
import { distanceInMeters, formatDistance } from '../../../shared/geo-distance'
import AppButton from '../../components/AppButton.vue'
import CardWaterfall from '../../components/CardWaterfall.vue'
import EmptyState from '../../components/EmptyState.vue'
import VideoCard from '../../components/VideoCard.vue'
import VideoCover from '../../components/VideoCover.vue'
import RefreshStatus from '../../components/RefreshStatus.vue'
import UserAvatar from '../../components/UserAvatar.vue'
import { api, errorMessage } from '../../lib/api'
import { markSectionsChanged, publicCatalogRevision, sectionRevision } from '../../lib/content-revisions'
import { userPosition } from '../../lib/user-location'
import { retainSignedImageUrl } from '../../lib/image-source'
import { mergePageRows } from '../../lib/paged-records'
import { backToExplore } from '../../lib/public-navigation'

const shop = shallowRef<ShopDetail>()
const cover = computed(() => shop.value?.photo || shop.value?.images[0] || '')
const shopCategories = computed(() => {
  const categories = shop.value?.categoryPath
  return categories?.length ? categories : shop.value?.category ? [shop.value.category] : []
})
const hasVisitRatings = computed(() => shop.value?.videos.some(({ visitRatings }) => visitRatings?.blogger || visitRatings?.audience))
const distance = computed(() => userPosition.value && shop.value
  ? formatDistance(distanceInMeters(userPosition.value, shop.value)) : '')
const { windowWidth, statusBarHeight } = wx.getWindowInfo()
const capsule = wx.getMenuButtonBoundingClientRect()
const toolbarTop = capsule.top || (statusBarHeight ?? 20) + 4
const toolbarRowHeight = capsule.height || 32
const toolbarSpace = toolbarTop + toolbarRowHeight
const toolbarStyle = {
  paddingTop: toolbarTop + 'px',
  paddingRight: (capsule.left > 0 ? windowWidth - capsule.left + 8 : 110) + 'px',
}
const toolbarOpacity = ref(0)
let toolbarFadeEnd = 0
let pageScrollTop = 0
let darkStatusText = false
const favorite = ref<boolean>()
const favoriteSaving = ref(false)
const pageError = ref('')
const showSkeleton = computed(() => !shop.value && !pageError.value)
const comments = shallowRef<Comment[]>([])
const cursor = ref<number | null>(0)
const commentsLoading = ref(false)
const commentError = ref('')
const comment = ref('')
const sending = ref(false)
let shopId = ''
let nonce = ''
let nonceBody = ''
const imageRefreshInterval = 10 * 60 * 1000
const detailLoading = ref(false)
let detailLoadedAt = 0
let loadedDetailRevision = 0
let requestedCommentsRevision = commentsRevision()
let loadedFavoriteRevision = sectionRevision('favorites')

function detailRevision() {
  return publicCatalogRevision() + sectionRevision('offers')
}

function commentsRevision() {
  return sectionRevision('comments') + sectionRevision('profiles')
}

function visitRatingRows(ratings: VisitRatings) {
  return visitRatingSources.flatMap(({ key, label }) => {
    const level = ratings[key]
    return level ? [{ key, label, level, name: visitRatingLabels[level] }] : []
  })
}

async function toggleFavorite() {
  if (!shop.value || favoriteSaving.value) return
  if (favorite.value === undefined) {
    wx.showToast({ title: '正在重新读取收藏状态', icon: 'none' })
    void load()
    return
  }
  favoriteSaving.value = true
  try {
    const result = await api<{ favorite: boolean }>('setShopFavorite', { shopId, favorite: !favorite.value })
    favorite.value = result.favorite
    markSectionsChanged('favorites')
    loadedFavoriteRevision = sectionRevision('favorites')
    wx.showToast({ title: result.favorite ? '已收藏' : '已取消收藏', icon: 'none' })
  } catch (failure) { wx.showToast({ title: errorMessage(failure), icon: 'none' }) }
  finally { favoriteSaving.value = false }
}

async function load() {
  if (!shopId || detailLoading.value) return
  const firstLoad = !shop.value
  const revision = detailRevision()
  detailLoading.value = true
  pageError.value = ''
  try {
    const beforeComments = commentsRevision()
    const favoritesRevision = sectionRevision('favorites')
    const detail = await api<ShopDetail>('getShopDetail', { id: shopId, includeComments: firstLoad, includeFavorite: true })
    if (detail.favorite !== undefined && !favoriteSaving.value && favoritesRevision === sectionRevision('favorites')) {
      favorite.value = detail.favorite
      loadedFavoriteRevision = favoritesRevision
    }
    if (shop.value) {
      detail.photo = retainSignedImageUrl(detail.photo, shop.value.photo)
      const images = new Map(shop.value.images.map((url) => [url.split('?')[0], url]))
      detail.images = detail.images.map((url) => retainSignedImageUrl(url, images.get(url.split('?')[0])))
      const videos = new Map(shop.value.videos.map((video) => [video.id, video]))
      for (const video of detail.videos) {
        const previous = videos.get(video.id)
        video.cover = retainSignedImageUrl(video.cover, previous?.cover)
        if (video.blogger && previous?.blogger?.id === video.blogger.id) {
          video.blogger.avatar = retainSignedImageUrl(video.blogger.avatar, previous.blogger.avatar)
        }
      }
      const offers = new Map(shop.value.offers.map((offer) => [offer.id, offer.photo]))
      for (const offer of detail.offers) offer.photo = retainSignedImageUrl(offer.photo, offers.get(offer.id))
    }
    shop.value = detail
    detailLoadedAt = Date.now()
    loadedDetailRevision = revision
    if (firstLoad) {
      if (detail.comments && beforeComments === commentsRevision()) {
        comments.value = detail.comments.rows
        cursor.value = detail.comments.next
        requestedCommentsRevision = beforeComments
      } else void loadComments(true)
    }
  }
  catch (failure) { pageError.value = errorMessage(failure) }
  finally { detailLoading.value = false }
}
async function loadComments(reset = false) {
  if (commentsLoading.value || (!reset && cursor.value === null)) return
  const revision = commentsRevision()
  commentsLoading.value = true
  commentError.value = ''
  try {
    const data = await api<PageResult<Comment>>('listComments', { shopId, cursor: reset ? 0 : cursor.value })
    const previous = new Map(comments.value.map((item) => [item.id, item.author?.avatar]))
    for (const item of data.rows) if (item.author) item.author.avatar = retainSignedImageUrl(item.author.avatar, previous.get(item.id))
    comments.value = reset ? data.rows : mergePageRows(comments.value, data.rows)
    cursor.value = data.next
    if (reset) requestedCommentsRevision = revision
  } catch (failure) { commentError.value = errorMessage(failure) }
  finally { commentsLoading.value = false }
}

async function submitComment() {
  const body = comment.value.trim()
  if (sending.value || !body) return
  if (nonceBody !== body) { nonceBody = body; nonce = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) }
  sending.value = true
  try {
    await api('submitComment', { shopId, body, requestId: nonce })
    const revision = commentsRevision()
    markSectionsChanged('comments')
    if (requestedCommentsRevision === revision) requestedCommentsRevision = commentsRevision()
    comment.value = ''
    nonceBody = ''
    wx.showToast({ title: '评论已提交审核', icon: 'success' })
  } catch (failure) { wx.showToast({ title: errorMessage(failure), icon: 'none' }) }
  finally { sending.value = false }
}

function preview(current: string) { if (shop.value?.images.length) wx.previewImage({ current, urls: shop.value.images }) }
function navigate() {
  const item = shop.value
  if (item) wx.openLocation({ latitude: item.lat, longitude: item.lng, name: item.name, address: item.address, scale: 17 })
}
function call() { if (shop.value?.phone) wx.makePhoneCall({ phoneNumber: shop.value.phone }) }
function openPlatformPage({ appId, path }: MiniProgramTarget, error: string) {
  const target = /^(#|[a-z][a-z\d+.-]*:)/i.test(path) ? { shortLink: path } : { appId, path }
  wx.navigateToMiniProgram({ ...target, fail: ({ errMsg }) => {
    if (!errMsg.includes('cancel')) wx.showToast({ title: error, icon: 'none' })
  } })
}
function buy(offer: Offer) {
  if (offer.expireAt && Date.parse(offer.expireAt + 'T23:59:59+08:00') <= Date.now()) { wx.showToast({ title: '套餐已过期', icon: 'none' }); void load(); return }
  openPlatformPage(offer, '暂时无法打开团购')
}
function openPlatformShop() {
  if (shop.value?.platformShop) openPlatformPage(shop.value.platformShop, '暂时无法打开平台店铺')
}
function feedback() {
  if (shop.value) wx.navigateTo({ url: '/pages/submit/index?kind=feedback&id=' + encodeURIComponent(shopId) + '&name=' + encodeURIComponent(shop.value.name) })
}
function updateToolbarOpacity() {
  if (!toolbarFadeEnd) return
  const opacity = pageScrollTop >= toolbarFadeEnd ? 1 : 0
  if (toolbarOpacity.value === opacity) return
  toolbarOpacity.value = opacity
  const darkText = opacity >= 0.625
  if (darkText === darkStatusText) return
  darkStatusText = darkText
  wx.setNavigationBarColor({
    frontColor: darkText ? '#000000' : '#ffffff',
    backgroundColor: darkText ? '#ffffff' : '#48272A',
  })
}
function measureToolbarFade() {
  if (!shop.value) return
  const query = wx.createSelectorQuery()
  query.select('#shop-summary').boundingClientRect()
  query.selectViewport().scrollOffset()
  query.exec(([summary, viewport]) => {
    if (!summary || !viewport) return
    toolbarFadeEnd = Math.max(1, summary.top + viewport.scrollTop - toolbarSpace)
    updateToolbarOpacity()
  })
}
watch([() => shop.value?.images.length, pageError], () => {
  void nextTick(measureToolbarFade)
})
onResize(measureToolbarFade)
onPageScroll(({ scrollTop }) => {
  pageScrollTop = scrollTop
  updateToolbarOpacity()
})
onLoad((options) => {
  shopId = options?.id || ''
  if (shopId) void load()
  else pageError.value = '缺少店铺编号'
})
onShareAppMessage(() => ({
  title: shop.value?.name || '饭小探',
  path: '/pages/shop/index?id=' + encodeURIComponent(shopId),
  ...(cover.value ? { imageUrl: cover.value } : {}),
}))
onShow(() => {
  if (!shop.value) return
  if (detailRevision() !== loadedDetailRevision || Date.now() - detailLoadedAt >= imageRefreshInterval ||
    sectionRevision('favorites') !== loadedFavoriteRevision) void load()
  if (commentsRevision() !== requestedCommentsRevision) void loadComments(true)
})
</script>

<template>
  <view class="shop-page">
    <RefreshStatus :active="!!shop && (detailLoading || commentsLoading)" />
    <view class="shop-toolbar" :style="toolbarStyle">
      <view class="toolbar-background" :style="{ opacity: toolbarOpacity }" aria-hidden="true" />
      <view class="toolbar-row" :style="{ height: toolbarRowHeight + 'px' }">
        <button class="tool-button back-button" aria-label="返回" @click="backToExplore">
          <image style="width: 36rpx; height: 36rpx;" src="/static/back.png" mode="aspectFit" />
        </button>
        <view v-if="shop" class="toolbar-actions">
          <button class="tool-button" :class="{ 'tool-busy': favoriteSaving }" :aria-busy="favoriteSaving"
            :aria-label="favorite ? '取消收藏' : '收藏'" @click="toggleFavorite">
            <view v-if="favoriteSaving" class="favorite-spinner spin-around" aria-hidden="true" />
            <image v-else :src="favorite ? '/static/collect_active.png' : '/static/collect.png'" mode="aspectFit" />
          </button>
          <button class="tool-button" aria-label="转发" open-type="share">
            <image style="width: 36rpx; height: 36rpx;" src="/static/share.png" mode="aspectFit" />
          </button>
          <button class="tool-button" aria-label="纠错反馈" @click="feedback">
            <image style="width: 36rpx; height: 36rpx;" src="/static/feedback.png" mode="aspectFit" />
          </button>
        </view>
      </view>
    </view>
    <view class="shop-hero" :class="{ 'hero-loading': showSkeleton }" :style="{ paddingTop: toolbarSpace + 'px' }">
      <image v-if="cover" class="hero-cover" :src="cover" mode="aspectFill" aria-hidden="true" />
      <view v-if="shop?.images.length" class="gallery">
        <scroll-view scroll-x enhanced :show-scrollbar="false" class="gallery-scroll" aria-label="店铺相册">
          <view class="gallery-track" :class="{ single: shop.images.length === 1 }">
            <button v-for="(photo, index) in shop.images" :key="index" class="gallery-frame"
              :aria-label="'预览店铺图片 ' + (index + 1)" @click="preview(photo)">
              <image :src="photo" mode="aspectFill" :lazy-load="index > 2" />
            </button>
          </view>
        </scroll-view>
        <button class="album-button" @click="preview(shop.images[0])">
          <text>相册 {{ shop.images.length }}</text><up-icon name="arrow-right" color="#FFFEFA" size="10" />
        </button>
      </view>
      <view v-else-if="showSkeleton" class="gallery gallery-skeleton" aria-hidden="true">
        <view class="gallery-track">
          <view v-for="slot in 3" :key="slot" class="gallery-frame skeleton" />
        </view>
      </view>
    </view>

    <view v-if="showSkeleton" class="content-shell shop-content" aria-label="正在加载店铺详情">
      <view class="store-summary">
        <view class="skeleton skeleton-shop-title" />
        <view class="headline-details">
          <view class="shop-meta">
            <view v-for="slot in 3" :key="slot" class="skeleton skeleton-tag" />
          </view>
        </view>
        <view class="business-hours"><view class="skeleton skeleton-line" /></view>
        <view class="location-row">
          <view class="skeleton skeleton-line skeleton-address" />
          <view v-for="slot in 2" :key="slot" class="skeleton skeleton-control" />
        </view>
      </view>
      <view class="detail-card">
        <view class="skeleton skeleton-heading" />
        <view class="skeleton skeleton-line" />
      </view>
      <view class="detail-card">
        <view class="skeleton skeleton-heading" />
        <view class="video-grid">
          <view v-for="slot in 2" :key="slot" class="skeleton-video">
            <view class="skeleton skeleton-video-cover" />
            <view class="skeleton skeleton-line" />
          </view>
        </view>
      </view>
    </view>
    <view v-else-if="!shop" class="state">
      <up-alert type="error" :description="pageError" show-icon />
      <AppButton v-if="shopId" class="detail-action" variant="secondary" @click="load">重试</AppButton>
    </view>
    <view v-else class="content-shell shop-content">
      <view v-if="pageError" class="detail-card">
        <up-alert type="error" :description="pageError" show-icon />
        <AppButton variant="secondary" size="small" @click="load">重新加载</AppButton>
      </view>
      <view id="shop-summary" class="store-summary">
        <text class="shop-title">{{ shop.name }}</text>
        <view class="headline-details">
          <view class="shop-meta">
            <view v-if="shop.rating != null" class="rating">
              <up-icon name="star-fill" color="#AB4D39" size="14" />
              <text>{{ shop.rating.toFixed(1) }}</text><text class="rating-unit">分</text>
            </view>
            <text v-else class="unrated">暂无评分</text>
            <text v-for="(category, index) in shopCategories" :key="index" class="meta-tag"
              :class="{ 'meta-category-child': index > 0 }">{{ category }}</text>
            <text class="meta-tag" :class="{ suspect: shop.verifyStatus === 'suspect' }">{{ verificationLabels[shop.verifyStatus] }}</text>
          </view>
          <text v-if="shop.avgPrice != null" class="average-price">¥{{ shop.avgPrice }}<text class="price-unit">/人</text></text>
        </view>
        <view v-if="shop.hours || shop.verifyTime" class="business-hours">
          <view v-if="shop.hours" class="hours-line"><text class="hours-label">营业时间</text><text>{{ shop.hours }}</text></view>
          <text v-if="shop.verifyTime" class="micro">最近核验 {{ chinaDate(shop.verifyTime) }}</text>
        </view>
        <view class="location-row">
          <button class="address-button" aria-label="查看店铺位置" @click="navigate">
            <view class="address-copy">
              <text v-if="distance" class="distance">距你 {{ distance }}</text>
              <text class="address">{{ shop.city }} · {{ shop.address }}</text>
            </view>
          </button>
          <button class="utility-button" @click="navigate">
            <view class="utility-icon"><image class="navigation-icon" src="/static/navigation.png" mode="aspectFit" /></view>
          </button>
          <button v-if="shop.phone" class="utility-button" @click="call">
            <view class="utility-icon"><image class="navigation-icon" src="/static/call_phone.png" mode="aspectFit" /></view>
          </button>
        </view>
      </view>

      <view class="detail-card">
        <view class="deals-heading">
          <view class="section-title">{{ !shop.offers.length && shop.platformShop ? '平台店铺' : '推荐团购' }}</view>
          <AppButton v-if="shop.platformShop" size="small" variant="secondary" @click="openPlatformShop">
            <view class="platform-shop-button"><image src="/static/shop-application.png" mode="aspectFit" aria-hidden="true" /><text>门店</text></view>
          </AppButton>
        </view>
        <EmptyState v-if="!shop.offers.length && !shop.platformShop" compact title="暂无团购信息" />
        <view v-for="offer in shop.offers" :key="offer.id" class="offer">
          <view v-if="offer.photo || offer.photoFileId" class="offer-thumb">
            <VideoCover :url="offer.photo" :file-id="offer.photoFileId" lazy />
          </view>
          <view class="offer-info">
            <text class="offer-name">{{ offer.title }}</text>
            <view class="offer-prices">
              <text class="price">¥{{ offer.price }}</text>
              <text v-if="offer.originalPrice != null" class="offer-original-price">¥{{ offer.originalPrice }}</text>
            </view>
          </view>
          <AppButton size="small" @click="buy(offer)">查看</AppButton>
        </view>
      </view>
      <view class="detail-card">
        <view class="section-title">他们来过这里</view>
        <text v-if="hasVisitRatings" class="visit-rating-note">等级由运营根据视频及评论区整理</text>
        <CardWaterfall :items="shop.videos">
          <template #default="{ item }">
            <VideoCard :video="item">
              <template #details>
                <view v-if="item.visitRatings" class="video-visit-ratings">
                  <view v-for="rating in visitRatingRows(item.visitRatings)" :key="rating.key" class="video-visit-rating">
                    <text>{{ rating.label }}:</text>
                    <text class="visit-rating-badge" :class="'rating-level-' + rating.level">{{ rating.name }}</text>
                  </view>
                </view>
              </template>
            </VideoCard>
          </template>
        </CardWaterfall>
      </view>
      <view class="detail-card">
        <view class="section-title">评论</view>
        <up-textarea v-model="comment" :maxlength="300" height="76" placeholder="聊聊你的到店体验" count />
        <view class="comment-actions">
          <AppButton class="comment-submit" size="small" full-width :loading="sending" :disabled="sending || !comment.trim()" @click="submitComment">提交评论</AppButton>
        </view>
        <view v-for="entry in comments" :key="entry.id" class="comment-row">
          <view class="comment-byline">
            <UserAvatar :src="entry.author?.avatar" size="64rpx" lazy />
            <view class="comment-author">
              <text class="comment-nickname">{{ entry.author?.nickname || '饭友' }}</text>
              <text class="micro">{{ chinaDateTime(entry.createdAt) }}</text>
            </view>
          </view>
          <text>{{ entry.body }}</text>
        </view>
        <view v-if="commentsLoading && !comments.length" class="comment-row" aria-label="正在加载评论">
          <view class="skeleton skeleton-line" />
          <view class="skeleton skeleton-line skeleton-comment" />
        </view>
        <AppButton v-else-if="commentError" variant="quiet" size="small" @click="loadComments(!comments.length)">{{ commentError }} · 重试</AppButton>
        <EmptyState v-else-if="!comments.length" compact title="暂无评论" />
        <up-loadmore v-else-if="cursor !== null" :status="commentsLoading ? 'loading' : 'loadmore'" loadmore-text="查看更多评论" @loadmore="loadComments()" />
      </view>
    </view>
  </view>
</template>

<style scoped>
.shop-page { min-height: 100vh; background: var(--paper); }
.shop-hero { position: relative; overflow: hidden; min-height: 144rpx; padding-bottom: 50rpx;}
.hero-cover { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; }
.hero-cover { filter: blur(19px); transform: scale(1.16); }
.shop-toolbar { position: fixed; z-index: 30; top: 0; right: 0; left: 0; padding-left: 24rpx; }
.toolbar-background { position: absolute; inset: 0; background: #fff; pointer-events: none; transition: opacity 300ms ease-out; }
.toolbar-row { position: relative; display: flex; justify-content: space-between; align-items: center; }
.toolbar-actions { display: flex; gap: 12rpx; }
.tool-button { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; min-width: 0; padding: 2rpx; border: 1px solid rgba(255, 254, 250, .15); border-radius: 50%; background: rgba(44, 29, 27, .33); line-height: 1; }
.tool-busy { pointer-events: none; }
.favorite-spinner { box-sizing: border-box; width: 36rpx; height: 36rpx; border: 2px solid rgba(255, 255, 255, .38); border-top-color: #fff; border-radius: 50%; }
.tool-button.button-hover, .album-button.button-hover { background: rgba(49, 28, 28, .82); }
.gallery { position: relative; margin-top: 25rpx; }
.gallery-scroll { width: 100%; white-space: nowrap; }
.gallery-track { display: inline-flex; align-items: center; gap: 9rpx; padding: 0 20rpx; box-sizing: border-box; }
.gallery-track.single { display: flex; width: 100%; }
.gallery-frame { flex: none; width: 242rpx; height: 192rpx; overflow: hidden; padding: 0; border-radius: 17rpx; background: rgba(255, 250, 246, .14); }
.single .gallery-frame { width: 100%; height: 218rpx; }
.gallery-frame image { display: block; width: 100%; height: 100%; }
.album-button { position: absolute; right: 31rpx; bottom: 13rpx; display: flex; align-items: center; gap: 5rpx; padding: 0 15rpx; border-radius: 24rpx; background: rgba(38, 23, 23, .72); color: #FFFEFA; font-size: 22rpx; line-height: 41rpx; }
.shop-content { position: relative; margin-top: -28rpx; padding: 0 20rpx calc(24rpx + env(safe-area-inset-bottom)); border-radius: 32rpx 32rpx 0 0; background: var(--paper); }
.store-summary { margin: 0 -20rpx 16rpx; padding: 24rpx 26rpx 20rpx; border-radius: 32rpx 32rpx 23rpx 23rpx; background: var(--surface); }
.shop-title { display: block; color: var(--ink); font-size: 40rpx; font-weight: 820; line-height: 1.28; overflow-wrap: anywhere; }
.headline-details, .shop-meta { display: flex; align-items: center; gap: 10rpx; }
.headline-details { justify-content: space-between; margin-top: 12rpx; }
.shop-meta { flex-wrap: wrap; }
.rating { display: flex; align-items: center; gap: 5rpx; min-height: 42rpx; padding: 0 10rpx; border-radius: 9rpx; background: #F9EAE3; color: #9F432E; font-size: 24rpx; font-weight: 780; font-variant-numeric: tabular-nums; }
.rating-unit, .price-unit { font-size: 22rpx; font-weight: 550; }
.unrated, .meta-tag { color: #725E59; font-size: 22rpx; }
.meta-tag { padding: 4rpx 9rpx; border-radius: 6rpx; background: #F1EEE8; }
.meta-tag.meta-category-child { color: var(--brand); background: var(--brand-soft); }
.meta-tag.suspect { color: #9F432E; background: #F9EAE3; }
.average-price { flex: none; color: var(--ink); font-size: 28rpx; font-weight: 680; }
.average-price .price-unit { margin-left: 2rpx; color: var(--muted); }
.business-hours { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8rpx 17rpx; margin-top: 19rpx; padding: 15rpx 0; border-bottom: 1px solid #EEE6DE; }
.hours-line { display: flex; flex-wrap: wrap; align-items: center; gap: 10rpx; font-size: 25rpx; }
.hours-label { color: var(--brand); font-weight: 700; }
.location-row { display: flex; align-items: center; gap: 8rpx; padding-top: 14rpx; }
.address-button { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 7rpx; min-width: 0; padding: 0; background: transparent; text-align: left; line-height: 1.45; }
.address-copy { flex: 1; min-width: 0; }
.distance, .address { display: block; }
.distance { margin-bottom: 3rpx; color: var(--ink); font-size: 25rpx; font-weight: 680; }
.address { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; color: #776660; font-size: 24rpx; }
.utility-button { flex: none; display: flex; flex-direction: column; align-items: center; gap: 5rpx; min-width: 65rpx; padding: 0; background: transparent; color: #6C5753; font-size: 18rpx; line-height: 1.35; }
.utility-icon { display: flex; place-items: center; width: 50rpx; height: 50rpx; border-radius: 50%; background: transparent;box-sizing: border-box;padding: 6rpx; }
.navigation-icon { display: block; width: 40rpx; height: 40rpx; }
.detail-card { padding: 23rpx; margin-bottom: 16rpx; background: var(--surface); border: 1px solid #EDE4DB; border-radius: 23rpx; }
.visit-rating-note { display: block; margin: -5rpx 0 14rpx; color: var(--muted); font-size: 21rpx; }
.video-visit-ratings { display: flex; align-items: center; justify-content: space-between; gap: 8rpx; margin-top: 9rpx; padding-top: 9rpx; border-top: 1px solid var(--line); white-space: nowrap; }
.video-visit-rating { display: flex; flex: none; align-items: center; gap: 3rpx; color: var(--muted); font-size: 19rpx; line-height: 1.3; }
.visit-rating-badge { padding: 2rpx 4rpx; color: #574942; font-size: 18rpx; font-weight: 600; }
.rating-level-5 { color: #16703c; }
.rating-level-4 { color: #245e9b; }
.rating-level-3 { color: #885008; }
.rating-level-2 { color: #56616e; }
.rating-level-1 { color: #9a3040; }
.deals-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12rpx; }
.platform-shop-button { display: flex; align-items: center; gap: 8rpx; }
.platform-shop-button image { width: 28rpx; height: 28rpx; }
.offer { display: flex; align-items: center; gap: 14rpx; padding: 14rpx; margin-top: 13rpx; border-radius: 13rpx; background: var(--paper); }
.offer-thumb { position: relative; flex: none; width: 108rpx; height: 96rpx; overflow: hidden; border-radius: 10rpx; background: var(--brand-soft); }
.offer-info { flex: 1; min-width: 0; }
.offer-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 27rpx; font-weight: 650; }
.offer-prices { display: flex; align-items: baseline; flex-wrap: wrap; gap: 7rpx 12rpx; margin-top: 6rpx; }
.price { color: var(--orange); font-weight: 750; }
.offer-original-price { color: var(--muted); font-size: 22rpx; text-decoration: line-through; }
.detail-action { display: block; margin-top: 13rpx; }
.comment-actions { margin: 14rpx 0 12rpx; }
.comment-submit { display: block; width: 100%; }
.comment-row { display: grid; gap: 9rpx; padding: 15rpx 0; border-top: 2rpx solid var(--line); white-space: pre-wrap; }
.comment-byline { display: flex; align-items: center; gap: 12rpx; }
.comment-author { display: grid; min-width: 0; gap: 4rpx; }
.comment-nickname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 26rpx; font-weight: 650; }
.hero-loading { background: linear-gradient(155deg, #745455, #AA9290); }
.gallery-skeleton .gallery-frame { background: rgba(255, 250, 246, .36); }
.skeleton-shop-title { width: 68%; height: 42rpx; border-radius: 12rpx; }
.skeleton-tag { width: 78rpx; height: 34rpx; border-radius: 8rpx; }
.skeleton-heading { width: 30%; height: 30rpx; margin-bottom: 15rpx; border-radius: 8rpx; }
.skeleton-line { width: 44%; height: 24rpx; border-radius: 7rpx; }
.skeleton-address { flex: 1; margin-right: 23rpx; }
.skeleton-control { width: 50rpx; height: 50rpx; border-radius: 50%; }
.skeleton-video { overflow: hidden; border: 1px solid var(--line); border-radius: 17rpx; }
.skeleton-video-cover { height: 200rpx; }
.skeleton-video .skeleton-line { width: 76%; margin: 13rpx; }
.skeleton-comment { width: 74%; }
</style>
