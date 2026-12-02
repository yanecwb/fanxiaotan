<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  variant?: 'primary' | 'secondary' | 'quiet'
  size?: 'normal' | 'small'
  icon?: string
  disabled?: boolean
  loading?: boolean
  fullWidth?: boolean
}>()
defineEmits<{ click: [] }>()

const buttonStyle = computed(() => ({
  height: props.size === 'small' ? '64rpx' : '84rpx',
  padding: props.size === 'small' ? '0 22rpx' : '0 30rpx',
  borderRadius: '18rpx', fontWeight: 650,
  ...(props.fullWidth ? { width: '100%' } : {}),
  ...(props.variant === 'quiet' ? { backgroundColor: '#F4E5E7', color: '#73151D', borderColor: '#F4E5E7' } : {}),
  ...(props.variant === 'secondary' ? { backgroundColor: '#fffefa', color: '#73151D', borderColor: '#D8B0B5' } : {}),
}))
</script>

<template>
  <up-button type="primary" :size="size || 'normal'" :icon="icon" :plain="variant === 'secondary'"
    color="#73151D" :icon-color="variant === 'quiet' || variant === 'secondary' ? '#73151D' : '#fff'"
    :hairline="false" :disabled="disabled" :loading="loading"
    :custom-style="buttonStyle" @click="$emit('click')"><slot /></up-button>
</template>
