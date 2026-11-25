<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Blogger } from '../../shared/domain'

const props = defineProps<{ blogger: Blogger }>()
const imageState = ref<'loading' | 'ready' | 'failed'>('loading')
watch(() => props.blogger.avatar, () => { imageState.value = 'loading' })
</script>

<template>
  <view class="avatar" :class="{ skeleton: blogger.avatar && imageState === 'loading' }" :aria-label="blogger.name">
    <text v-if="!blogger.avatar || imageState === 'failed'">{{ blogger.name.slice(0, 1) }}</text>
    <image v-if="blogger.avatar" :key="blogger.avatar" :src="blogger.avatar" mode="aspectFill"
      :class="{ 'avatar-pending': imageState !== 'ready' }" @load="imageState = 'ready'" @error="imageState = 'failed'" />
  </view>
</template>
