import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'

const project = new URL('../', import.meta.url)
const { VITE_WECHAT_APP_ID: appId } = loadEnv('production', fileURLToPath(project), 'VITE_')
if (!/^wx[a-f0-9]{16}$/i.test(appId ?? '')) {
  throw new Error('云开发构建需要有效的 VITE_WECHAT_APP_ID。')
}
const target = new URL('dist/build/mp-weixin/project.config.json', project)
const config = JSON.parse(await readFile(target, 'utf8'))
config.appid = appId
await writeFile(target, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
