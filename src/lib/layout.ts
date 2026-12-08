export const appTabBarCapsuleHeight = 50
export const appTabBarFloatingGap = 6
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
