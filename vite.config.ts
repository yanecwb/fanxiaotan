import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { defineConfig, loadEnv, normalizePath } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

const uniPlugin = typeof uni === 'function' ? uni : (uni as { default: typeof uni }).default
const projectDirectory = fileURLToPath(new URL('.', import.meta.url))
const require = createRequire(import.meta.url)
const jpegEncoder = normalizePath(require.resolve('jpeg-js/lib/encoder.js'))
const iconFontFile = require.resolve('uview-plus/components/u-icon/upicon.ttf')
const iconFont = `data:font/ttf;base64,${readFileSync(iconFontFile).toString('base64')}`

export default defineConfig(({ mode }) => {
  const { VITE_CLOUD_ENV } = loadEnv(mode, projectDirectory, 'VITE_')
  if (!VITE_CLOUD_ENV?.trim()) throw new Error('请在项目的 .env 中配置 VITE_CLOUD_ENV 后再编译')
  return {
    // Apply the same encoder transform in development and production.
    optimizeDeps: { exclude: ['jpeg-js'] },
    plugins: [{
      name: 'jpeg-js-miniprogram',
      enforce: 'pre',
      transform(code, id) {
        if (normalizePath(id) !== jpegEncoder) return
        // The CommonJS build uses Node's Buffer. The mini program uses typed arrays.
        return code.replace('return Buffer.from(byteout);', 'return new Uint8Array(byteout);')
      },
    }, uniPlugin()],
    define: {
      __WECHAT_CLOUD_ENV__: JSON.stringify(VITE_CLOUD_ENV.trim()),
      __UVIEW_ICON_FONT__: JSON.stringify(iconFont),
    },
  }
})
