<script setup lang="ts">
import { computed } from 'vue'
import AppButton from '../../../components/AppButton.vue'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const ranges = computed(() => props.modelValue.split(/[;；\r\n]+/).map((range) => range.trim()).filter(Boolean))
const maxHoursLength = 120
const minutesPerSlot = 30
const pad = (value: number) => String(value).padStart(2, '0')
const slots = Array.from({ length: 24 * 60 / minutesPerSlot }, (_, index) => {
  const minutes = index * minutesPerSlot
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
})
const columns = [slots, slots]
const defaultRange = [slots.indexOf('09:00'), slots.indexOf('22:00')]
const pickerValues = computed(() => ranges.value.map(pickerValue))

function pickerValue(range: string) {
  const match = /^(\d{1,2}):([0-5]\d)\s*[-–—~至]\s*(\d{1,2}):([0-5]\d)(?:（次日）)?$/.exec(range)
  if (!match) return defaultRange
  const [startHour, startMinute, endHour, endMinute] = match.slice(1).map(Number)
  if (startHour >= 24 || endHour >= 24) return defaultRange
  return [
    Math.floor((startHour * 60 + startMinute) / minutesPerSlot),
    Math.ceil((endHour * 60 + endMinute) / minutesPerSlot) % slots.length,
  ]
}

function removeRange(index: number) {
  emit('update:modelValue', ranges.value.filter((_, position) => index !== position).join('；'))
}

function saveRange(index: number, event: { detail: { value: number[] } }) {
  const [start, end] = event.detail.value
  if (!slots[start] || !slots[end]) return
  if (start === end) {
    uni.showToast({ title: '开始和结束时间不能相同', icon: 'none' })
    return
  }
  const next = [...ranges.value]
  next[index] = `${slots[start]}–${slots[end]}${end < start ? '（次日）' : ''}`
  const value = next.join('；')
  if (value.length > maxHoursLength) {
    uni.showToast({ title: '营业时间已达长度上限，请减少时段', icon: 'none' })
    return
  }
  emit('update:modelValue', value)
}
</script>

<template>
  <view class="hours-field">
    <view v-for="(range, index) in ranges" :key="index" class="hours-row">
      <picker class="hours-range-picker" mode="multiSelector" :range="columns" :value="pickerValues[index]" @change="saveRange(index, $event)">
        <view class="hours-trigger">
          <text>{{ range }}</text><up-icon name="clock" size="16" color="#657667" />
        </view>
      </picker>
      <AppButton variant="quiet" size="small" @click="removeRange(index)">移除</AppButton>
    </view>
    <picker class="hours-add" mode="multiSelector" :range="columns" :value="defaultRange" @change="saveRange(ranges.length, $event)">
      <view class="hours-add-button"><up-icon name="plus" size="14" color="#73151D" /><text>添加营业时段</text></view>
    </picker>
  </view>
</template>

<style scoped>
.hours-field { display: flex; flex-direction: column; align-items: stretch; gap: 12rpx; width: 100%; min-width: 0; }
.hours-row { display: flex; align-items: center; gap: 12rpx; }
.hours-range-picker { flex: 1; min-width: 0; }
.hours-add { align-self: flex-start; }
.hours-add-button { display: flex; align-items: center; gap: 7rpx; min-height: 64rpx; padding: 0 22rpx; box-sizing: border-box; border: 1px solid #D8B0B5; border-radius: 18rpx; background: var(--surface); color: var(--brand); font-size: 24rpx; font-weight: 650; }
.hours-trigger { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; min-height: 76rpx; padding: 8rpx 20rpx; box-sizing: border-box; border: 1px solid var(--line); border-radius: 9rpx; background: var(--surface); color: var(--ink); font-size: 27rpx; line-height: 1.45; }
</style>
