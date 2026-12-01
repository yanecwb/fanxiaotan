<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppButton from '../../components/AppButton.vue'
import UserAvatar from '../../components/UserAvatar.vue'
import { errorMessage } from '../../lib/api'
import { loadMyProfile, myProfile } from '../../lib/user-profile'

const loading = ref(!myProfile.value)
const error = ref('')

async function load() {
  loading.value = !myProfile.value
  error.value = ''
  try { await loadMyProfile(10 * 60 * 1000) }
  catch (failure) { error.value = errorMessage(failure) }
  finally { loading.value = false }
}

function openEditor() {
  wx.navigateTo({ url: '/pages/profile/editor' })
}

function openPrivacy() {
  if (typeof wx.openPrivacyContract === 'function') {
    wx.openPrivacyContract({
      fail: () => wx.showToast({ title: '暂时无法打开隐私保护指引', icon: 'none' }),
    })
  } else {
    wx.showToast({ title: '请更新微信后查看隐私保护指引', icon: 'none' })
  }
}

onLoad(load)
</script>

<template>
  <view class="content-shell profile-screen">
    <view class="profile-card">
      <template v-if="loading">
        <view class="avatar-placeholder skeleton" />
        <view class="name-placeholder skeleton" />
      </template>
      <template v-else-if="error">
        <text class="profile-error">{{ error }}</text>
        <AppButton variant="secondary" size="small" @click="load">重新加载</AppButton>
      </template>
      <template v-else>
        <UserAvatar :src="myProfile?.avatar" />
        <text class="profile-name">{{ myProfile?.nickname || '微信用户' }}</text>
        <AppButton size="small" icon="edit-pen" @click="openEditor">编辑资料</AppButton>
      </template>
    </view>
    <view class="privacy-card">
      <up-cell title="隐私保护指引" icon="lock" is-link :border="false" @click="openPrivacy" />
    </view>
  </view>
</template>

<style scoped>
.profile-screen { padding: 16rpx 28rpx calc(32rpx + env(safe-area-inset-bottom)); }
.profile-card, .privacy-card { border: 1px solid var(--line); border-radius: 32rpx; background: var(--surface); }
.profile-card { display: flex; flex-direction: column; align-items: center; min-height: 330rpx; justify-content: center; gap: 22rpx; padding: 36rpx 28rpx; box-sizing: border-box; }
.profile-name { max-width: 100%; font-size: 40rpx; line-height: 1.3; font-weight: 720; overflow-wrap: anywhere; text-align: center; }
.profile-error { color: var(--muted); font-size: 26rpx; text-align: center; }
.avatar-placeholder { width: 144rpx; height: 144rpx; border-radius: 50%; }
.name-placeholder { width: 136rpx; height: 26rpx; border-radius: 13rpx; }
.privacy-card { margin-top: 20rpx; }
</style>
