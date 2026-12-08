<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import type { PageResult, ShopFavorite } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import RefreshStatus from '../../components/RefreshStatus.vue'
import { api, errorMessage } from '../../lib/api'
import { markSectionsChanged, sectionRevision } from '../../lib/content-revisions'
import { retainSignedImageUrl } from '../../lib/image-source'

const shops = shallowRef<ShopFavorite[]>([])
const next = ref<number | null>(null)
const loaded = ref(false)
const loading = ref(false)
const error = ref('')
const moreError = ref(false)
const removing = ref('')
let loadedRevision = -1

async function load(append = false) {
  if (loading.value || removing.value || (append && next.value === null)) return
  const revision = sectionRevision('favorites')
  loading.value = true
  error.value = ''
  moreError.value = false
  try {
    const result = await api<PageResult<ShopFavorite>>('listShopFavorites', { cursor: append ? next.value : 0 })
    const previous = new Map(shops.value.map((shop) => [shop.id, shop]))
    const rows = result.rows.map((shop) => ({ ...shop, photo: retainSignedImageUrl(shop.photo, previous.get(shop.id)?.photo) }))
    if (append) {
      for (const row of rows) previous.set(row.id, row)
      shops.value = [...previous.values()]
    } else shops.value = rows
    next.value = result.next
    loaded.value = true
    loadedRevision = revision
  } catch (failure) {
    if (append) moreError.value = true
    else error.value = errorMessage(failure)
  } finally { loading.value = false }
  if (!error.value && !moreError.value && revision !== sectionRevision('favorites')) void load()
}

async function removeFavorite(shopId: string) {
  if (removing.value || loading.value) return
  removing.value = shopId
  const revision = sectionRevision('favorites')
  try {
    await api('setShopFavorite', { shopId, favorite: false })
    shops.value = shops.value.filter((shop) => shop.id !== shopId)
    if (next.value !== null) next.value = Math.max(0, next.value - 1)
    markSectionsChanged('favorites')
    if (loadedRevision === revision) loadedRevision = sectionRevision('favorites')
    wx.showToast({ title: '已取消收藏', icon: 'none' })
  } catch (failure) { wx.showToast({ title: errorMessage(failure), icon: 'none' }) }
  finally { removing.value = '' }
}

function openShop(shop: ShopFavorite) {
  if (shop.available) wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(shop.id) })
}

onShow(() => {
  if (loadedRevision !== sectionRevision('favorites')) void load()
})

onPullDownRefresh(async () => {
  try { await load() }
  finally { wx.stopPullDownRefresh() }
})
</script>

<template>
  <view class="content-shell favorite-page">
    <RefreshStatus :active="loaded && loading && !moreError" />
    <view class="favorite-list">
      <view v-if="error" class="favorite-error">
        <text>{{ error }}</text>
        <AppButton size="small" variant="secondary" @click="load()">重试</AppButton>
      </view>
      <template v-if="!loaded && !error">
        <view v-for="index in 3" :key="index" class="favorite-card" aria-hidden="true">
          <view class="favorite-cover skeleton" />
          <view class="favorite-copy">
            <view class="favorite-placeholder title-placeholder skeleton" />
            <view class="favorite-placeholder address-placeholder skeleton" />
          </view>
        </view>
      </template>
      <view v-for="shop in shops" :key="shop.id" class="favorite-card">
        <button class="favorite-details" :disabled="!shop.available" :aria-label="shop.name" @tap="openShop(shop)">
          <image v-if="shop.photo" class="favorite-cover" :src="shop.photo" mode="aspectFill" lazy-load aria-hidden="true" />
          <view v-else class="favorite-cover favorite-cover-empty" aria-hidden="true"><up-icon name="photo" size="22" color="#9B7377" /></view>
          <view class="favorite-copy">
            <text class="favorite-name">{{ shop.name }}</text>
            <text class="favorite-address">{{ shop.available ? shop.address : '门店暂不可查看' }}</text>
          </view>
        </button>
        <button class="favorite-remove" :aria-label="'取消收藏' + shop.name" :disabled="!!removing || loading" @tap="removeFavorite(shop.id)">
          {{ removing === shop.id ? '处理中' : '取消收藏' }}
        </button>
      </view>
      <AppButton v-if="next !== null" variant="quiet" :loading="loading" :disabled="!!removing" @click="load(true)">{{ moreError ? '加载失败，重试' : '查看更多' }}</AppButton>
      <view v-else-if="loaded && !shops.length && !error" class="favorite-empty">
        <view class="favorite-empty-icon"><up-icon name="star" size="28" color="#73151D" /></view>
        <text class="favorite-empty-title">暂无收藏店铺</text>
        <text class="favorite-empty-copy">在门店详情顶部点击收藏，方便下次再找。</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.favorite-page { min-height: 100vh; padding: 24rpx 24rpx calc(32rpx + env(safe-area-inset-bottom)); }
.favorite-list { display: flex; flex-direction: column; gap: 16rpx; }
.favorite-card { display: flex; align-items: center; gap: 14rpx; min-height: 138rpx; padding: 16rpx; border: 1px solid var(--line); border-radius: 22rpx; background: var(--surface); }
.favorite-details { display: flex; align-items: center; gap: 16rpx; flex: 1; min-width: 0; margin: 0; padding: 0; text-align: left; line-height: normal; white-space: normal; background: transparent; }
.favorite-details::after, .favorite-remove::after { border: none; }
.favorite-details[disabled] { opacity: 1; background: transparent; }
.favorite-cover { display: block; flex: 0 0 106rpx; width: 106rpx; height: 106rpx; border-radius: 14rpx; }
.favorite-cover-empty { display: flex; align-items: center; justify-content: center; background: var(--brand-soft); }
.favorite-copy { flex: 1; min-width: 0; }
.favorite-name, .favorite-address { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; word-break: break-word; }
.favorite-name { color: var(--ink); font-size: 28rpx; font-weight: 690; line-height: 1.3; }
.favorite-address { margin-top: 7rpx; color: var(--muted); font-size: 22rpx; line-height: 1.4; }
.favorite-remove { flex: none; min-height: 54rpx; margin: 0; padding: 0 13rpx; border-radius: 12rpx; background: var(--brand-soft); color: var(--brand); font-size: 22rpx; line-height: 54rpx; }
.favorite-remove[disabled] { opacity: .64; background: var(--brand-soft); color: var(--brand); }
.favorite-error { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; padding: 16rpx; border-radius: 14rpx; color: var(--brand); background: var(--brand-soft); }
.favorite-empty { display: flex; flex-direction: column; align-items: center; gap: 14rpx; padding-top: 110rpx; text-align: center; }
.favorite-empty-icon { display: flex; align-items: center; justify-content: center; width: 106rpx; height: 106rpx; margin-bottom: 6rpx; border-radius: 50%; background: var(--brand-soft); }
.favorite-empty-title { color: var(--ink); font-size: 30rpx; font-weight: 680; }
.favorite-empty-copy { color: var(--muted); font-size: 24rpx; }
.favorite-placeholder { height: 22rpx; border-radius: 8rpx; }
.title-placeholder { width: 65%; }
.address-placeholder { width: 46%; margin-top: 14rpx; }
</style>
