<script setup lang="ts" generic="Item extends { id: string }">
import { computed } from 'vue'

const props = defineProps<{ items: readonly Item[] }>()
defineSlots<{ default(props: { item: Item }): unknown }>()

const columns = computed(() => {
  const left: Item[] = []
  const right: Item[] = []
  props.items.forEach((item, index) => (index % 2 === 0 ? left : right).push(item))
  return [left, right]
})
</script>

<template>
  <view class="waterfall">
    <view v-for="(column, index) in columns" :key="index" class="waterfall-column">
      <template v-for="item in column" :key="item.id">
        <slot :item="item" />
      </template>
    </view>
  </view>
</template>

<style scoped>
.waterfall { display: flex; gap: 16rpx; align-items: flex-start; }
.waterfall-column { display: flex; flex: 1 1 0; min-width: 0; flex-direction: column; gap: 16rpx; }
</style>
