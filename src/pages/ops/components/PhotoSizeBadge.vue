<script setup lang="ts">
defineProps<{ bytes: number }>()
</script>

<template>
  <text class="photo-size">{{ bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / (1024 * 1024)).toFixed(2) + ' MB' }}</text>
</template>

<style scoped>
.photo-size { position: absolute; z-index: 1; top: 6rpx; right: 6rpx; padding: 1rpx 7rpx; border-radius: 6rpx; background: rgba(0, 0, 0, .7); color: white; font-size: 18rpx; line-height: 26rpx; white-space: nowrap; }
</style>
