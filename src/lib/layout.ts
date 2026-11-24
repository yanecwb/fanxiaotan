export function headerPadding() {
  // #ifdef MP-WEIXIN
  return `${uni.getSystemInfoSync().statusBarHeight ?? 20}px`
  // #endif
  return '0px'
}
