export function headerPadding() {
  // #ifdef MP-WEIXIN
  return `${uni.getSystemInfoSync().statusBarHeight ?? 20}px`
  // #endif
  return '0px'
}

export function appTabBarHeight({ screenHeight, safeArea } = wx.getWindowInfo()) {
  const bottomInset = safeArea ? Math.max(0, screenHeight - safeArea.bottom) : 0
  // uView's 50px item row, 6px padding on each side, and a 1px top border.
  return 63 + bottomInset
}
