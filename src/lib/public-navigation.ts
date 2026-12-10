export function openShop(shopId: string) {
  wx.navigateTo({ url: '/pages/shop/index?id=' + encodeURIComponent(shopId) })
}

export function openBlogger(bloggerId: string) {
  wx.navigateTo({ url: '/pages/blogger/index?id=' + encodeURIComponent(bloggerId) })
}

export function backToExplore() {
  const openExplore = () => wx.reLaunch({ url: '/pages/map/index' })
  if (getCurrentPages().length > 1) wx.navigateBack({ fail: openExplore })
  else openExplore()
}
