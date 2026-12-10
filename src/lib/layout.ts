export const appTabBarCapsuleHeight = 50
export const appTabBarFloatingGap = 6
export const exploreHeaderLayout = { brandHeight: 110, searchGap: 8, searchHeight: 86 }
const maxBottomInset = 80

type TabBarWindow = Pick<WechatMiniprogram.WindowInfo, 'screenHeight' | 'windowHeight'> & {
  screenTop?: number
  safeArea?: Pick<WechatMiniprogram.SafeArea, 'bottom'>
}

export function appTabBarHeight({ screenHeight, windowHeight, screenTop = 0, safeArea }: TabBarWindow) {
  const windowBottom = Math.min(screenHeight, Math.max(0, screenTop) + windowHeight)
  const safeBottom = safeArea?.bottom ?? screenHeight
  const screenInset = screenHeight - safeBottom
  // A resize can temporarily leave the safe area from the previous window.
  const bottomInset = windowBottom > safeBottom && screenInset <= maxBottomInset ? windowBottom - safeBottom : 0
  // Reserve the capsule, breathing room above and below, and the device safe area.
  return appTabBarCapsuleHeight + appTabBarFloatingGap * 2 + bottomInset
}

export function exploreHeaderHeight({ windowWidth, statusBarHeight = 20 }: Pick<WechatMiniprogram.WindowInfo, 'windowWidth' | 'statusBarHeight'>) {
  const { brandHeight, searchGap, searchHeight } = exploreHeaderLayout
  return statusBarHeight + (brandHeight + searchGap + searchHeight / 2) * windowWidth / 750
}

export function compactProfileHeader(window: WechatMiniprogram.WindowInfo, tabBarHeight = appTabBarHeight(window)) {
  return window.windowHeight - tabBarHeight < window.windowWidth * 940 / 750
}
