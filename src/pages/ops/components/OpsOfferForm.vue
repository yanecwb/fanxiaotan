<script setup lang="ts">
import { computed, ref } from 'vue'
import { errorMessage } from '../../../lib/api'
import type { PreparedImage } from '../../../lib/media'
import { prepareCover } from '../lib/upload-media'
import { catalogFields, hasOfferPhoto } from '../lib/operations-editor'
import OpsField from './OpsField.vue'
import PhotoPicker from './PhotoPicker.vue'
import PhotoSizeBadge from './PhotoSizeBadge.vue'
import VideoCover from '../../../components/VideoCover.vue'

const props = defineProps<{ form: Record<string, unknown> & { pendingPhoto?: PreparedImage }; disabled?: boolean }>()
const emit = defineEmits<{
  'update:form': [form: Record<string, unknown>]
  uploading: [active: boolean]
  error: [message: string]
}>()
const fields = catalogFields('offers')
const labelStyle = { fontWeight: '650', color: '#202b24' }
const uploading = ref(false)
const hasPhoto = computed(() => hasOfferPhoto(props.form))

function setPhoto(url: string, pendingPhoto?: PreparedImage) {
  emit('update:form', { ...props.form, photo: url, photoUploadId: '', photoLink: pendingPhoto ? '' : url, photoFileId: '', pendingPhoto })
  emit('error', '')
}

async function preparePhoto(paths: string[]) {
  if (props.disabled || uploading.value || !paths.length) return
  uploading.value = true
  emit('uploading', true)
  emit('error', '')
  try {
    const image = await prepareCover(paths[0], 'offer')
    setPhoto(image.path, image)
  } catch (failure) { emit('error', errorMessage(failure)) }
  finally { uploading.value = false; emit('uploading', false) }
}
</script>

<template>
  <view class="offer-form" :class="{ 'offer-form-disabled': disabled || uploading }">
    <up-form :model="form" label-position="top" label-width="100%" :label-style="labelStyle">
      <OpsField v-for="field in fields" :key="field.name" :field="field" :model-value="form[field.name]"
        @update:model-value="emit('update:form', { ...form, [field.name]: $event })" />
    </up-form>
    <text class="offer-photo-label">套餐图片（必填）</text>
    <view class="offer-photo-actions">
      <template v-if="hasPhoto">
        <view class="offer-photo-preview">
          <VideoCover :url="String(form.photo || '')" :file-id="form.photoLink ? '' : String(form.photoFileId || '')" />
          <PhotoSizeBadge v-if="form.pendingPhoto" :bytes="form.pendingPhoto.bytes" />
        </view>
        <button class="offer-photo-remove" :disabled="disabled || uploading" aria-label="移除套餐图片" @click="setPhoto('')">
          <image class="offer-photo-remove-icon" src="/static/del.png" mode="aspectFit" />
        </button>
      </template>
      <PhotoPicker v-else :remaining="1" label="相册或拍照" :loading="uploading" :disabled="disabled || uploading"
        @select="preparePhoto" @link="setPhoto($event)" @error="emit('error', $event)" />
    </view>
  </view>
</template>

<style scoped>
.offer-form-disabled { pointer-events: none; }
.offer-photo-label { display: block; margin: 16rpx 0 12rpx; font-size: 27rpx; font-weight: 650; }
.offer-photo-actions { display: flex; align-items: center; gap: 14rpx; }
.offer-photo-preview { position: relative; width: 164rpx; height: 114rpx; overflow: hidden; border-radius: 10rpx; background: var(--brand-soft); }
.offer-photo-remove { display: flex; align-items: center; justify-content: center; width: 60rpx; height: 60rpx; margin: 0; padding: 0; border-radius: 14rpx; background: var(--brand-soft); }
.offer-photo-remove-icon { width: 30rpx; height: 30rpx; }
</style>
