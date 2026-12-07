<script setup lang="ts">
import { computed } from 'vue'
import { appTabBarCapsuleHeight, appTabBarFloatingGap } from '../lib/layout'

const props = defineProps<{ active: 0 | 1; height: number }>()
const emit = defineEmits<{ 'update:active': [index: 0 | 1] }>()
const tabs = [
  { name: '探店', inactiveIcon: '/static/tabbar/home.png', activeIcon: '/static/tabbar/home_active.png' },
  { name: '我的', inactiveIcon: '/static/tabbar/my.png', activeIcon: '/static/tabbar/my_active.png' },
]
const itemStyle = { height: `${appTabBarCapsuleHeight - 14}px`, padding: '0' }
const capsuleStyle = computed(() => ({
  height: appTabBarCapsuleHeight + 'px',
  bottom: (props.height - appTabBarCapsuleHeight - appTabBarFloatingGap) + 'px',
}))

function select({ index }: { index: number }) {
  if (index === 0 || index === 1) emit('update:active', index)
}
</script>

<template>
  <view class="app-tabbar" :style="capsuleStyle" aria-label="底部导航">
    <view class="app-tabbar-lens" :class="{ 'app-tabbar-lens--profile': active === 1 }" aria-hidden="true" />
    <view class="app-tabbar-tabs">
      <up-tabs :list="tabs" :current="active" :scrollable="false" :item-style="itemStyle" :line-height="0"
        line-color="transparent" @change="select">
        <template #content="{ item, index }">
          <view class="app-tabbar-item" :class="{ 'app-tabbar-item--active': active === index }"
            role="tab" :aria-label="item.name" :aria-selected="active === index">
            <image class="app-tabbar-icon" :src="item.inactiveIcon" mode="aspectFit" aria-hidden="true" />
            <image class="app-tabbar-icon app-tabbar-icon--active" :src="item.activeIcon" mode="aspectFit" aria-hidden="true" />
          </view>
        </template>
      </up-tabs>
    </view>
  </view>
</template>

<style scoped>
.app-tabbar {
  position: fixed;
  z-index: 20;
  left: 50%;
  width: calc(100% - 140rpx);
  max-width: 360px;
  transform: translateX(-50%);
  box-sizing: border-box;
  padding: 6px;
  border: 1px solid rgba(255, 255, 255, .85);
  border-radius: 999px;
  background: linear-gradient(135deg, rgba(255, 255, 255, .94), rgba(255, 249, 245, .88) 56%, rgba(247, 231, 233, .92));
  box-shadow: 0 8px 28px rgba(70, 27, 32, .14), 0 2px 6px rgba(70, 27, 32, .06), inset 0 1px 1px rgba(255, 255, 255, .95), inset 0 -1px 1px rgba(115, 21, 29, .08);
}
.app-tabbar-lens {
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 6px;
  width: calc(50% - 10px);
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, .8);
  border-radius: 999px;
  background: linear-gradient(135deg, rgba(255, 255, 255, .85), rgba(231, 197, 202, .48));
  box-shadow: 0 2px 6px rgba(115, 21, 29, .09), inset 0 1px 1px rgba(255, 255, 255, .95);
  pointer-events: none;
  transition: transform .2s cubic-bezier(.22, .68, .2, 1);
}
.app-tabbar-lens--profile { transform: translateX(calc(100% + 8px)); }
.app-tabbar-tabs { position: relative; }
.app-tabbar-item {
  position: relative;
  width: 40rpx;
  height: 40rpx;
}
.app-tabbar-icon {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.app-tabbar-icon--active,
.app-tabbar-item--active .app-tabbar-icon { opacity: 0; }
.app-tabbar-item--active .app-tabbar-icon--active { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .app-tabbar-lens { transition: none; }
}
</style>
