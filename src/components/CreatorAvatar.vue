<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Blogger } from '../../shared/domain'
import { retainSignedImageUrl } from '../lib/image-source'

const props = defineProps<{ blogger: Blogger }>()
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
  <view class="avatar" :class="{ skeleton: blogger.avatar && imageState === 'loading' }" :aria-label="blogger.name">
    <text v-if="!blogger.avatar || imageState === 'failed'">{{ blogger.name.slice(0, 1) }}</text>
    <image v-if="source" :key="source" :src="source" mode="aspectFill"
      :class="{ 'avatar-pending': imageState !== 'ready' }" @load="imageState = 'ready'" @error="imageState = 'failed'" />
  </view>
</template>
