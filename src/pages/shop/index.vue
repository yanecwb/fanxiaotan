<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import type { Comment, Offer, PageResult, ShopDetail } from '../../../shared/domain'
import { chinaDate, verificationLabels } from '../../../shared/domain'
import VideoCard from '../../components/VideoCard.vue'
import { api, errorMessage } from '../../lib/api'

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

async function load() {
  pageError.value = ''
  try { shop.value = await api('getShopDetail', { id: shopId }); void loadComments(true) }
  catch (failure) { shop.value = undefined; pageError.value = errorMessage(failure) }
}
async function loadComments(reset = false) {
  if (commentsLoading.value || (!reset && cursor.value === null)) return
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
onLoad((options) => { shopId = options?.id || '' })
onShow(() => { if (shopId) void load() })
</script>

<template>
  <view class="content-shell shop-page">
    <view v-if="!shop" class="state"><view>{{ pageError || '加载门店…' }}</view><button v-if="pageError" class="button secondary" @click="load">重试</button></view>
    <template v-else>
      <swiper v-if="shop.images.length" class="shop-photos" :indicator-dots="shop.images.length > 1" :circular="shop.images.length > 1">
        <swiper-item v-for="(photo, index) in shop.images" :key="photo">
          <image :src="photo" mode="aspectFill" :lazy-load="index > 0" @click="preview(photo)" />
        </swiper-item>
      </swiper>
      <view class="detail-card">
        <text class="shop-title">{{ shop.name }}</text>
        <view class="tags"><text v-if="shop.category" class="badge">{{ shop.category }}</text><text v-if="shop.avgPrice != null" class="badge">人均 ¥{{ shop.avgPrice }}</text><text class="badge" :class="shop.verifyStatus">{{ verificationLabels[shop.verifyStatus] }}</text></view>
        <text class="address">{{ shop.city }} · {{ shop.address }}</text>
        <view class="basic"><text v-if="shop.hours">营业时间 {{ shop.hours }}</text><text v-if="shop.verifyTime">最近核验 {{ chinaDate(shop.verifyTime) }}</text></view>
        <view class="actions"><button class="button small" @click="navigate">去这里</button><button v-if="shop.phone" class="button small secondary" @click="call">拨打电话</button><button class="text-button" @click="feedback">信息有误？</button></view>
      </view>

      <view class="detail-card">
        <text class="section-title">团购</text><text v-if="!shop.offers.length" class="line-note">暂无团购信息</text>
        <view v-for="offer in shop.offers" :key="offer.id" class="offer"><view><text>{{ offer.title }}</text><text class="price">¥{{ offer.price }}</text></view><button class="button small" @click="buy(offer)">查看团购</button></view>
      </view>
      <view class="detail-card">
        <text class="section-title">他们探过这里</text>
        <view class="video-grid"><VideoCard v-for="video in shop.videos" :key="video.id" :video="video" /></view>
      </view>
      <view class="detail-card">
        <text class="section-title">评论</text>
        <textarea v-model="comment" class="field comment" maxlength="300" placeholder="聊聊你的到店体验"/>
        <view class="comment-actions"><text class="micro">审核通过后公开</text><button class="button small" :disabled="sending || !comment.trim()" @click="submitComment">提交评论</button></view>
        <view v-for="entry in comments" :key="entry.id" class="comment-row"><text class="micro">微信用户 · {{ chinaDate(entry.createdAt) }}</text><text>{{ entry.body }}</text></view>
        <text v-if="commentsLoading && !comments.length" class="line-note">加载评论…</text>
        <button v-else-if="commentError" class="text-button" @click="loadComments(!comments.length)">{{ commentError }} · 重试</button>
        <text v-else-if="!comments.length" class="line-note">暂无评论</text>
        <button v-else-if="cursor !== null" class="text-button" @click="loadComments()">查看更多评论</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.shop-page { padding: 23rpx; }
.shop-photos { height: 405rpx; border-radius: 22rpx; overflow: hidden; margin-bottom: 16rpx; background: var(--green-soft); }
.shop-photos image { width: 100%; height: 100%; }
.detail-card { padding: 23rpx; margin-bottom: 16rpx; background: var(--surface); border: 2rpx solid var(--line); border-radius: 20rpx; }
.shop-title { display: block; font-size: 43rpx; font-weight: 820; line-height: 1.25; }
.tags, .actions, .comment-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 11rpx; margin-top: 16rpx; }
.address { display: block; margin-top: 18rpx; line-height: 1.55; }
.basic { display: flex; flex-wrap: wrap; gap: 12rpx; font-size: 23rpx; color: var(--muted); margin-top: 11rpx; }
.actions { border-top: 2rpx solid var(--line); padding-top: 16rpx; }
.text-button { display: inline-flex; padding: 4rpx 5rpx; color: var(--green); background: none; text-decoration: underline; font-size: 24rpx; }
.line-note { display: block; margin: 13rpx 0 0; font-size: 25rpx; color: var(--muted); }
.offer { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 14rpx; margin-top: 13rpx; border-radius: 13rpx; background: var(--paper); }
.price { margin-left: 15rpx; color: var(--orange); font-weight: 750; }
.video-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 13rpx; margin-top: 14rpx; }
.comment { padding: 13rpx 16rpx; height: 136rpx; margin-top: 13rpx; }
.comment-actions { justify-content: space-between; margin: 11rpx 0 12rpx; }
.comment-row { display: grid; gap: 9rpx; padding: 15rpx 0; border-top: 2rpx solid var(--line); white-space: pre-wrap; }
</style>
