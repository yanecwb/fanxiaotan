<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  variant?: 'primary' | 'secondary' | 'quiet'
  size?: 'normal' | 'small'
  icon?: string
  disabled?: boolean
  loading?: boolean
}>()
defineEmits<{ click: [] }>()

const buttonStyle = computed(() => ({
  height: props.size === 'small' ? '64rpx' : '84rpx',
  padding: props.size === 'small' ? '0 22rpx' : '0 30rpx',
  borderRadius: '18rpx', fontWeight: 650,
  ...(props.variant === 'quiet' ? { backgroundColor: '#eaf1e9', color: '#164b39', borderColor: '#eaf1e9' } : {}),
  ...(props.variant === 'secondary' ? { backgroundColor: '#fffefa', color: '#164b39', borderColor: '#bed0c3' } : {}),
}))
</script>

<template>
  <up-button type="primary" :size="size || 'normal'" :icon="icon" :plain="variant === 'secondary'"
    color="#164b39" :icon-color="variant === 'quiet' || variant === 'secondary' ? '#164b39' : '#fff'"
    :hairline="false" :disabled="disabled" :loading="loading"
    :custom-style="buttonStyle" @click="$emit('click')"><slot /></up-button>
</template>
