// Minify only the browser payload in the npm tarball. Source checkouts use the readable file.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { minify } from 'vite'

const file = 'overlay-client.js'
const { code, errors } = await minify(file, await readFile('scripts/' + file, 'utf8'))
if (!code || errors?.length) throw new Error(JSON.stringify(errors))
await mkdir('scripts/packed', { recursive: true })
await writeFile('scripts/packed/' + file, code)
