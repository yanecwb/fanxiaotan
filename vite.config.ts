import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { defineConfig, loadEnv } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

const uniPlugin = typeof uni === 'function' ? uni : (uni as { default: typeof uni }).default
const projectDirectory = fileURLToPath(new URL('.', import.meta.url))
const require = createRequire(import.meta.url)
const pakoBundle = require.resolve('pako/dist/pako.min.js', { paths: [require.resolve('upng-js')] })
const iconFontFile = require.resolve('uview-plus/components/u-icon/upicon.ttf')
const iconFont = `data:font/ttf;base64,${readFileSync(iconFontFile).toString('base64')}`

export default defineConfig(({ mode }) => {
  const { VITE_CLOUD_ENV } = loadEnv(mode, projectDirectory, 'VITE_')
  if (!VITE_CLOUD_ENV?.trim()) throw new Error('请在项目的 .env 中配置 VITE_CLOUD_ENV 后再编译')
  return {
    plugins: [uniPlugin()],
    // The pako source contains C preprocessor comments that uni-app parses as platform directives.
    resolve: { alias: [{ find: /^pako$/, replacement: pakoBundle }] },
    define: {
      __WECHAT_CLOUD_ENV__: JSON.stringify(VITE_CLOUD_ENV.trim()),
      __UVIEW_ICON_FONT__: JSON.stringify(iconFont),
    },
  }
})
