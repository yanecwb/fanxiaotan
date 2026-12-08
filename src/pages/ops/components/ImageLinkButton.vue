<script setup lang="ts">
import { ref } from 'vue'
import AppButton from '../../../components/AppButton.vue'
import { isHttpsImageLink } from '../../../lib/image-source'

const props = defineProps<{ disabled?: boolean; currentLink?: string }>()
const emit = defineEmits<{ select: [link: string]; error: [message: string] }>()
const editing = ref(false)
const draft = ref('')
const validationError = ref('')

function enterLink() {
  if (props.disabled) return
  draft.value = props.currentLink ?? ''
  validationError.value = ''
  emit('error', '')
  editing.value = true
}

function updateDraft(event: Event) {
  draft.value = (event as CustomEvent<{ value: string }>).detail.value
  validationError.value = ''
}

function applyLink() {
  if (props.disabled || !editing.value) return
  const link = draft.value.trim()
  if (!isHttpsImageLink(link)) {
    validationError.value = '请输入有效的 HTTPS 图片链接'
    return
  }
  emit('select', link)
  editing.value = false
}
</script>

<template>
  <AppButton v-if="!editing" variant="secondary" size="small" :disabled="disabled" @click="enterLink">
    {{ currentLink ? '更换图片链接' : '使用图片链接' }}
  </AppButton>
  <view v-else class="image-link-editor">
    <input class="image-link-input" type="text" :value="draft" :maxlength="-1" :disabled="disabled" :focus="true"
      placeholder="粘贴 HTTPS 图片直链" confirm-type="done"
      @input="updateDraft" @confirm="applyLink" />
    <text v-if="validationError" class="warning-text">{{ validationError }}</text>
    <view class="image-link-actions">
      <AppButton variant="quiet" size="small" @click="editing = false">取消</AppButton>
      <AppButton size="small" :disabled="disabled || !draft.trim()" @click="applyLink()">使用链接</AppButton>
    </view>
  </view>
</template>

<style scoped>
.image-link-editor { display: grid; gap: 10rpx; width: 100%; min-width: 0; }
.image-link-input { box-sizing: border-box; width: 100%; min-height: 72rpx; padding: 0 16rpx; border: 1px solid var(--line); border-radius: 14rpx; background: var(--paper); font-size: 26rpx; }
.image-link-actions { display: flex; justify-content: flex-end; gap: 10rpx; }
</style>
