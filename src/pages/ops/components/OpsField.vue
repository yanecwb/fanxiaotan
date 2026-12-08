<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Field } from '../lib/operations-editor'
import OpsHoursField from './OpsHoursField.vue'

const props = defineProps<{ field: Field; modelValue: unknown }>()
const emit = defineEmits<{ 'update:modelValue': [value: string | boolean] }>()
const textValue = computed(() => props.modelValue == null ? '' : String(props.modelValue))
const dateOpen = ref(false)
const selectedDate = computed(() => textValue.value ? new Date(textValue.value + 'T12:00:00').getTime() : Date.now())
const dateStart = new Date(1900, 0, 1).getTime()
const dateEnd = new Date(2100, 11, 31).getTime()

function setValue(value: string | number | boolean) {
  emit('update:modelValue', typeof value === 'boolean' ? value : String(value))
}

function setDate(value: number) {
  const date = new Date(value)
  if (Number.isFinite(date.getTime())) {
    const parts = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    emit('update:modelValue', parts.map((part) => String(part).padStart(2, '0')).join('-'))
  }
  dateOpen.value = false
}
</script>

<template>
  <up-form-item :label="field.label" :prop="field.name" :label-position="field.kind === 'toggle' ? 'left' : 'top'">
    <up-switch v-if="field.kind === 'toggle'" :model-value="modelValue === true" active-color="#73151D" @change="setValue" />
    <view v-else-if="field.kind === 'select'" class="ops-select">
      <up-select :current="textValue" label="请选择" :options="field.options || []" key-name="value" label-name="label"
        options-width="100%" show-options-label border :disabled="!field.options?.length" :overlay="false"
        active-color="#73151D" @update:current="setValue" />
    </view>
    <template v-else-if="field.kind === 'date'">
      <view class="date-trigger" @click="dateOpen = true">
        <text>{{ textValue || '选择日期' }}</text><up-icon name="calendar" color="#657667" />
      </view>
      <up-datetime-picker v-if="dateOpen" :show="dateOpen" :model-value="selectedDate" :min-date="dateStart" :max-date="dateEnd"
        mode="date" title="选择日期" confirm-color="#73151D" @update:model-value="setDate" @cancel="dateOpen = false" @close="dateOpen = false" />
    </template>
    <OpsHoursField v-else-if="field.kind === 'time-range'" :model-value="textValue" @update:model-value="setValue" />
    <up-textarea v-else-if="field.kind === 'multiline'" :model-value="textValue" :placeholder="field.hint || '请输入'"
      :maxlength="3500" height="90" @update:model-value="setValue" />
    <up-input v-else :model-value="textValue" :type="field.kind === 'digit' ? 'digit' : 'text'"
      :placeholder="field.hint || '请输入'" :maxlength="1200" clearable @update:model-value="setValue" />
  </up-form-item>
</template>

<style scoped>
.ops-select { width: 100%; min-width: 0; }
.date-trigger { display: flex; justify-content: space-between; align-items: center; width: 100%; min-height: 76rpx; padding: 0 20rpx; border: 1px solid var(--line); border-radius: 9rpx; box-sizing: border-box; color: var(--muted); }
</style>
