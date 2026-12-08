<script setup lang="ts">
defineProps<{ title: string; description?: string; compact?: boolean }>()
</script>

<template>
  <view class="empty-state" :class="{ compact }">
    <text class="empty-title">{{ title }}</text>
    <text v-if="description" class="empty-description">{{ description }}</text>
    <slot />
  </view>
</template>

<style scoped>
.empty-state { display: flex; flex-direction: column; align-items: center; gap: 14rpx; padding-top: 110rpx; text-align: center; }
.empty-state.compact { padding: 24rpx 16rpx; }
.empty-title { color: var(--ink); font-size: 30rpx; font-weight: 680; }
.empty-description { color: var(--muted); font-size: 24rpx; }
</style>
