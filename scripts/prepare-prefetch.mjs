import { copyFile, mkdir } from 'node:fs/promises'

const source = new URL('../cloudfunctions/explore/', import.meta.url)
const entry = new URL('../cloudfunctions/prefetchCities/', import.meta.url)
const target = new URL('../dist/cloudfunctions/prefetchCities/', import.meta.url)
await mkdir(target, { recursive: true })
await Promise.all([
  ...['database.js', 'public-catalog.js'].map((file) => copyFile(new URL(file, source), new URL('generated-' + file, target))),
  ...['index.js', 'package.json'].map((file) => copyFile(new URL(file, entry), new URL(file, target))),
])
