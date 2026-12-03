<script setup lang="ts">
import { computed } from 'vue'
import { appTabBarHeight } from '../lib/layout'

const props = defineProps<{ active: 'explore' | 'profile'; height?: number }>()
const tabs = [
  { name: 'explore', label: '探店', url: '/pages/map/index', icon: '/static/tabbar/home.png', activeIcon: '/static/tabbar/home_active.png' },
  { name: 'profile', label: '我的', url: '/pages/profile/index', icon: '/static/tabbar/my.png', activeIcon: '/static/tabbar/my_active.png' },
]
const surfaceStyle = { margin: '0', padding: '0', borderRadius: '0' }
const height = computed(() => (props.height ?? appTabBarHeight()) + 'px')

function switchPage(name: string | number) {
  const tab = tabs.find((item) => item.name === name)
  if (tab && tab.name !== props.active) uni.switchTab({ url: tab.url })
}
</script>

<template>
  <view class="app-tabbar-space" :style="{ height }">
    <view class="app-tabbar" :style="{ height }" aria-label="底部导航">
      <up-tabbar :value="active" :fixed="false" :placeholder="false" :safe-area-inset-bottom="false" :border="false"
        style-type="pill" animation-type="scale" :icon-scale="1.05" background-color="transparent"
        active-color="#73151D" inactive-color="#756460" active-background-color="#F5E5E7"
        :custom-style="surfaceStyle" @change="switchPage">
        <up-tabbar-item v-for="tab in tabs" :key="tab.name" :name="tab.name" :text="tab.label"
          :icon="tab.icon" :active-icon="tab.activeIcon" />
      </up-tabbar>
    </view>
  </view>
</template>

<style scoped>
.app-tabbar {
  position: fixed;
  z-index: 20;
  right: 0;
  bottom: 0;
  left: 0;
  box-sizing: border-box;
  padding: 6px 20rpx 0;
  border-top: 1px solid #eedddd;
  border-radius: 32rpx 32rpx 0 0;
  background: #fffefa;
  box-shadow: 0 -6rpx 24rpx rgba(76, 28, 31, .11);
}
</style>
