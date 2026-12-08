<script setup lang="ts">
import type { Blogger } from '../../shared/domain'
import CreatorAvatar from './CreatorAvatar.vue'

defineProps<{ blogger?: Pick<Blogger, 'name' | 'avatar'>; avatarFileId?: string; status?: string; lazy?: boolean }>()
</script>

<template>
  <view class="blogger-tile">
    <template v-if="blogger">
      <view class="tile-avatar">
        <CreatorAvatar :blogger="blogger" :file-id="avatarFileId" :lazy="lazy" :size="88" />
        <text v-if="status" class="tile-status">{{ status }}</text>
      </view>
      <text class="tile-name">{{ blogger.name }}</text>
    </template>
    <template v-else>
      <view class="tile-avatar tile-placeholder skeleton" />
      <view class="tile-name-placeholder skeleton" />
    </template>
  </view>
</template>

<style scoped>
.blogger-tile { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 146rpx; padding: 0 5rpx; box-sizing: border-box; line-height: 1.3; }
.tile-avatar { position: relative; width: 88rpx; height: 88rpx; }
.tile-name { display: block; width: 100%; margin-top: 9rpx; color: inherit; font-size: 22rpx; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tile-status { position: absolute; inset: auto 0 0; border-radius: 0 0 20rpx 20rpx; background: var(--brand); color: white; font-size: 17rpx; line-height: 26rpx; text-align: center; white-space: nowrap; }
.tile-placeholder { border-radius: 50%; }
.tile-name-placeholder { width: 62%; height: 14rpx; margin: 13rpx 0 3rpx; border-radius: 7rpx; }
</style>
