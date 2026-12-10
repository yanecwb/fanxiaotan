<script setup lang="ts">
import { ref } from 'vue'
import type { MiniProgramTarget } from '../../../../shared/domain'
import { groupBuyAppId, offerDefaults, type Field, type ShopDealsDraft } from '../lib/operations-editor'
import AppButton from '../../../components/AppButton.vue'
import OpsField from './OpsField.vue'
import OpsOfferForm from './OpsOfferForm.vue'

const props = defineProps<{ modelValue: ShopDealsDraft; disabled?: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: ShopDealsDraft]
  uploading: [active: boolean]
  error: [message: string]
}>()
const tabs = [{ name: '添加团购' }, { name: '店铺详情' }]
const formLabel = { fontWeight: '650', color: '#202b24' }
const platformFields: (Field & { name: keyof MiniProgramTarget })[] = [
  { name: 'appId', label: '目标小程序 AppID' },
  { name: 'path', label: '平台店铺页面路径或小程序链接', hint: '填写这家店铺的平台详情页' },
]
const current = ref(0)
const opened = ref('')
const uploading = ref(false)
let serial = 0

function addOffer() {
  let key: string
  do { key = 'draft-' + ++serial } while (props.modelValue.offers.some((offer) => offer.key === key))
  emit('update:modelValue', { ...props.modelValue, offers: [...props.modelValue.offers, { key, form: { ...offerDefaults }, changed: false }] })
  opened.value = key
}

function updateOffer(key: string, form: Record<string, unknown>) {
  const offers = props.modelValue.offers.map((offer) => offer.key === key ? { key, form, changed: true } : offer)
  emit('update:modelValue', { ...props.modelValue, offers })
}

function removeDraft(key: string) {
  emit('update:modelValue', { ...props.modelValue, offers: props.modelValue.offers.filter((offer) => offer.key !== key) })
  if (opened.value === key) opened.value = ''
}

function setPlatformShop(value: MiniProgramTarget | null) {
  emit('update:modelValue', { ...props.modelValue, platformShop: value, platformShopChanged: true })
}

function setPlatformField(field: keyof MiniProgramTarget, value: string | boolean) {
  const target = { appId: groupBuyAppId, path: '', ...props.modelValue.platformShop, [field]: String(value) }
  setPlatformShop(!target.path.trim() && target.appId === groupBuyAppId ? null : target)
}

function setUploading(value: boolean) {
  uploading.value = value
  emit('uploading', value)
}
</script>

<template>
  <view :class="{ 'deals-disabled': disabled }">
    <view class="deals-tabs" :class="{ 'deals-disabled': uploading }">
      <up-tabs :list="tabs" :current="current" :scrollable="false" line-color="#73151D" :item-style="{ height: '72rpx' }"
        @change="current = $event.index" />
    </view>
    <view v-if="current === 0" class="deals-panel">
      <view class="deals-toolbar">
        <text class="deals-hint">套餐可选填</text>
        <AppButton variant="secondary" size="small" icon="plus" :disabled="uploading" @click="addOffer">添加套餐</AppButton>
      </view>
      <view v-for="offer in modelValue.offers" :key="offer.key" class="deal-entry">
        <view class="deals-toolbar">
          <button class="deal-open" :disabled="uploading" @click="opened = opened === offer.key ? '' : offer.key">
            <text class="deal-title">{{ offer.form.title || '新套餐' }}</text>
            <up-icon :name="opened === offer.key ? 'arrow-up' : 'arrow-down'" size="12" />
          </button>
          <AppButton v-if="!offer.form.id" variant="quiet" size="small" :disabled="uploading" @click="removeDraft(offer.key)">移除</AppButton>
          <text v-else class="deals-hint">{{ offer.form.status === 'active' ? '可用' : '停用' }}</text>
        </view>
        <OpsOfferForm v-if="opened === offer.key" :form="offer.form" :disabled="disabled"
          @update:form="updateOffer(offer.key, $event)" @uploading="setUploading" @error="emit('error', $event)" />
      </view>
    </view>
    <view v-else class="deals-panel">
      <text class="deals-hint">配置后，店铺详情会显示「查看平台店铺」入口。</text>
      <up-form :model="modelValue.platformShop || {}" label-position="top" label-width="100%" :label-style="formLabel">
        <OpsField v-for="field in platformFields" :key="field.name" :field="field"
          :model-value="modelValue.platformShop?.[field.name] ?? (field.name === 'appId' ? groupBuyAppId : '')"
          @update:model-value="setPlatformField(field.name, $event)" />
      </up-form>
      <AppButton v-if="modelValue.platformShop" variant="quiet" size="small" @click="setPlatformShop(null)">清除入口</AppButton>
    </view>
  </view>
</template>

<style scoped>
.deals-tabs { margin-top: 10rpx; border-radius: 12rpx; background: var(--brand-soft); }
.deals-disabled { pointer-events: none; }
.deals-panel { display: grid; gap: 12rpx; padding-top: 14rpx; }
.deals-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; min-height: 56rpx; }
.deals-hint { color: var(--muted); font-size: 24rpx; }
.deal-entry { padding: 10rpx 16rpx 14rpx; border: 1px solid var(--line); border-radius: 12rpx; }
.deal-open { display: flex; align-items: center; justify-content: space-between; gap: 10rpx; flex: 1; min-width: 0; margin: 0; padding: 6rpx 0; border-radius: 0; background: transparent; color: var(--ink); font-size: 27rpx; font-weight: 650; text-align: left; }
.deal-open::after { border: 0; }
.deal-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
