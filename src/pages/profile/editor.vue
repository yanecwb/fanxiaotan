<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import AppButton from '../../components/AppButton.vue'
import ImageLinkButton from '../../components/ImageLinkButton.vue'
import UserAvatar from '../../components/UserAvatar.vue'
import { errorMessage } from '../../lib/api'
import { readProfileAvatar } from '../../lib/media'
import { loadMyProfile, myProfile, saveMyProfile, type ProfileChanges } from '../../lib/user-profile'

type AvatarChange = { kind: 'keep' | 'remove' } | { kind: 'replace'; path: string } | { kind: 'link'; url: string }
const nickname = ref('')
const avatar = ref<AvatarChange>({ kind: 'keep' })
const loading = ref(true)
const saving = ref(false)
const loadError = ref('')
const saveError = ref('')
let active = true

const avatarPreview = computed(() => {
  if (avatar.value.kind === 'replace') return avatar.value.path
  if (avatar.value.kind === 'link') return avatar.value.url
  return avatar.value.kind === 'remove' ? '' : myProfile.value?.avatar
})
const hasAvatar = computed(() => avatar.value.kind === 'replace' || avatar.value.kind === 'link' || (avatar.value.kind === 'keep' && myProfile.value?.hasAvatar))
const changed = computed(() => nickname.value.trim() !== myProfile.value?.nickname || avatar.value.kind !== 'keep')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    if (!myProfile.value) await loadMyProfile()
    nickname.value = myProfile.value?.nickname ?? ''
  } catch (failure) { loadError.value = errorMessage(failure) }
  finally { loading.value = false }
}

function chooseAvatar(event: { detail: { avatarUrl?: string } }) {
  if (saving.value || !event.detail.avatarUrl) return
  avatar.value = { kind: 'replace', path: event.detail.avatarUrl }
  saveError.value = ''
}

function setAvatarLink(url: string) {
  avatar.value = { kind: 'link', url }
  saveError.value = ''
}

function resetAvatar() {
  avatar.value = { kind: myProfile.value?.hasAvatar ? 'remove' : 'keep' }
  saveError.value = ''
}

function returnToProfile() {
  wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/profile/index' }) })
}

function cancel() { if (!saving.value) returnToProfile() }

function changeNickname(event: Event) {
  nickname.value = (event as CustomEvent<{ value: string }>).detail.value
  saveError.value = ''
}

async function save(event: Event) {
  const current = myProfile.value
  if (saving.value || !current) return
  const submitted = (event as CustomEvent<{ value: { nickname?: string } }>).detail?.value?.nickname?.trim()
  if (submitted == null || (!submitted && nickname.value.trim())) {
    nickname.value = submitted ?? ''
    saveError.value = '请重新填写昵称'
    return
  }
  const avatarChange = avatar.value
  if (submitted === current.nickname && avatarChange.kind === 'keep') return
  nickname.value = submitted
  saving.value = true
  saveError.value = ''
  try {
    const changes: ProfileChanges = {}
    if (submitted !== current.nickname) changes.nickname = submitted
    if (avatarChange.kind === 'replace') changes.avatarBase64 = await readProfileAvatar(avatarChange.path)
    else if (avatarChange.kind === 'link') changes.avatarLink = avatarChange.url
    else if (avatarChange.kind === 'remove') changes.avatarBase64 = null
    await saveMyProfile(changes)
    if (active) {
      returnToProfile()
      wx.showToast({ title: '资料已保存', icon: 'success' })
    }
  } catch (failure) {
    saveError.value = errorMessage(failure)
  } finally {
    saving.value = false
  }
}

onLoad(load)
onUnload(() => { active = false })
</script>

<template>
  <view class="content-shell editor-screen">
    <view v-if="loading || loadError" class="profile-fields editor-state">
      <text v-if="loading" class="muted">正在读取资料</text>
      <template v-else>
        <text class="warning-text">{{ loadError }}</text>
        <AppButton variant="secondary" size="small" @click="load">重新加载</AppButton>
      </template>
    </view>
    <form v-else @submit="save">
      <view class="profile-fields">
        <view class="avatar-setting">
          <UserAvatar :src="avatarPreview" size="small" />
          <view class="avatar-actions">
            <button class="profile-button secondary" open-type="chooseAvatar" :disabled="saving" @chooseavatar="chooseAvatar">
              {{ hasAvatar ? '更换头像' : '选择头像' }}
            </button>
            <ImageLinkButton :disabled="saving" :current-link="avatar.kind === 'link' ? avatar.url : undefined"
              @select="setAvatarLink" @error="saveError = $event" />
            <button v-if="hasAvatar" class="reset-avatar" :disabled="saving" @click="resetAvatar">恢复默认头像</button>
          </view>
        </view>
        <view class="nickname-setting">
          <label class="field-label" for="profile-nickname">昵称</label>
          <input id="profile-nickname" class="nickname-input" name="nickname" type="nickname" maxlength="24"
            :value="nickname" :disabled="saving" placeholder="输入昵称" @input="changeNickname" />
          <text class="micro">可选用微信昵称，也可自行填写。</text>
        </view>
      </view>
      <view v-if="saveError" class="save-error warning-text">{{ saveError }}</view>
      <view class="profile-actions">
        <button class="profile-button secondary" :disabled="saving" @click="cancel">取消</button>
        <button class="profile-button primary" form-type="submit" :disabled="!changed || saving" :loading="saving">
          {{ saving ? '保存中' : '保存资料' }}
        </button>
      </view>
    </form>
  </view>
</template>

<style scoped>
.editor-screen { padding: 16rpx 28rpx calc(32rpx + env(safe-area-inset-bottom)); }
.profile-fields { padding: 28rpx; border: 1px solid var(--line); border-radius: 32rpx; background: var(--surface); }
.editor-state { display: grid; justify-items: center; gap: 18rpx; }
.avatar-setting { display: flex; align-items: center; justify-content: space-between; gap: 22rpx; border-bottom: 1px solid var(--line); padding-bottom: 26rpx; }
.avatar-actions { display: flex; flex: 1; min-width: 0; flex-direction: column; align-items: end; gap: 10rpx; }
.profile-button { display: flex; align-items: center; justify-content: center; min-height: 84rpx; padding: 8rpx 24rpx; border: 1px solid transparent; border-radius: 18rpx; line-height: 1.3; font-size: 27rpx; font-weight: 650; }
.profile-button.primary { background: var(--brand); color: #fff; }
.profile-button.secondary { background: var(--surface); border-color: var(--line); color: var(--brand); }
.profile-button[disabled], .reset-avatar[disabled] { background: var(--brand-soft); color: var(--muted); }
.reset-avatar { padding: 0 12rpx; background: transparent; color: var(--muted); font-size: 23rpx; }
.nickname-setting { padding-top: 24rpx; }
.nickname-input { display: block; width: 100%; min-height: 82rpx; padding: 0 20rpx; box-sizing: border-box; border: 1px solid var(--line); border-radius: 18rpx; background: var(--paper); font-size: 30rpx; }
.nickname-setting .micro { display: block; margin-top: 12rpx; }
.profile-actions { display: grid; grid-template-columns: 1fr 1.5fr; gap: 14rpx; margin-top: 24rpx; }
.profile-actions button { width: 100%; }
.save-error { margin-top: 16rpx; padding: 16rpx 20rpx; background: var(--orange-soft); border-radius: 14rpx; font-size: 25rpx; }
</style>
