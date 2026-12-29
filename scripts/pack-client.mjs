// Minify the browser and bridge payloads in the npm tarball. Source checkouts use the readable file.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { minify } from 'vite'

for (const file of ['overlay-client.js', 'bridge.mjs']) {
  const { code, errors } = await minify(file, await readFile('scripts/' + file, 'utf8'))
  if (!code || errors?.length) throw new Error(JSON.stringify(errors))
  await mkdir('scripts/packed', { recursive: true })
  await writeFile('scripts/packed/' + file, code)
}
