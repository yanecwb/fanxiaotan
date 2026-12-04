export function headerPadding() {
  // #ifdef MP-WEIXIN
  return `${uni.getSystemInfoSync().statusBarHeight ?? 20}px`
  // #endif
  return '0px'
}

export const appTabBarCapsuleHeight = 50
export const appTabBarFloatingGap = 12

export function appTabBarHeight({ screenHeight, safeArea } = wx.getWindowInfo()) {
  const bottomInset = safeArea ? Math.max(0, screenHeight - safeArea.bottom) : 0
  // Reserve the capsule, breathing room above and below, and the device safe area.
  return appTabBarCapsuleHeight + appTabBarFloatingGap * 2 + bottomInset
}
