<script setup lang="ts">
import { ref } from 'vue'
import AppButton from './AppButton.vue'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const open = ref(false)
const selected = ref<number[]>([])
const pad = (value: number) => String(value).padStart(2, '0')
const hours = Array.from({ length: 24 }, (_, index) => pad(index) + '时')
const minutes = Array.from({ length: 60 }, (_, index) => pad(index) + '分')
const columns = [hours, minutes, hours, minutes]

function choose() {
  const match = /^(\d{1,2}):([0-5]\d)\s*[-–—~至]\s*(\d{1,2}):([0-5]\d)(?:（次日）)?$/.exec(props.modelValue.trim())
  const range = match?.slice(1).map(Number)
  selected.value = range && range[0] < 24 && range[2] < 24 ? range : [9, 0, 22, 0]
  open.value = true
}

function confirm({ indexs }: { indexs: number[] }) {
  const [startHour, startMinute, endHour, endMinute] = indexs
  const start = startHour * 60 + startMinute
  const end = endHour * 60 + endMinute
  if (start === end) {
    uni.showToast({ title: '开始和结束时间不能相同', icon: 'none' })
    return
  }
  emit('update:modelValue', `${pad(startHour)}:${pad(startMinute)}–${pad(endHour)}:${pad(endMinute)}${end < start ? '（次日）' : ''}`)
  open.value = false
}
</script>

<template>
  <view class="hours-field">
    <button class="hours-trigger" @click="choose">
      <text>{{ modelValue || '选择营业时段' }}</text><up-icon name="clock" size="16" color="#657667" />
    </button>
    <AppButton v-if="modelValue" variant="quiet" size="small" @click="emit('update:modelValue', '')">清除</AppButton>
    <up-picker v-if="open" :show="open" :columns="columns" :default-index="selected" title="开始营业 → 结束营业" confirm-color="#73151D"
      @confirm="confirm" @cancel="open = false" @close="open = false" />
  </view>
</template>

<style scoped>
.hours-field { display: flex; align-items: center; gap: 12rpx; width: 100%; }
.hours-trigger { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; flex: 1; min-width: 0; min-height: 76rpx; padding: 8rpx 20rpx; border: 1px solid var(--line); border-radius: 9rpx; background: var(--surface); color: var(--ink); font-size: 27rpx; line-height: 1.45; text-align: left; }
</style>
