<script setup lang="ts">
import { computed, ref } from 'vue'
import AppButton from './AppButton.vue'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const ranges = computed(() => props.modelValue.split(/[;；\r\n]+/).map((range) => range.trim()).filter(Boolean))
const editingIndex = ref<number | null>(null)
const selected = ref<number[]>([])
const maxHoursLength = 120
const pad = (value: number) => String(value).padStart(2, '0')
const hours = Array.from({ length: 24 }, (_, index) => pad(index) + '时')
const minutes = Array.from({ length: 60 }, (_, index) => pad(index) + '分')
const columns = [hours, minutes, hours, minutes]

function choose(index: number) {
  const match = /^(\d{1,2}):([0-5]\d)\s*[-–—~至]\s*(\d{1,2}):([0-5]\d)(?:（次日）)?$/.exec(ranges.value[index] || '')
  const range = match?.slice(1).map(Number)
  selected.value = range && range[0] < 24 && range[2] < 24 ? range : [9, 0, 22, 0]
  editingIndex.value = index
}

function closePicker() {
  editingIndex.value = null
}

function removeRange(index: number) {
  emit('update:modelValue', ranges.value.filter((_, position) => index !== position).join('；'))
}

function confirm({ indexs }: { indexs: number[] }) {
  const index = editingIndex.value
  if (index === null) return
  const [startHour, startMinute, endHour, endMinute] = indexs
  const start = startHour * 60 + startMinute
  const end = endHour * 60 + endMinute
  if (start === end) {
    uni.showToast({ title: '开始和结束时间不能相同', icon: 'none' })
    return
  }
  const next = [...ranges.value]
  next[index] = `${pad(startHour)}:${pad(startMinute)}–${pad(endHour)}:${pad(endMinute)}${end < start ? '（次日）' : ''}`
  const value = next.join('；')
  if (value.length > maxHoursLength) {
    uni.showToast({ title: '营业时间已达长度上限，请减少时段', icon: 'none' })
    return
  }
  emit('update:modelValue', value)
  closePicker()
}
</script>

<template>
  <view class="hours-field">
    <view v-for="(range, index) in ranges" :key="index" class="hours-row">
      <button class="hours-trigger" @click="choose(index)">
        <text>{{ range }}</text><up-icon name="clock" size="16" color="#657667" />
      </button>
      <AppButton variant="quiet" size="small" @click="removeRange(index)">移除</AppButton>
    </view>
    <view class="hours-add">
      <AppButton variant="secondary" size="small" icon="plus" @click="choose(ranges.length)">添加营业时段</AppButton>
    </view>
    <up-picker v-if="editingIndex !== null" :show="true" :columns="columns" :default-index="selected"
      title="开始营业 → 结束营业" confirm-color="#73151D" @confirm="confirm" @cancel="closePicker" @close="closePicker" />
  </view>
</template>

<style scoped>
.hours-field { display: flex; flex-direction: column; align-items: stretch; gap: 12rpx; width: 100%; min-width: 0; }
.hours-row { display: flex; align-items: center; gap: 12rpx; }
.hours-add { align-self: flex-start; }
.hours-trigger { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; flex: 1; min-width: 0; min-height: 76rpx; padding: 8rpx 20rpx; border: 1px solid var(--line); border-radius: 9rpx; background: var(--surface); color: var(--ink); font-size: 27rpx; line-height: 1.45; text-align: left; }
</style>
