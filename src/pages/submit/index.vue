<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import type { FeedbackType } from '../../../shared/domain'
import { feedbackLabels } from '../../../shared/domain'
import AppButton from '../../components/AppButton.vue'
import { api, errorMessage } from '../../lib/api'
import { markSectionsChanged } from '../../lib/content-revisions'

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
const fromRecords = ref(false)
const formLabel = { fontWeight: '650', color: '#202b24' }
const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`

function goBack() { uni.navigateBack({ fail: () => uni.reLaunch({ url: '/pages/map/index' }) }) }

function viewRequests() {
  if (fromRecords.value) goBack()
  else uni.redirectTo({ url: '/pages/activity/index?kind=request' })
}

function decodeField(value = '') {
  try { return decodeURIComponent(value) }
  catch { return value }
}

async function submit() {
  if (busy.value || receipt.value) return
  error.value = ''
  const request = { requestId, name: subject.value.trim(), city: city.value.trim(), source: source.value.trim() }
  if (kind.value === 'request' && (!request.name || !request.city || !request.source)) {
    error.value = !request.name ? '请填写门店名称' : !request.city ? '请填写所在城市' : '请填写博主名称或来源链接'
    return
  }
  if (kind.value === 'feedback' && type.value === 'other' && !note.value.trim()) {
    error.value = '请填写反馈说明'
    return
  }
  busy.value = true
  try {
    const result = kind.value === 'request'
      ? await api<{ id: string }>('submitShopRequest', request)
      : await api<{ id: string }>('submitFeedback', { requestId, shopId: shopId.value, type: type.value, note: note.value })
    receipt.value = result.id
    markSectionsChanged('tasks')
  } catch (failure) {
    error.value = errorMessage(failure)
  } finally {
    busy.value = false
  }
}

onLoad((query) => {
  kind.value = query?.kind === 'request' ? 'request' : 'feedback'
  fromRecords.value = query?.from === 'records'
  subject.value = decodeField(query?.name)
  city.value = decodeField(query?.city)
  shopId.value = query?.id ?? ''
  uni.setNavigationBarTitle({ title: kind.value === 'request' ? '申请收录' : '信息反馈' })
})
</script>

<template>
  <view class="content-shell submit-page">
    <view v-if="receipt" class="state confirm">
      <view class="checkmark"><up-icon name="checkmark" color="#73151D" size="25" /></view><text class="section-title">已提交</text>
      <text class="confirm-text">{{ kind === 'request' ? '运营会核对门店和来源。' : '运营会核对你反馈的信息。' }}</text>
      <AppButton v-if="kind === 'request'" class="submit-button" @click="viewRequests">查看申请记录</AppButton>
      <AppButton variant="secondary" class="submit-button" @click="goBack">返回</AppButton>
    </view>
    <view v-else class="form-card">
      <up-form :model="{ subject, city, source, note, type }" label-position="top" label-width="100%" :label-style="formLabel">
        <template v-if="kind === 'request'">
          <up-form-item label="门店名称" prop="subject"><up-input v-model="subject" :maxlength="100" placeholder="输入门店名称" clearable /></up-form-item>
          <up-form-item label="城市" prop="city"><up-input v-model="city" :maxlength="30" placeholder="例如成都" clearable /></up-form-item>
          <up-form-item label="来源" prop="source"><up-input v-model="source" :maxlength="500" placeholder="填写博主名称或粘贴来源链接" clearable /></up-form-item>
        </template>
        <template v-else>
          <text class="section-title">{{ subject || '门店信息有误' }}</text>
          <up-form-item label="反馈类型" prop="type">
            <up-radio-group v-model="type" placement="column" active-color="#73151D" class="options">
              <up-radio v-for="(label, key) in feedbackLabels" :key="key" :name="key" :label="label" />
            </up-radio-group>
          </up-form-item>
          <up-form-item :label="type === 'other' ? '反馈说明（必填）' : '补充说明（选填）'" prop="note">
            <up-textarea v-model="note" :maxlength="500" height="110" placeholder="填写需要补充的信息" />
          </up-form-item>
        </template>
      </up-form>
      <up-alert v-if="error" type="error" :description="error" show-icon />
      <AppButton class="submit-button" :loading="busy" :disabled="busy" @click="submit">{{ kind === 'request' ? '提交申请' : '提交反馈' }}</AppButton>
    </view>
  </view>
</template>

<style scoped>
.submit-page { padding: 25rpx; }
.form-card { padding: 24rpx; background: var(--surface); border: 1px solid var(--line); border-radius: 23rpx; }
.options { display: block; margin: 8rpx 0; }
.submit-button { display: block; width: 100%; margin-top: 22rpx; }
.checkmark { display: grid; place-items: center; width: 88rpx; height: 88rpx; border-radius: 50%; background: var(--brand-soft); color: var(--brand); font-size: 48rpx; margin: 0 auto 20rpx; }
.confirm-text { display: block; margin-top: 16rpx; }
</style>
