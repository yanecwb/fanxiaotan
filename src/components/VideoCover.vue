<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { downloadCloudImage } from '../lib/image-source'

const props = defineProps<{ url?: string; fileId?: string; lazy?: boolean }>()
const source = ref('')
const unavailable = ref(false)
let triedCloudFile = false
let downloading = false
let revision = 0

async function showLocalCover() {
  if (downloading) return
  const current = ++revision
  source.value = ''
  if (triedCloudFile || !props.fileId) { unavailable.value = true; return }
  triedCloudFile = true
  downloading = true
  try {
    const path = await downloadCloudImage(props.fileId)
    if (current !== revision) return
    source.value = path
    unavailable.value = !source.value
  } catch {
    if (current === revision) unavailable.value = true
  } finally { if (current === revision) downloading = false }
}

watch([() => props.url, () => props.fileId], ([url, fileId], previous) => {
  if (fileId && fileId === previous?.[1] && source.value && !unavailable.value) return
  ++revision
  triedCloudFile = false
  downloading = false
  unavailable.value = false
  source.value = url || ''
  if (!source.value) void showLocalCover()
}, { immediate: true })
onBeforeUnmount(() => { ++revision })
</script>

<template>
  <view class="video-cover-fill">
    <image v-if="source" :key="source" class="video-cover-image" :src="source" :lazy-load="lazy" mode="aspectFill" @error="showLocalCover" />
    <template v-else-if="unavailable">
      <slot name="fallback"><text class="cover-unavailable">封面暂不可用</text></slot>
    </template>
  </view>
</template>

<style scoped>
.video-cover-fill { position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: grid; place-items: center; }
.video-cover-image { display: block; width: 100%; height: 100%; }
.cover-unavailable { font-size: 23rpx; opacity: .7; }
</style>
