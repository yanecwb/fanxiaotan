import { shallowRef } from 'vue'
import type { UserProfile } from '../../shared/domain'
import { api } from './api'

export const myProfile = shallowRef<UserProfile>()
let loadedAt = 0
let pending: Promise<void> | undefined

function setProfile(profile: UserProfile) {
  myProfile.value = profile
  loadedAt = Date.now()
}

export async function loadMyProfile(maxAge = 0) {
  if (myProfile.value && Date.now() - loadedAt < maxAge) return
  if (pending) return pending

  const previous = myProfile.value
  pending = api<UserProfile>('getMyProfile').then((profile) => {
    if (myProfile.value === previous) setProfile(profile)
  }).finally(() => { pending = undefined })
  return pending
}

export type ProfileChanges = { nickname?: string; avatarBase64?: string | null; avatarLink?: string }

export async function saveMyProfile(changes: ProfileChanges) {
  setProfile(await api<UserProfile>('saveMyProfile', changes))
}
