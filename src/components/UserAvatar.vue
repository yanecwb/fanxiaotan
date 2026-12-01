<script setup lang="ts">
import { ref, watch } from 'vue'

const props = withDefaults(defineProps<{ src?: string; size?: 'small' | 'large' }>(), { size: 'large' })
const iconSizes = { small: '48rpx', large: '68rpx' }
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
</script>

<template>
  <view class="user-avatar" :class="size">
    <image v-if="src && !failed" :key="src" :src="src" mode="aspectFill" @error="failed = true" />
    <up-icon v-else name="account-fill" :size="iconSizes[size]" color="#73151D" />
  </view>
</template>

<style scoped>
.user-avatar { display: grid; place-items: center; flex: none; width: 168rpx; height: 168rpx; border-radius: 50%; background: var(--brand-soft); overflow: hidden; }
.user-avatar.small { width: 112rpx; height: 112rpx; }
.user-avatar image { width: 100%; height: 100%; }
</style>
