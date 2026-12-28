// Zero-dependency static site builder for uitune's interactive GitHub Pages Playground (`dist/`)
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const dist = resolve(root, 'dist')

await mkdir(dist, { recursive: true })
const html = await readFile(resolve(root, 'site/index.html'), 'utf8')
await writeFile(resolve(dist, 'index.html'), html, 'utf8')
await copyFile(resolve(root, 'scripts/overlay-client.js'), resolve(dist, 'uitune.js'))
await copyFile(resolve(root, 'public/uitune.svg'), resolve(dist, 'uitune.svg'))
await writeFile(resolve(dist, '.nojekyll'), '', 'utf8')
console.log('✓ Built uitune interactive playground into dist/')
