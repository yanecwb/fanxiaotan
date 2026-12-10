<script setup lang="ts">
import { computed, ref } from 'vue'
import { verificationChecks, type ShopCategory } from '../../../../shared/domain'
import { errorMessage } from '../../../lib/api'
import { prepareShopPhoto, type ShopPhotoDraft } from '../lib/upload-media'
import { catalogFields, type ShopDealsDraft } from '../lib/operations-editor'
import AppButton from '../../../components/AppButton.vue'
import ShopCategorySheet from '../../../components/ShopCategorySheet.vue'
import OpsField from './OpsField.vue'
import OpsShopDeals from './OpsShopDeals.vue'
import PhotoPicker from './PhotoPicker.vue'
import PhotoSizeBadge from './PhotoSizeBadge.vue'

const props = defineProps<{
  form: Record<string, unknown>
  checks: boolean[]
  photos: ShopPhotoDraft[]
  deals: ShopDealsDraft
  embedded?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{
  field: [name: string, value: string | boolean]
  'update:checks': [value: boolean[]]
  'update:photos': [value: ShopPhotoDraft[]]
  'update:deals': [value: ShopDealsDraft]
  uploading: [active: boolean]
  error: [message: string]
}>()
const labelStyle = { fontWeight: '650', color: '#202b24' }
const shopFields = catalogFields('shops').filter(({ name }) => name !== 'category')
const fields = computed(() => props.embedded ? shopFields.map((field) => field.name === 'status'
  ? { ...field, options: [{ label: '随探店保存', value: 'follow' }, ...(field.options || [])] } : field) : shopFields)
const selectedChecks = computed(() => verificationChecks.flatMap((_, index) => props.checks[index] ? [String(index)] : []))
const allChecked = computed(() => selectedChecks.value.length === verificationChecks.length)
const photoUploading = ref(false)
const offerUploading = ref(false)
const uploading = computed(() => photoUploading.value || offerUploading.value)
const busy = computed(() => props.disabled || uploading.value)
const categoryPickerOpen = ref(false)

function pickCategory(category: ShopCategory | null) {
  categoryPickerOpen.value = false
  if (!category || busy.value) return
  emit('field', 'categoryId', category.id)
  emit('field', 'category', category.name)
}

function setChecks(values: string[]) {
  emit('update:checks', verificationChecks.map((_, index) => values.includes(String(index))))
}

function toggleAllChecks() {
  emit('update:checks', verificationChecks.map(() => !allChecked.value))
}

function movePhoto(index: number, destination: number) {
  const photos = [...props.photos]
  const [photo] = photos.splice(index, 1)
  photos.splice(destination, 0, photo)
  emit('update:photos', photos)
}

function addPhotoLink(link: string) {
  if (props.disabled || uploading.value || props.photos.length >= 9) return
  if (props.photos.some(({ externalUrl }) => externalUrl === link)) {
    emit('error', '这张图片已添加')
    return
  }
  emit('error', '')
  emit('update:photos', [...props.photos, { url: link, externalUrl: link }])
}

async function preparePhotos(paths: string[]) {
  if (props.disabled || uploading.value || props.photos.length >= 9 || !paths.length) return
  photoUploading.value = true
  emit('uploading', true)
  emit('error', '')
  try {
    const photos = [...props.photos]
    for (const path of paths.slice(0, 9 - photos.length)) {
      photos.push(await prepareShopPhoto(path))
      emit('update:photos', [...photos])
    }
  } catch (failure) { emit('error', errorMessage(failure)) }
  finally { photoUploading.value = false; emit('uploading', false) }
}

function setOfferUploading(value: boolean) {
  offerUploading.value = value
  emit('uploading', value)
}
</script>

<template>
  <view class="shop-form" :class="{ embedded, 'shop-form-busy': busy }">
    <view class="shop-form-section">
      <text class="field-label">品类</text>
      <button class="category-trigger" :disabled="busy" @tap="categoryPickerOpen = true">
        <text>{{ form.category || '选择品类' }}</text>
        <up-icon name="arrow-down" size="13" color="#73151D" />
      </button>
      <up-form :model="form" label-position="top" label-width="100%" :label-style="labelStyle">
        <OpsField v-for="field in fields" :key="field.name" :field="field" :model-value="form[field.name]"
          @update:model-value="emit('field', field.name, $event)" />
      </up-form>
    </view>
    <ShopCategorySheet v-if="categoryPickerOpen" allow-create :selected-id="String(form.categoryId || '')"
      @select="pickCategory" @close="categoryPickerOpen = false" />

    <view class="shop-form-section">
      <text class="section-title">店铺图片</text>
      <text class="shop-form-hint">第一张为封面，发布前至少添加一张。</text>
      <view v-for="(photo, index) in photos" :key="photo.uploadId || photo.url" class="shop-form-photo">
        <view style="position: relative; flex: none;">
          <up-image :src="photo.url" mode="aspectFill" width="196rpx" height="134rpx" radius="9rpx" />
          <PhotoSizeBadge v-if="'local' in photo" :bytes="photo.local.full.bytes" />
        </view>
        <view class="shop-photo-info">
          <text class="micro">{{ index === 0 ? '封面' : '第 ' + (index + 1) + ' 张' }}</text>
          <view class="shop-photo-actions">
            <AppButton v-if="index > 0" variant="quiet" size="small" :disabled="uploading" @click="movePhoto(index, 0)">设为封面</AppButton>
            <button v-if="index > 0" class="shop-photo-action" :disabled="busy" aria-label="上移图片"
              @click="movePhoto(index, index - 1)">
              <image class="shop-photo-icon" src="/static/move_up.png" mode="aspectFit" />
            </button>
            <button v-if="index < photos.length - 1" class="shop-photo-action" :disabled="busy" aria-label="下移图片"
              @click="movePhoto(index, index + 1)">
              <image class="shop-photo-icon" src="/static/move_down.png" mode="aspectFit" />
            </button>
            <button class="shop-photo-action" :disabled="busy" aria-label="移除图片"
              @click="emit('update:photos', photos.filter((_, i) => i !== index))">
              <image class="shop-photo-icon" src="/static/del.png" mode="aspectFit" />
            </button>
          </view>
        </view>
      </view>
      <PhotoPicker :remaining="9 - photos.length" label="相册或拍照" :disabled="busy" :loading="photoUploading"
        @select="preparePhotos" @link="addPhotoLink" @error="emit('error', $event)" />
    </view>

    <view class="shop-form-section">
      <view class="shop-checks-header">
        <text class="section-title">核验清单</text>
        <AppButton variant="quiet" size="small" :disabled="disabled" @click="toggleAllChecks">
          {{ allChecked ? '取消全选' : '全选' }}
        </AppButton>
      </view>
      <up-checkbox-group :model-value="selectedChecks" placement="column" active-color="#73151D" class="shop-checks" @change="setChecks">
        <up-checkbox v-for="(label, index) in verificationChecks" :key="label" :name="String(index)" :label="label" />
      </up-checkbox-group>
      <view class="shop-suspect"><text>标记信息存疑</text><up-switch :model-value="form.verifyStatus === 'suspect'" active-color="#73151D"
        @change="emit('field', 'verifyStatus', $event ? 'suspect' : 'pending')" /></view>
    </view>
    <view class="shop-form-section">
      <text class="section-title">团购与平台店铺（选填）</text>
      <OpsShopDeals :model-value="deals" :disabled="disabled || uploading"
        @update:model-value="emit('update:deals', $event)" @uploading="setOfferUploading" @error="emit('error', $event)" />
    </view>
  </view>
</template>

<style scoped>
.shop-form-section { margin-bottom: 17rpx; padding: 24rpx; border: 1px solid var(--line); border-radius: 22rpx; background: var(--surface); }
.shop-form.embedded .shop-form-section { margin-bottom: 12rpx; padding: 18rpx; border-radius: 14rpx; }
.shop-form.embedded .shop-form-section:last-child { margin-bottom: 0; }
.shop-form-busy { pointer-events: none; }
.category-trigger { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; width: 100%; min-height: 70rpx; padding: 0 17rpx; border: 1px solid var(--line); border-radius: 8rpx; background: var(--surface); color: var(--ink); text-align: left; font-size: 26rpx; }
.shop-form-hint { display: block; margin: 8rpx 0 16rpx; color: var(--muted); font-size: 25rpx; }
.shop-photo-info { display: flex; align-items: center; justify-content: space-between; gap: 10rpx; }
.shop-form-photo, .shop-photo-actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10rpx;  }
.shop-form-photo { margin: 0 0 13rpx; }
.shop-photo-action { display: flex; flex: none; align-items: center; justify-content: center; width: 60rpx; height: 60rpx; padding: 0; border-radius: 18rpx; background: var(--brand-soft); }
.shop-photo-icon { display: block; width: 30rpx; height: 30rpx; }
.shop-form-busy .shop-photo-action { opacity: 0.5; }
.shop-checks-header { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.shop-checks-header .section-title { margin-bottom: 0; }
.shop-checks { display: block; margin: 14rpx 0; }
.shop-suspect { display: flex; align-items: center; justify-content: space-between; min-height: 64rpx; gap: 12rpx; font-size: 26rpx; }
</style>
