<script setup lang="ts">
import { ref, watch } from 'vue'
import EmptyState from './EmptyState.vue'
import RefreshStatus from './RefreshStatus.vue'
import UserAvatar from './UserAvatar.vue'
import { errorMessage } from '../lib/api'
import { readProfileAvatar } from '../lib/media'
import { loadMyProfile, myProfile, profileRefreshing, saveMyProfile } from '../lib/user-profile'

const props = defineProps<{ active: boolean; compact?: boolean }>()
const loading = ref(!myProfile.value)
const error = ref('')
const saving = ref<'avatar' | 'nickname'>()
const saveError = ref('')
const avatarPreview = ref('')
const editingNickname = ref(false)
const nicknameDraft = ref<string>()
const shortcuts = [
  { label: '筷子', src: 'https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/20261207170108.png', tone: 'chopsticks', color: '#FFFEFA' },
  { label: '调羹', src: 'https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/20261207172123.png', tone: 'spoon', color: '#73151D' },
  { label: '叉子', src: 'https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/20261207172200.png', tone: 'fork', color: '#795020' },
  { label: '水杯', src: 'https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/f8c9505c4ff6.png', tone: 'water-cup', color: '#795020' },
]
const visitStats = [
  { label: '我的收藏', icon: '/static/collect_active2.png', url: '/pages/favorites/index' },
  { label: '店铺评论', icon: '/static/comments.png', url: '/pages/activity/index?kind=comments' },
  { label: '我的反馈', icon: '/static/feedback2.png', url: '/pages/activity/index?kind=feedback' },
  { label: '收录申请', icon: '/static/shop-application.png', url: '/pages/activity/index?kind=request' },
] as const

function openActivity(url: string) {
  wx.navigateTo({ url })
}

async function load() {
  loading.value = !myProfile.value
  error.value = ''
  try { await loadMyProfile(10 * 60 * 1000) }
  catch (failure) { if (!myProfile.value) error.value = errorMessage(failure) }
  finally { loading.value = false }
}

async function updateAvatar(path: string | null) {
  if (!myProfile.value || saving.value) return
  saving.value = 'avatar'
  saveError.value = ''
  avatarPreview.value = path ?? ''
  try {
    await saveMyProfile({ avatarBase64: path ? await readProfileAvatar(path) : null })
    wx.showToast({ title: path ? '头像已更新' : '已恢复默认头像', icon: 'success' })
  } catch (failure) { saveError.value = errorMessage(failure) }
  finally {
    avatarPreview.value = ''
    saving.value = undefined
  }
}

function chooseAvatar({ detail }: { detail: { avatarUrl?: string } }) {
  if (detail.avatarUrl) void updateAvatar(detail.avatarUrl)
}

function resetAvatar() {
  if (!myProfile.value?.hasAvatar || saving.value) return
  wx.showActionSheet({
    itemList: ['恢复默认头像'],
    success: ({ tapIndex }) => { if (tapIndex === 0) void updateAvatar(null) },
  })
}

function changeNickname(event: Event) {
  nicknameDraft.value = (event as CustomEvent<{ value: string }>).detail.value
  saveError.value = ''
}

function closeNickname() {
  editingNickname.value = false
  nicknameDraft.value = undefined
  saveError.value = ''
}

async function submitNickname(event: Event) {
  const current = myProfile.value
  if (!current || saving.value) return
  const nickname = (event as CustomEvent<{ value?: { nickname?: string } }>).detail?.value?.nickname?.trim()
  if (nickname == null || (!nickname && (nicknameDraft.value ?? current.nickname).trim())) {
    nicknameDraft.value = undefined
    saveError.value = '请重新填写昵称'
    return
  }
  if (nickname === current.nickname) { closeNickname(); return }
  saving.value = 'nickname'
  saveError.value = ''
  try {
    await saveMyProfile({ nickname })
    closeNickname()
    wx.showToast({ title: '昵称已保存', icon: 'success' })
  } catch (failure) { saveError.value = errorMessage(failure) }
  finally { saving.value = undefined }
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

function checkIn() {
  wx.showToast({ title: '敬请期待！', icon: 'none' })
}

watch(() => props.active, (active) => { if (active && !error.value) void load() }, { immediate: true })
</script>

<template>
  <view class="profile-screen" :class="{ 'profile-screen--compact': compact }">
    <RefreshStatus :active="!!myProfile && profileRefreshing" />
    <view class="profile-banner" aria-hidden="true" />
    <view class="profile-body">
      <view class="profile-identity">
        <view class="identity-row">
          <view class="avatar-frame">
            <view v-if="loading" class="avatar-placeholder skeleton" />
            <button v-else-if="myProfile" class="avatar-picker" open-type="chooseAvatar" aria-label="更换头像"
              :disabled="!!saving" @chooseavatar="chooseAvatar" @longpress="resetAvatar">
              <UserAvatar :src="avatarPreview || myProfile.avatar" />
              <text v-if="saving === 'avatar'" class="avatar-saving">保存中</text>
            </button>
            <UserAvatar v-else />
          </view>
          <view class="identity-copy">
            <view v-if="loading" class="name-placeholder skeleton" aria-label="正在加载资料" />
            <view v-else-if="error" class="profile-error">
              <text>{{ error }}</text>
              <button class="profile-retry" @click="load">重新加载</button>
            </view>
            <form v-else @submit="submitNickname">
              <view class="nickname-row" :class="{ editing: editingNickname }">
                <input class="profile-nickname" name="nickname" type="nickname" maxlength="24" aria-label="编辑昵称"
                  :value="nicknameDraft ?? myProfile?.nickname ?? ''" placeholder="微信用户" placeholder-class="nickname-placeholder"
                  :disabled="!!saving" @focus="editingNickname = true" @input="changeNickname" />
                <view v-if="editingNickname" class="nickname-actions">
                  <button class="nickname-cancel" :disabled="!!saving" @click="closeNickname">取消</button>
                  <button class="nickname-save" form-type="submit" :disabled="!!saving">{{ saving === 'nickname' ? '保存中' : '保存' }}</button>
                </view>
              </view>
            </form>
            <text v-if="saveError" class="save-error">{{ saveError }}</text>
          </view>
        </view>
      </view>

      <view class="visits-card">
        <view class="profile-section-header">
          <view class="profile-section-title">
            干饭工具
            <up-icon name="info-circle" size="16" color="#999" @click="checkIn"/>
         </view>
          <button class="check-in-button" @click="checkIn">
            <view style="display: flex; align-items: center;">
              <text>签到</text>
              <image class="check-in-gift" src="/static/gift.png" mode="aspectFit" />
            </view>
          </button>
        </view>
        <view class="profile-shortcuts">
          <view v-for="item in shortcuts" :key="item.label" class="profile-shortcut">
            <view class="shortcut-icon" :class="item.tone">
              <image :src="item.src" mode="aspectFit" class="shortcut-img" />
            </view>
            <text>{{ item.label }}</text>
          </view>
        </view>
      </view>

      <view class="visits-card">
        <text class="profile-section-title">我的记录</text>
        <view class="visits-stats">
          <button v-for="item in visitStats" :key="item.label" class="visit-stat visit-entry" @tap="openActivity(item.url)">
            <view class="visit-entry-icon">
              <image :src="item.icon" mode="aspectFit" class="visit-entry-img"  />
            </view>
            <text class="count-label">{{ item.label }}</text>
          </button>
        </view>
      </view>

      <view class="footprint-section">
        <text class="profile-section-title">我的足迹</text>
        <EmptyState compact title="暂无探店足迹" />
      </view>
    </view>
    <view class="privacy-row" @click="openPrivacy">
      <up-icon name="lock" size="17" color="#73151D" />
      <text>隐私保护指引</text>
    </view>
  </view>
</template>

<style scoped>
.profile-screen { display: flex; flex-direction: column; box-sizing: border-box; height: 100vh; padding-bottom: calc(var(--explore-tabbar-height) + 12px); background: var(--paper); }
.profile-banner { flex: none; height: var(--explore-header-height); background: #591219 url('https://pub-fa234d73b115449b81ada5c631af54af.r2.dev/Shops_Img/regrgergt.png') bottom / cover no-repeat; }
.profile-body { position: relative; padding: 0 24rpx 34rpx; background: var(--paper); }
.profile-identity { padding: 0 9rpx 0; }
.identity-row { display: flex; align-items: center; gap: 22rpx; }
.avatar-frame { flex: none; margin-top: -82rpx; padding: 5rpx; border-radius: 50%; background: var(--surface); box-shadow: 0 6rpx 18rpx rgba(70, 18, 24, .13); }
.avatar-picker, .avatar-picker[disabled] { position: relative; padding: 0; border-radius: 50%; background: transparent; overflow: hidden; }
.avatar-saving { position: absolute; right: 0; bottom: 0; left: 0; padding: 5rpx 0 11rpx; background: rgba(65, 14, 19, .7); color: #fffefa; font-size: 20rpx; line-height: 1.3; }
.visit-stat { display: flex; flex-direction: column; align-items: center; gap: 6rpx; }
.visit-entry { width: 100%; padding: 0; background: transparent; line-height: normal; }
.visit-entry-icon { display: flex; align-items: center; justify-content: center; height: 54rpx; }
.visit-entry-img { display: block; width: 52rpx; height: 52rpx; }
.count-label { color: #73635F; font-size: 24rpx; line-height: 1.35; white-space: nowrap; }
.identity-copy { flex: 1; min-width: 0; }
.nickname-row { display: flex; align-items: center; gap: 12rpx; min-height: 56rpx; box-sizing: border-box; }
.nickname-row.editing { padding: 4rpx 6rpx 4rpx 12rpx; border-radius: 14rpx; background: #F7EFEB; }
.profile-nickname { flex: 1; min-width: 0; height: 56rpx; color: var(--ink); font-size: 40rpx; font-weight: 780; }
.nickname-placeholder { color: var(--ink); }
.nickname-actions { display: flex; flex: none; gap: 8rpx; }
.nickname-actions button { min-height: 45rpx; box-sizing: border-box; padding: 0 15rpx; border-radius: 22rpx; font-size: 23rpx; line-height: 45rpx; white-space: nowrap; }
.nickname-cancel { background: transparent; color: var(--muted); }
.nickname-save { background: var(--brand); color: #fffefa; }
.nickname-save[disabled] { background: #E8C9CB; color: var(--brand); }
.save-error { display: block; margin-top: 10rpx; color: #8C4C52; font-size: 25rpx; }
.profile-error { display: flex; flex-wrap: wrap; align-items: center; gap: 12rpx; font-size: 25rpx; color: #8C4C52; }
.profile-retry { min-height: 46rpx; padding: 0 17rpx; border-radius: 24rpx; background: var(--brand-soft); color: var(--brand); font-size: 24rpx; }
.avatar-placeholder { width: 168rpx; height: 168rpx; border-radius: 50%; }
.name-placeholder { width: 170rpx; height: 30rpx; border-radius: 15rpx; }
.visits-card { margin-top: 22rpx; padding: 24rpx; border: 1px solid #EDE4DB; border-radius: 30rpx; background: var(--surface); }
.profile-shortcuts { display: grid; grid-template-columns: repeat(4, 1fr); padding-top: 27rpx; }
.profile-shortcut { display: flex; flex-direction: column; align-items: center; gap: 10rpx; padding: 2rpx 0; color: #665450; font-size: 25rpx; }
.shortcut-icon { display: grid; place-items: center; border-radius: 50%; }
.shortcut-icon .shortcut-img { display: block; width: 100rpx; height: 100rpx; border-radius: 50%; box-shadow: 0 8rpx 18rpx rgba(67, 27, 32, .3); }
.shortcut-icon.wine { background: var(--brand); }
.shortcut-icon.rose { background: #F0D9DA; }
.shortcut-icon.amber { background: #F3E0C8; }
.profile-section-header { display: flex; align-items: center; justify-content: space-between; }
.profile-section-title { display: flex; align-items: center; color: var(--ink); font-size: 32rpx; line-height: 1.25; font-weight: 760; }
.check-in-button { min-height: 46rpx; padding: 0 24rpx; border-radius: 50rpx; background: var(--brand); color: #fffefa; font-size: 22rpx; }
.check-in-gift { width: 32rpx; height: 32rpx; margin-left: 10rpx; animation: check-in-gift-shake 2.5s ease-in-out infinite; }
@keyframes check-in-gift-shake {
  0%, 20%, 100% { transform: none; }
  4%, 12% { transform: translateX(-3rpx) rotate(-12deg); }
  8%, 16% { transform: translateX(3rpx) rotate(12deg); }
}
@media (prefers-reduced-motion: reduce) { .check-in-gift { animation: none; } }
.visits-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4rpx; padding-top: 27rpx; }
.visit-stat .count-label { font-size: 22rpx; }
.privacy-row { display: flex; align-items: center; align-self: center; margin-top: auto; color: var(--brand); font-size: 25rpx; }
.privacy-row text { flex: 1; }
.footprint-section { padding: 29rpx 9rpx 0; display: none; }
.footprint-section .profile-section-title::after { content: ''; display: block; width: 38rpx; height: 5rpx; margin-top: 8rpx; border-radius: 4rpx; background: #AB6870; }
.profile-screen--compact .profile-banner { height: 190rpx; }
.profile-screen--compact .profile-body { padding-bottom: 14rpx; }
.profile-screen--compact .visits-card { margin-top: 16rpx; padding-block: 18rpx; }
.profile-screen--compact .profile-shortcuts { padding-block: 10rpx; }
.profile-screen--compact .shortcut-img { width: 84rpx; height: 84rpx; }
.profile-screen--compact .visits-stats { margin-block: 15rpx 8rpx; }
</style>
