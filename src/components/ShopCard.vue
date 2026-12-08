<script setup lang="ts">
import type { Shop } from '../../shared/domain'
import VideoCover from './VideoCover.vue'

defineProps<{
  shop: Pick<Shop, 'name' | 'city' | 'category' | 'avgPrice' | 'photo'> & { photoFileId?: string }
  status?: string
  warning?: boolean
}>()
const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <button class="shop-card" @click="emit('select')">
    <view class="shop-cover">
      <VideoCover v-if="shop.photoFileId" :url="shop.photo" :file-id="shop.photoFileId" lazy />
      <up-image v-else :src="shop.photo || ''" mode="aspectFill" width="100%" height="200rpx" lazy-load :fade="false">
        <template #loading><view class="shop-photo-placeholder skeleton" /></template>
      </up-image>
      <text v-if="status" class="catalog-card-status" :class="{ warning }">{{ status }}</text>
    </view>
    <view class="shop-caption">
      <text class="shop-name">{{ shop.name }}</text>
      <view class="shop-meta">
        <text class="shop-location">{{ shop.city }}{{ shop.category ? ' · ' + shop.category : '' }}</text>
        <text v-if="shop.avgPrice != null" class="shop-price">¥{{ shop.avgPrice }}<text class="shop-price-unit">/人</text></text>
      </view>
    </view>
  </button>
</template>

<style scoped>
.shop-card { display: block; width: 100%; padding: 0; background: var(--surface); overflow: hidden; border: 2rpx solid var(--line); border-radius: 18rpx; text-align: left; line-height: 1.4; }
.shop-cover { position: relative; height: 200rpx; background: var(--brand-soft); overflow: hidden; }
.shop-photo-placeholder { width: 100%; height: 100%; }
.shop-caption { padding: 14rpx; }
.shop-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 27rpx; font-weight: 750; color: var(--ink); overflow-wrap: anywhere; }
.shop-meta { display: flex; align-items: baseline; gap: 8rpx; margin-top: 4rpx; }
.shop-location { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 23rpx; color: var(--muted); }
.shop-price { flex: none; font-size: 24rpx; font-weight: 700; color: var(--brand); white-space: nowrap; }
.shop-price-unit { font-size: 20rpx; font-weight: 500; }
</style>
