<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{ active: boolean }>()
const visible = ref(false)
const top = (wx.getWindowInfo().statusBarHeight ?? 20) + 54 + 'px'
let shownAt = 0
let timer: ReturnType<typeof setTimeout> | undefined

watch(() => props.active, (active) => {
  if (timer) clearTimeout(timer)
  if (active) {
    shownAt = Date.now()
    visible.value = true
  } else if (visible.value) {
    timer = setTimeout(() => { visible.value = false }, Math.max(0, 350 - (Date.now() - shownAt)))
  }
}, { immediate: true })
onBeforeUnmount(() => { if (timer) clearTimeout(timer) })
</script>

<template>
  <view v-if="visible" class="refresh-status" :style="{ top }" aria-label="正在刷新">
    <up-loading-icon mode="circle" color="#73151D" size="14" text="正在刷新" text-color="#73151D" text-size="12" />
  </view>
</template>

<style scoped>
.refresh-status { position: fixed; z-index: 40; left: 50%; transform: translate(-50%, 300%); padding: 9px 14px; border: 1px solid #ead3d6; border-radius: 30px; background: #fffefa; box-shadow: 0 3px 12px rgba(76, 28, 31, .12); pointer-events: none; }
</style>
