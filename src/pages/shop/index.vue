<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import type { Comment, Offer, PageResult, ShopDetail } from '../../../shared/domain'
import { chinaDate, verificationLabels } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import VideoCard from '../../components/VideoCard.vue'
import { api, errorMessage } from '../../lib/api'
import { markSectionsChanged, sectionRevision } from '../../lib/content-revisions'

const shop = ref<ShopDetail>()
const pageError = ref('')
const comments = ref<Comment[]>([])
const cursor = ref<number | null>(0)
const commentsLoading = ref(false)
const commentError = ref('')
const comment = ref('')
const sending = ref(false)
let shopId = ''
let nonce = ''
let nonceBody = ''
const imageRefreshInterval = 10 * 60 * 1000
let detailLoading = false
let detailLoadedAt = 0
let loadedDetailRevision = 0
let requestedCommentsRevision = sectionRevision('comments')

function detailRevision() {
  return sectionRevision('shops') + sectionRevision('videos') + sectionRevision('bloggers') + sectionRevision('offers')
}

async function load() {
  if (!shopId || detailLoading) return
  const firstLoad = !shop.value
  const revision = detailRevision()
  detailLoading = true
  pageError.value = ''
  try {
    const commentsRevision = sectionRevision('comments')
    const detail = await api<ShopDetail>('getShopDetail', { id: shopId, includeComments: firstLoad })
    shop.value = detail
    detailLoadedAt = Date.now()
    loadedDetailRevision = revision
    if (firstLoad) {
      if (detail.comments && commentsRevision === sectionRevision('comments')) {
        comments.value = detail.comments.rows
        cursor.value = detail.comments.next
        requestedCommentsRevision = commentsRevision
      } else void loadComments(true)
    }
  }
  catch (failure) { shop.value = undefined; pageError.value = errorMessage(failure) }
  finally { detailLoading = false }
}
async function loadComments(reset = false) {
  if (commentsLoading.value || (!reset && cursor.value === null)) return
  if (reset) requestedCommentsRevision = sectionRevision('comments')
  commentsLoading.value = true
  commentError.value = ''
  try {
    const data = await api<PageResult<Comment>>('listComments', { shopId, cursor: reset ? 0 : cursor.value })
    comments.value = reset ? data.rows : [...new Map([...comments.value, ...data.rows].map((item) => [item.id, item])).values()]
    cursor.value = data.next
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
    const revision = sectionRevision('comments')
    markSectionsChanged('comments')
    if (requestedCommentsRevision === revision) requestedCommentsRevision = sectionRevision('comments')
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
function buy(offer: Offer) {
  if (offer.expireAt && Date.parse(offer.expireAt + 'T23:59:59+08:00') <= Date.now()) { wx.showToast({ title: '套餐已过期', icon: 'none' }); void load(); return }
  wx.navigateToMiniProgram({ appId: offer.appId, path: offer.path, fail: ({ errMsg }) => {
    if (!errMsg.includes('cancel')) wx.showToast({ title: '暂时无法打开团购', icon: 'none' })
  } })
}
function feedback() {
  if (shop.value) wx.navigateTo({ url: '/pages/submit/index?kind=feedback&id=' + encodeURIComponent(shopId) + '&name=' + encodeURIComponent(shop.value.name) })
}
onLoad((options) => { shopId = options?.id || ''; void load() })
onShow(() => {
  if (!shop.value) return
  if (detailRevision() !== loadedDetailRevision || Date.now() - detailLoadedAt >= imageRefreshInterval) void load()
  if (sectionRevision('comments') !== requestedCommentsRevision) void loadComments(true)
})
</script>

<template>
  <view class="content-shell shop-page">
    <view v-if="!shop" class="state">
      <up-loading-icon v-if="!pageError" text="加载门店…" />
      <template v-else><up-alert type="error" :description="pageError" show-icon /><AppButton class="detail-action" variant="secondary" @click="load">重试</AppButton></template>
    </view>
    <template v-else>
      <up-swiper v-if="shop.images.length" class="shop-photos" :list="shop.images" :autoplay="false"
        :indicator="shop.images.length > 1" :circular="shop.images.length > 1" height="405rpx" radius="22rpx"
        @click="preview(shop.images[$event])" />
      <view class="detail-card">
        <text class="shop-title">{{ shop.name }}</text>
        <view class="tags">
          <up-tag v-if="shop.category" :text="shop.category" size="mini" plain plain-fill type="primary" />
          <up-tag v-if="shop.avgPrice != null" :text="'人均 ¥' + shop.avgPrice" size="mini" plain plain-fill type="warning" />
          <up-tag :text="verificationLabels[shop.verifyStatus]" :type="shop.verifyStatus === 'suspect' ? 'warning' : 'primary'" size="mini" plain />
        </view>
        <text class="address">{{ shop.city }} · {{ shop.address }}</text>
        <view class="basic"><text v-if="shop.hours">营业时间 {{ shop.hours }}</text><text v-if="shop.verifyTime">最近核验 {{ chinaDate(shop.verifyTime) }}</text></view>
        <view class="actions"><AppButton size="small" icon="map" @click="navigate">去这里</AppButton><AppButton v-if="shop.phone" size="small" variant="secondary" icon="phone" @click="call">拨打电话</AppButton><AppButton size="small" variant="quiet" @click="feedback">信息有误？</AppButton></view>
      </view>

      <view class="detail-card">
        <text class="section-title">团购</text><text v-if="!shop.offers.length" class="line-note">暂无团购信息</text>
        <view v-for="offer in shop.offers" :key="offer.id" class="offer"><view><text>{{ offer.title }}</text><text class="price">¥{{ offer.price }}</text></view><AppButton size="small" @click="buy(offer)">查看团购</AppButton></view>
      </view>
      <view class="detail-card">
        <text class="section-title">他们探过这里</text>
        <view class="video-grid"><VideoCard v-for="video in shop.videos" :key="video.id" :video="video" /></view>
      </view>
      <view class="detail-card">
        <text class="section-title">评论</text>
        <up-textarea v-model="comment" class="detail-action" :maxlength="300" height="76" placeholder="聊聊你的到店体验" count />
        <view class="comment-actions"><text class="micro">审核通过后公开</text><AppButton size="small" :loading="sending" :disabled="sending || !comment.trim()" @click="submitComment">提交评论</AppButton></view>
        <view v-for="entry in comments" :key="entry.id" class="comment-row"><text class="micro">微信用户 · {{ chinaDate(entry.createdAt) }}</text><text>{{ entry.body }}</text></view>
        <up-loading-icon v-if="commentsLoading && !comments.length" text="加载评论…" />
        <AppButton v-else-if="commentError" variant="quiet" size="small" @click="loadComments(!comments.length)">{{ commentError }} · 重试</AppButton>
        <text v-else-if="!comments.length" class="line-note">暂无评论</text>
        <up-loadmore v-else-if="cursor !== null" :status="commentsLoading ? 'loading' : 'loadmore'" loadmore-text="查看更多评论" @loadmore="loadComments()" />
      </view>
    </template>
  </view>
</template>

<style scoped>
.shop-page { padding: 23rpx; }
.shop-photos { display: block; margin-bottom: 16rpx; }
.detail-card { padding: 23rpx; margin-bottom: 16rpx; background: var(--surface); border: 2rpx solid var(--line); border-radius: 20rpx; }
.shop-title { display: block; font-size: 43rpx; font-weight: 820; line-height: 1.25; }
.tags, .actions, .comment-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 11rpx; margin-top: 16rpx; }
.address { display: block; margin-top: 18rpx; line-height: 1.55; }
.basic { display: flex; flex-wrap: wrap; gap: 12rpx; font-size: 23rpx; color: var(--muted); margin-top: 11rpx; }
.actions { border-top: 2rpx solid var(--line); padding-top: 16rpx; }
.line-note { display: block; margin: 13rpx 0 0; font-size: 25rpx; color: var(--muted); }
.offer { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 14rpx; margin-top: 13rpx; border-radius: 13rpx; background: var(--paper); }
.price { margin-left: 15rpx; color: var(--orange); font-weight: 750; }
.video-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 13rpx; margin-top: 14rpx; }
.detail-action { display: block; margin-top: 13rpx; }
.comment-actions { justify-content: space-between; margin: 11rpx 0 12rpx; }
.comment-row { display: grid; gap: 9rpx; padding: 15rpx 0; border-top: 2rpx solid var(--line); white-space: pre-wrap; }
</style>
