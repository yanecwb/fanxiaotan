<script setup lang="ts">
defineProps<{ modelValue: string; placeholder: string; maxlength?: number; focus?: boolean; actionText?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string]; submit: [value: string] }>()

function submit(value: string) {
  emit('update:modelValue', value)
  emit('submit', value)
}
</script>

<template>
  <up-search :model-value="modelValue" :placeholder="placeholder" :maxlength="maxlength ?? 60" :focus="focus"
    :show-action="!!actionText" :action-text="actionText || '搜索'" :animation="false" height="78rpx"
    shape="square" bg-color="#f3f5ef" border-color="#dfe5da" color="#202b24" search-icon-color="#55705f"
    :action-style="{ color: '#164b39', fontWeight: '650' }"
    @update:model-value="emit('update:modelValue', $event)" @search="submit" @custom="submit" />
</template>
