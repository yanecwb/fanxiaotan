<script setup lang="ts">
import { ref, watch } from 'vue'
import { retainSignedImageUrl } from '../lib/image-source'

const props = defineProps<{ src?: string }>()
const failed = ref(false)
const source = ref(props.src || '')
watch(() => props.src, (url) => {
  source.value = failed.value ? url || '' : retainSignedImageUrl(url, source.value)
  failed.value = false
})
</script>

<template>
  <view class="user-avatar">
    <image v-if="source && !failed" :key="source" :src="source" mode="aspectFill" @error="failed = true" />
    <up-icon v-else name="account-fill" size="68rpx" color="#73151D" />
  </view>
</template>

<style scoped>
.user-avatar { display: grid; place-items: center; flex: none; width: 168rpx; height: 168rpx; border-radius: 50%; background: var(--brand-soft); overflow: hidden; }
.user-avatar image { width: 100%; height: 100%; }
</style>
