<script setup lang="ts">
import { computed } from 'vue'
import { verificationChecks, type PhotoInput } from '../../shared/domain'
import { catalogFields } from '../lib/operations-editor'
import AppButton from './AppButton.vue'
import OpsField from './OpsField.vue'
import PhotoPicker from './PhotoPicker.vue'

const props = defineProps<{
  form: Record<string, unknown>
  checks: boolean[]
  photos: PhotoInput[]
  embedded?: boolean
  disabled?: boolean
  uploading?: boolean
}>()
const emit = defineEmits<{
  field: [name: string, value: string | boolean]
  'update:checks': [value: boolean[]]
  'update:photos': [value: PhotoInput[]]
  upload: [paths: string[]]
  error: [message: string]
}>()
const labelStyle = { fontWeight: '650', color: '#202b24' }
const shopFields = catalogFields('shops', [], [])
const fields = computed(() => props.embedded ? shopFields.map((field) => field.name === 'status'
  ? { ...field, options: [{ label: '随探店保存', value: 'follow' }, ...(field.options || [])] } : field) : shopFields)
const selectedChecks = computed(() => verificationChecks.flatMap((_, index) => props.checks[index] ? [String(index)] : []))

function setChecks(values: string[]) {
  emit('update:checks', verificationChecks.map((_, index) => values.includes(String(index))))
}

function movePhoto(index: number, destination: number) {
  const photos = [...props.photos]
  const [photo] = photos.splice(index, 1)
  photos.splice(destination, 0, photo)
  emit('update:photos', photos)
}

function addPhotoLink(link: string) {
  if (props.disabled || props.uploading || props.photos.length >= 9) return
  if (props.photos.some(({ externalUrl }) => externalUrl === link)) {
    emit('error', '这张图片已添加')
    return
  }
  emit('error', '')
  emit('update:photos', [...props.photos, { url: link, externalUrl: link }])
}
</script>

<template>
  <view class="shop-form" :class="{ embedded, 'shop-form-busy': disabled }">
    <view class="shop-form-section">
      <up-form :model="form" label-position="top" label-width="100%" :label-style="labelStyle">
        <OpsField v-for="field in fields" :key="field.name" :field="field" :model-value="form[field.name]"
          @update:model-value="emit('field', field.name, $event)" />
      </up-form>
    </view>

    <view class="shop-form-section">
      <text class="section-title">门店图片</text>
      <text class="shop-form-hint">第一张为封面，发布前至少添加一张。</text>
      <view v-for="(photo, index) in photos" :key="photo.uploadId || photo.externalUrl" class="shop-form-photo">
        <up-image :src="photo.url" mode="aspectFill" width="100rpx" height="72rpx" radius="9rpx" />
        <text class="micro">{{ index === 0 ? '封面' : '第 ' + (index + 1) + ' 张' }}</text>
        <view class="shop-photo-actions">
          <AppButton v-if="index > 0" variant="quiet" size="small" :disabled="uploading" @click="movePhoto(index, 0)">设为封面</AppButton>
          <AppButton v-if="index > 0" variant="quiet" size="small" :disabled="uploading" @click="movePhoto(index, index - 1)">上移</AppButton>
          <AppButton v-if="index < photos.length - 1" variant="quiet" size="small" :disabled="uploading" @click="movePhoto(index, index + 1)">下移</AppButton>
          <AppButton variant="quiet" size="small" :disabled="uploading" @click="emit('update:photos', photos.filter((_, i) => i !== index))">移除</AppButton>
        </view>
      </view>
      <PhotoPicker :remaining="9 - photos.length" label="相册或拍照" :disabled="disabled || uploading" :loading="uploading"
        @select="emit('upload', $event)" @link="addPhotoLink" @error="emit('error', $event)" />
    </view>

    <view class="shop-form-section">
      <text class="section-title">核验清单</text>
      <up-checkbox-group :model-value="selectedChecks" placement="column" active-color="#73151D" class="shop-checks" @change="setChecks">
        <up-checkbox v-for="(label, index) in verificationChecks" :key="label" :name="String(index)" :label="label" />
      </up-checkbox-group>
      <view class="shop-suspect"><text>标记信息存疑</text><up-switch :model-value="form.verifyStatus === 'suspect'" active-color="#73151D"
        @change="emit('field', 'verifyStatus', $event ? 'suspect' : 'pending')" /></view>
    </view>
  </view>
</template>

<style scoped>
.shop-form-section { margin-bottom: 17rpx; padding: 24rpx; border: 1px solid var(--line); border-radius: 22rpx; background: var(--surface); }
.shop-form.embedded .shop-form-section { margin-bottom: 12rpx; padding: 18rpx; border-radius: 14rpx; }
.shop-form.embedded .shop-form-section:last-child { margin-bottom: 0; }
.shop-form-busy { pointer-events: none; }
.shop-form-hint { display: block; margin: 8rpx 0 16rpx; color: var(--muted); font-size: 25rpx; }
.shop-form-photo, .shop-photo-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; }
.shop-form-photo { margin: 0 0 13rpx; }
.shop-checks { display: block; margin: 14rpx 0; }
.shop-suspect { display: flex; align-items: center; justify-content: space-between; min-height: 64rpx; gap: 12rpx; font-size: 26rpx; }
</style>
