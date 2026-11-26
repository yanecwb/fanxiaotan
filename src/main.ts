import { createSSRApp } from 'vue'
import uviewPlus, { setConfig } from 'uview-plus'
import App from './App.vue'

declare const __UVIEW_ICON_FONT__: string

const uiOptions = {
  config: { iconUrl: __UVIEW_ICON_FONT__, loadFontOnce: true },
  color: { primary: '#164b39', mainColor: '#202b24', contentColor: '#525f54', borderColor: '#dde3d8' },
}

export function createApp() {
  const app = createSSRApp(App)
  setConfig(uiOptions)
  app.use(uviewPlus)
  return { app }
}
