<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { FeedbackType } from '../../../shared/domain'
import { feedbackLabels } from '../../../shared/domain'
import { api, errorMessage } from '../../lib/api'

const kind = ref('feedback')
const subject = ref('')
const shopId = ref('')
const city = ref('')
const source = ref('')
const type = ref<FeedbackType>('address')
const note = ref('')
const error = ref('')
const busy = ref(false)
const receipt = ref('')
const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`

function goBack() { uni.navigateBack({ fail: () => uni.reLaunch({ url: '/pages/map/index' }) }) }

async function submit() {
  if (busy.value || receipt.value) return
  error.value = ''
  busy.value = true
  try {
    const result = kind.value === 'request'
      ? await api<{ id: string }>('submitShopRequest', { requestId, name: subject.value, city: city.value, source: source.value })
      : await api<{ id: string }>('submitFeedback', { requestId, shopId: shopId.value, type: type.value, note: note.value })
    receipt.value = result.id
  } catch (failure) {
    error.value = errorMessage(failure)
  } finally {
    busy.value = false
  }
}

onLoad((query) => {
  kind.value = query?.kind === 'request' ? 'request' : 'feedback'
  subject.value = decodeURIComponent(query?.name ?? '')
  city.value = decodeURIComponent(query?.city ?? '')
  shopId.value = query?.id ?? ''
  uni.setNavigationBarTitle({ title: kind.value === 'request' ? '申请收录' : '信息反馈' })
})
</script>

<template>
  <view class="content-shell submit-page">
    <view v-if="receipt" class="state confirm">
      <view class="checkmark">✓</view><text class="section-title">已提交</text>
      <text class="confirm-text">{{ kind === 'request' ? '运营会核对门店和来源。' : '运营会核对你反馈的信息。' }}</text>
      <button class="button secondary" @click="goBack">返回</button>
    </view>
    <view v-else class="form-card">
      <template v-if="kind === 'request'">
        <view class="form-row"><text class="field-label">门店名称</text><input v-model="subject" class="field" maxlength="100" placeholder="输入门店名称" /></view>
        <view class="form-row"><text class="field-label">城市</text><input v-model="city" class="field" maxlength="30" placeholder="例如成都" /></view>
        <view class="form-row"><text class="field-label">来源</text><input v-model="source" class="field" maxlength="500" placeholder="填写博主名称或粘贴来源链接" /></view>
      </template>
      <template v-else>
        <text class="section-title">{{ subject || '门店信息有误' }}</text>
        <radio-group class="options" @change="type = $event.detail.value as FeedbackType">
          <label v-for="(label, key) in feedbackLabels" :key="key" class="option"><text>{{ label }}</text><radio :value="key" :checked="type === key" color="#164b39" /></label>
        </radio-group>
        <textarea v-model="note" class="field details" maxlength="500" placeholder="补充说明（选填）" />
      </template>
      <text v-if="error" class="form-error">{{ error }}</text>
      <button class="button submit-button" :loading="busy" :disabled="busy" @click="submit">{{ kind === 'request' ? '提交申请' : '提交反馈' }}</button>
    </view>
  </view>
</template>

<style scoped>
.submit-page { padding: 25rpx; }
.form-card { padding: 23rpx; background: var(--surface); border: 2rpx solid var(--line); border-radius: 23rpx; }
.form-row { margin-bottom: 24rpx; }
.options { margin: 16rpx 0 20rpx; }
.option { display: flex; justify-content: space-between; align-items: center; padding: 18rpx 0; min-height: 55rpx; border-bottom: 2rpx solid var(--line); }
.details { padding: 18rpx 23rpx; height: 200rpx; }
.submit-button { width: 100%; margin-top: 25rpx; }
.form-error { display: block; color: var(--orange); margin-top: 17rpx; }
.checkmark { display: grid; place-items: center; width: 88rpx; height: 88rpx; border-radius: 50%; background: var(--green-soft); color: var(--green); font-size: 48rpx; margin: 0 auto 20rpx; }
.confirm-text { display: block; margin-top: 16rpx; }
</style>
