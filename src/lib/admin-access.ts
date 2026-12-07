import { api } from './api'

let accessRequest: Promise<boolean> | undefined
let allowed = false

export function loadAdminAccess() {
  accessRequest ??= api<{ allowed: boolean }>('adminAccess').then((result) => {
    allowed = result.allowed === true
    return allowed
  }).catch((failure) => {
    accessRequest = undefined
    throw failure
  })
  return accessRequest
}

export function hasAdminAccess() { return allowed }
