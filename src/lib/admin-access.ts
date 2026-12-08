import { api } from './api'

let accessRequest: Promise<boolean> | undefined
let allowed = false

async function checkAccess() {
  try {
    const { code } = await wx.login({ timeout: 2500 })
    if (code) return await api<{ allowed: boolean }>('adminAccess', { loginCode: code })
  } catch { /* 云开发身份可继续用于运营权限查询。 */ }
  return api<{ allowed: boolean }>('adminAccess')
}

export function loadAdminAccess() {
  accessRequest ??= checkAccess().then((result) => {
    allowed = result.allowed === true
    return allowed
  }).catch((failure) => {
    accessRequest = undefined
    throw failure
  })
  return accessRequest
}

export function hasAdminAccess() { return allowed }
