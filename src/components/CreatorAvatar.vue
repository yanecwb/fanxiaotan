<script setup lang="ts">
import type { Blogger } from '../../shared/domain'

defineProps<{ blogger: Blogger }>()
</script>

<template>
  <view class="avatar" :style="{ backgroundColor: blogger.color }" :aria-label="blogger.name">
    <image v-if="blogger.avatar" :src="blogger.avatar" mode="aspectFill" />
    <text v-else>{{ blogger.name.slice(0, 1) }}</text>
  </view>
</template>
