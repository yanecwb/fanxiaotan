<template>
  <view class="card-skeleton-row" aria-label="正在加载卡片" aria-busy="true">
    <view v-for="column in 2" :key="column" class="card-placeholder">
      <view class="photo-placeholder skeleton" />
      <view class="caption-placeholder">
        <view class="title-placeholder skeleton" />
        <view class="meta-placeholder skeleton" />
      </view>
    </view>
  </view>
</template>

<style scoped>
.card-skeleton-row { display: flex; gap: 16rpx; }
.card-placeholder { flex: 1 1 0; min-width: 0; overflow: hidden; border: 2rpx solid var(--line); border-radius: 18rpx; background: var(--surface); }
.photo-placeholder { height: 200rpx; }
.caption-placeholder { padding: 14rpx; }
.title-placeholder, .meta-placeholder { border-radius: 10rpx; }
.title-placeholder { width: 72%; height: 24rpx; margin: 7rpx 0 13rpx; }
.meta-placeholder { width: 48%; height: 18rpx; margin-bottom: 8rpx; }
</style>
