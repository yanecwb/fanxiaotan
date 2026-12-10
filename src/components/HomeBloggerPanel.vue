<script setup lang="ts">
import { computed } from 'vue'
import type { Blogger } from '../../shared/domain'
import { HOME_BLOGGER_COUNT } from '../lib/blogger-directory'
import CreatorAvatar from './CreatorAvatar.vue'
import EmptyState from './EmptyState.vue'

const props = defineProps<{ bloggers: Blogger[]; selectedIds: string[]; state: 'idle' | 'loading' | 'ready' | 'error' }>()
const emit = defineEmits<{ viewAll: []; select: [blogger: Blogger]; profile: [id: string]; remove: [id: string]; retry: [] }>()
const entries = computed(() => props.bloggers.map((blogger) => ({ blogger, selected: props.selectedIds.includes(blogger.id) })))
</script>

<template>
  <view class="creators-panel">
    <view class="creators-heading">
      <text class="panel-title">探店博主</text>
      <button class="creators-more" @click="emit('viewAll')">
        查看全部<up-icon name="arrow-right" size="10" color="#73151D" />
      </button>
    </view>
    <view v-if="!bloggers.length && (state === 'idle' || state === 'loading')" class="creators-grid" aria-label="正在加载探店博主">
      <view v-for="slot in HOME_BLOGGER_COUNT" :key="slot" class="creator">
        <view class="avatar-border"><view class="creator-skeleton-avatar skeleton" /></view>
        <view class="creator-skeleton-name skeleton" />
      </view>
    </view>
    <view v-else-if="bloggers.length" class="creators-grid">
      <view v-for="{ blogger, selected } in entries" :key="blogger.id" class="creator-entry" :class="{ active: selected }">
        <view class="creator">
          <button class="creator-avatar-button" :aria-label="'筛选' + blogger.name + '探过的店铺'"
            :aria-pressed="selected" hover-class="none" @tap="emit('select', blogger)">
            <view class="avatar-border"><CreatorAvatar :blogger="blogger" :size="90" /></view>
          </button>
          <button class="creator-profile" :aria-label="'查看' + blogger.name + '的主页'" hover-class="creator-profile-pressed"
            @tap="emit('profile', blogger.id)">
            <text class="creator-name">{{ blogger.name }}</text>
            <up-icon class="creator-profile-arrow" name="arrow-right" color="var(--creator-link-color)" size="10" aria-hidden="true" />
          </button>
        </view>
        <button v-if="selected" class="creator-remove" :aria-label="'取消选中' + blogger.name" @click.stop="emit('remove', blogger.id)">
          <text class="creator-remove-icon" aria-hidden="true">×</text>
        </button>
      </view>
    </view>
    <view v-else class="creator-empty">
      <button v-if="state === 'error'" class="quiet-link" @click="emit('retry')">加载失败，点此重试</button>
      <EmptyState v-else compact title="暂无已收录博主" />
    </view>
  </view>
</template>

<style scoped>
.panel-title { display: block; font-size: 34rpx; font-weight: 780; margin: 0 0 14rpx 2rpx; line-height: 1.25; }
.creators-heading { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8rpx; }
.creators-heading .panel-title { margin-bottom: 0; }
.creators-more { display: inline-flex; align-items: center; gap: 6rpx; min-height: 58rpx; padding: 0 4rpx 0 18rpx; background: transparent; color: var(--brand); font-size: 24rpx; line-height: 1.25; }
.creators-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 13rpx 10rpx; }
.creator-entry { position: relative; min-width: 0; border-radius: 22rpx; }
.creator-entry.active { background: #F2E1E4; box-shadow: 0 3rpx 0 #D8B0B5, 0 8rpx 14rpx rgba(115, 21, 29, .13); }
.creator { display: flex; align-items: center; flex-direction: column; justify-content: center; width: 100%; height: 138rpx; box-sizing: border-box; padding: 3rpx; }
.creator-avatar-button { display: flex; flex: none; justify-content: center; width: 100%; padding: 0; background: transparent; }
.creator-profile { --creator-link-color: var(--muted); display: flex; flex: 1; align-items: center; justify-content: center; gap: 4rpx; width: 100%; min-height: 0; padding: 0 2rpx; border-radius: 9rpx; background: transparent; color: var(--creator-link-color); line-height: 1.25; font-size: 22rpx; }
.creator-name { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.creator-profile-arrow { flex: none; }
.creator-profile-pressed { background: var(--brand-soft); }
.creator-entry.active .creator-profile { --creator-link-color: var(--brand); font-weight: 750; }
.avatar-border { border: 3rpx solid transparent; border-radius: 50%; padding: 3rpx; }
.creator-entry .avatar-border { box-shadow: 0 4rpx 8rpx rgba(69, 15, 22, .17); }
.creator-entry.active .avatar-border { border-color: #fffefa; background: #fffefa; box-shadow: 0 5rpx 12rpx rgba(115, 21, 29, .24); }
.creator-remove { position: absolute; z-index: 1; top: -7rpx; right: 0; display: flex; align-items: center; justify-content: center; width: 54rpx; height: 54rpx; padding: 0; background: transparent; }
.creator-remove-icon { width: 31rpx; height: 31rpx; box-sizing: border-box; border: 2rpx solid #fffefa; border-radius: 50%; background: #73151D; color: #fff; font-size: 26rpx; font-weight: 650; line-height: 26rpx; text-align: center; box-shadow: 0 2rpx 5rpx rgba(115, 21, 29, .22); }
.creator-skeleton-avatar { width: 90rpx; height: 90rpx; border-radius: 50%; }
.creator-skeleton-name { width: 64%; height: 14rpx; margin: 13rpx 0 7rpx; border-radius: 7rpx; }
.creator-empty { display: flex; align-items: center; justify-content: center; height: 245rpx; font-size: 24rpx; }
.quiet-link { color: var(--brand); background: transparent; font-size: 25rpx; }
</style>
