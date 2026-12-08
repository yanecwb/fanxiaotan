import { shallowRef } from 'vue'
import type { UserProfile } from '../../shared/domain'
import { api } from './api'
import { markSectionsChanged } from './content-revisions'

export const myProfile = shallowRef<UserProfile>()
export const profileRefreshing = shallowRef(false)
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
  profileRefreshing.value = true
  pending = api<UserProfile>('getMyProfile').then((profile) => {
    if (myProfile.value === previous) setProfile(profile)
  }).finally(() => { pending = undefined; profileRefreshing.value = false })
  return pending
}

type ProfileChanges = { nickname?: string; avatarBase64?: string | null }

export async function saveMyProfile(changes: ProfileChanges) {
  setProfile(await api<UserProfile>('saveMyProfile', changes))
  markSectionsChanged('profiles')
}
