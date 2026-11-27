<script setup lang="ts">
import AppButton from './AppButton.vue'

const props = defineProps<{ disabled?: boolean; currentLink?: string }>()
const emit = defineEmits<{ select: [link: string]; error: [message: string] }>()

function enterLink() {
  wx.showModal({
    title: '图片链接',
    editable: true,
    content: props.currentLink,
    placeholderText: '粘贴 HTTPS 图片直链',
    confirmText: '使用链接',
    success: ({ confirm, content }) => {
      if (!confirm || props.disabled) return
      const link = content?.trim() || ''
      if (link.length > 1200 || !/^https:\/\/[^/?#@\s\\]+(?:[/?#][^\s\\]*)?$/i.test(link)) {
        emit('error', '请输入有效的 HTTPS 图片链接')
        return
      }
      emit('select', link)
    },
    fail: () => emit('error', '无法打开链接输入，请重试'),
  })
}
</script>

<template>
  <AppButton variant="secondary" size="small" :disabled="disabled" @click="enterLink">
    {{ currentLink ? '更换图片链接' : '使用图片链接' }}
  </AppButton>
</template>
