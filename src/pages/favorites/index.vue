<script setup lang="ts">
import { ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import type { PageResult, ShopFavorite } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import EmptyState from '../../components/EmptyState.vue'
import RefreshStatus from '../../components/RefreshStatus.vue'
import { api, errorMessage } from '../../lib/api'
import { markSectionsChanged, sectionRevision } from '../../lib/content-revisions'
import { retainSignedImageUrl } from '../../lib/image-source'
import { usePagedRecords } from '../../lib/paged-records'
import { openShop } from '../../lib/public-navigation'

const removing = ref('')
const { rows: shops, next, loaded, loading, refreshing, error, moreError, load, refreshIfChanged, removeLocal } = usePagedRecords(
  (cursor) => api<PageResult<ShopFavorite>>('listShopFavorites', { cursor }), {
    revision: () => sectionRevision('favorites'),
    blocked: () => !!removing.value,
    reconcile: (shop, previous) => ({ ...shop, photo: retainSignedImageUrl(shop.photo, previous?.photo) }),
  },
)

async function removeFavorite(shopId: string) {
  if (removing.value || loading.value) return
  removing.value = shopId
  const revision = sectionRevision('favorites')
  try {
    await api('setShopFavorite', { shopId, favorite: false })
    markSectionsChanged('favorites')
    removeLocal(shopId, revision)
    wx.showToast({ title: '已取消收藏', icon: 'none' })
  } catch (failure) { wx.showToast({ title: errorMessage(failure), icon: 'none' }) }
  finally { removing.value = '' }
}

onShow(() => { void refreshIfChanged() })

onPullDownRefresh(async () => {
  try { await load() }
  finally { wx.stopPullDownRefresh() }
})
</script>

<template>
  <view class="content-shell favorite-page">
    <RefreshStatus :active="refreshing" />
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
        <button class="favorite-details" :disabled="!shop.available" :aria-label="shop.name" @tap="shop.available && openShop(shop.id)">
          <image v-if="shop.photo" class="favorite-cover" :src="shop.photo" mode="aspectFill" lazy-load aria-hidden="true" />
          <view v-else class="favorite-cover favorite-cover-empty" aria-hidden="true"><up-icon name="photo" size="22" color="#9B7377" /></view>
          <view class="favorite-copy">
            <text class="favorite-name">{{ shop.name }}</text>
            <text class="favorite-address">{{ shop.available ? shop.address : '店铺暂不可查看' }}</text>
          </view>
        </button>
        <button class="favorite-remove" :aria-label="'取消收藏' + shop.name" :disabled="!!removing || loading" @tap="removeFavorite(shop.id)">
          {{ removing === shop.id ? '处理中' : '取消收藏' }}
        </button>
      </view>
      <AppButton v-if="next !== null" variant="quiet" :loading="loading" :disabled="!!removing" @click="load(true)">{{ moreError ? '加载失败，重试' : '查看更多' }}</AppButton>
      <EmptyState v-else-if="loaded && !shops.length && !error" title="暂无收藏店铺" description="在店铺详情顶部点击收藏，方便下次再找。" />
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
.favorite-placeholder { height: 22rpx; border-radius: 8rpx; }
.title-placeholder { width: 65%; }
.address-placeholder { width: 46%; margin-top: 14rpx; }
</style>
