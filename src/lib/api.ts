import type { ApiResult } from '../../shared/domain'

declare const __WECHAT_CLOUD_ENV__: string

let initialized = false

function unwrap<T>(result: ApiResult<T> | undefined): T {
  if (!result?.ok) throw new Error(result?.message || '暂时无法连接，请重试')
  return result.data
}

export async function api<T>(action: string, input: Record<string, unknown> = {}): Promise<T> {
  if (!__WECHAT_CLOUD_ENV__) throw new Error('请配置微信云开发环境')
  if (!initialized) {
    wx.cloud.init({ env: __WECHAT_CLOUD_ENV__ })
    initialized = true
  }
  const response = await wx.cloud.callFunction({ name: 'explore', data: { version: 2, action, input } })
  return unwrap(response.result as ApiResult<T> | undefined)
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '暂时无法连接，请重试'
}
