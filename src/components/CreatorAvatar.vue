<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Blogger } from '../../shared/domain'
import { retainSignedImageUrl } from '../lib/image-source'
import VideoCover from './VideoCover.vue'

const props = defineProps<{ blogger: Pick<Blogger, 'name' | 'avatar'>; fileId?: string; lazy?: boolean; size?: number }>()
const imageState = ref<'loading' | 'ready' | 'failed'>('loading')
const source = ref(props.blogger.avatar || '')
watch(() => props.blogger.avatar, (url) => {
  const next = imageState.value === 'ready' ? retainSignedImageUrl(url, source.value) : url || ''
  if (next === source.value) return
  source.value = next
  imageState.value = 'loading'
})
</script>

<template>
  <view class="avatar" :class="{ skeleton: !fileId && blogger.avatar && imageState === 'loading' }"
    :style="size ? { width: size + 'rpx', height: size + 'rpx' } : undefined" :aria-label="blogger.name">
    <VideoCover v-if="fileId" :url="blogger.avatar" :file-id="fileId" :lazy="lazy">
      <template #fallback>{{ blogger.name.slice(0, 1) }}</template>
    </VideoCover>
    <template v-else>
      <text v-if="!blogger.avatar || imageState === 'failed'">{{ blogger.name.slice(0, 1) }}</text>
      <image v-if="source" :key="source" :src="source" mode="aspectFill" :lazy-load="lazy"
        :class="{ 'avatar-pending': imageState !== 'ready' }" @load="imageState = 'ready'" @error="imageState = 'failed'" />
    </template>
  </view>
</template>
