<script setup lang="ts">
import { errorMessage } from '../lib/api'
import ImageLinkButton from './ImageLinkButton.vue'

interface SelectedImage { url?: string; path?: string; tempFilePath?: string }
defineProps<{ remaining: number; label: string; disabled?: boolean; loading?: boolean; currentLink?: string }>()
const emit = defineEmits<{ select: [paths: string[]]; link: [url: string]; error: [message: string] }>()

function onRead({ file }: { file: SelectedImage | SelectedImage[] }) {
  const files = Array.isArray(file) ? file : [file]
  const paths = files.map((item) => item.tempFilePath || item.url || item.path || '').filter(Boolean)
  if (paths.length) emit('select', paths)
}

function onError(failure: unknown) {
  const issue = failure as { errno?: number; errMsg?: string }
  if (issue?.errMsg?.includes('cancel')) return
  if (issue?.errno === 112 || issue?.errMsg?.includes('api scope is not declared in the privacy agreement')) {
    emit('error', '请在微信公众平台的「用户隐私保护指引」中添加「选中的照片或视频信息」，生效后再上传。')
    return
  }
  emit('error', errorMessage(failure))
}
</script>

<template>
  <view v-if="remaining > 0" class="photo-picker">
    <up-upload :max-count="remaining" :multiple="remaining > 1" accept="media" :media-type="['image']"
      :capture="['album', 'camera']" :size-type="['compressed']" :disabled="disabled || loading" :auto-upload="false"
      :file-list="[]" :preview-full-image="false" :deletable="false" upload-icon="camera" :upload-text="loading ? '上传中…' : label"
      :width="'190rpx'" :height="'130rpx'" @after-read="onRead" @error="onError" />
    <ImageLinkButton :disabled="disabled || loading" :current-link="currentLink"
      @select="emit('link', $event)" @error="emit('error', $event)" />
  </view>
</template>

<style scoped>
.photo-picker { display: flex; align-items: center; flex-wrap: wrap; flex: 1 1 380rpx; min-width: 0; gap: 12rpx; }
</style>
