<script setup lang="ts">
import { computed } from 'vue'
import type { Field } from '../lib/operations-editor'
import { controlValue } from '../lib/operations'

const props = defineProps<{ field: Field; modelValue: unknown }>()
const emit = defineEmits<{ 'update:modelValue': [value: string | boolean] }>()
const textValue = computed(() => props.modelValue == null ? '' : String(props.modelValue))
const selected = computed(() => props.field.options?.findIndex(({ value }) => value === props.modelValue) ?? -1)
const selectedLabel = computed(() => props.field.options?.[selected.value]?.label || '请选择')

function select(event: { detail: { value: number | string } }) {
  const option = props.field.options?.[Number(event.detail.value)]
  if (option) emit('update:modelValue', option.value)
}
function setToggle(event: unknown) { emit('update:modelValue', controlValue<boolean>(event)) }
function setText(event: unknown) { emit('update:modelValue', String(controlValue(event))) }
</script>

<template>
  <view class="ops-field" :class="{ 'toggle-field': field.kind === 'toggle' }">
    <text class="field-label">{{ field.label }}</text>
    <switch v-if="field.kind === 'toggle'" :checked="modelValue === true" color="#164b39" @change="setToggle" />
    <picker v-else-if="field.kind === 'select'" :disabled="!field.options?.length" :range="field.options || []" range-key="label" :value="Math.max(selected, 0)" @change="select">
      <view class="field selectable">{{ selectedLabel }}<text>⌄</text></view>
    </picker>
    <picker v-else-if="field.kind === 'date'" mode="date" :value="textValue" @change="setText">
      <view class="field selectable">{{ textValue || '选择日期' }}<text>⌄</text></view>
    </picker>
    <textarea v-else-if="field.kind === 'multiline'" class="field multiline" :value="textValue" :placeholder="field.hint || '请输入'" :maxlength="3500" @input="setText" />
    <input v-else class="field" :type="field.kind === 'digit' ? 'digit' : 'text'" :value="textValue" :placeholder="field.hint || '请输入'" :maxlength="1200" @input="setText" />
  </view>
</template>

<style scoped>
.ops-field { margin-bottom: 23rpx; }
.toggle-field { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.toggle-field .field-label { margin: 0; }
.selectable { display: flex; align-items: center; gap: 14rpx; justify-content: space-between; }
.selectable text { color: var(--muted); }
.multiline { height: 174rpx; padding: 17rpx 24rpx; }
</style>
