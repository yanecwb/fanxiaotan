<script setup lang="ts">
import { ref, watch } from 'vue'
import { retainSignedImageUrl } from '../lib/image-source'

const props = defineProps<{ src?: string; size?: string; lazy?: boolean }>()
const failed = ref(false)
const source = ref(props.src || '')
watch(() => props.src, (url) => {
  source.value = failed.value ? url || '' : retainSignedImageUrl(url, source.value)
  failed.value = false
})
</script>

<template>
  <view class="user-avatar" :style="size ? { width: size, height: size } : undefined">
    <image v-if="source && !failed" :key="source" :src="source" mode="aspectFill" :lazy-load="lazy" @error="failed = true" />
    <image v-else src="https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/e86e50d1-cbb7-44d6-820d-f3f78d275843.png" mode="aspectFill" :lazy-load="lazy" />
  </view>
</template>

<style scoped>
.user-avatar { display: grid; place-items: center; flex: none; width: 168rpx; height: 168rpx; border-radius: 50%; background: var(--brand-soft); overflow: hidden; }
.user-avatar image { width: 100%; height: 100%; }
</style>
