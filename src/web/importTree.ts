import { createYieldPoint } from './yieldToBrowser'
import { Unzip, UnzipInflate } from 'fflate'

export type Item = { path: string; file: Blob }
const maxSize = 40 * 1024 * 1024
const maxFiles = 1000
const skip = /(^|\/)(\.[^/]*|node_modules|dist|coverage|__MACOSX|build|vendor)(\/|$)/
const excluded = /\.(pem|key|p12|pfx|jks|keystore|crt|cer|env|zip|tar|gz|7z|db|sqlite|log)$/i
function check(count: number, bytes: number) {
  if (count > maxFiles || bytes > maxSize) throw Error('单次导入上限为 1000 个文件、40 MB')
}
function normalizeArchivePath(raw: string) {
  return raw.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '')
}

function include(rawPath: string) {
  const path = normalizeArchivePath(rawPath)
  if (!path) return false
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path
  if (!trimmed) return false
  if (
    path.startsWith('/') ||
    /[\x00-\x1f]/.test(path) ||
    /^[a-zA-Z]:\//.test(path) ||
    trimmed.split('/').some((n) => !n || ['.', '..', '__proto__'].includes(n))
  )
    throw Error('项目文件路径无效')
  if (path.endsWith('/') || path.endsWith('frameleaf-deps.json')) return false
  if (skip.test(path) || excluded.test(path)) return false
  if (path.includes(':')) throw Error('项目文件路径无效')
  return true
}

// Count actual decompressed bytes as well as sizes declared in the archive.
async function unpack(file: File) {
  check(1, file.size)
  const items: Item[] = []
  let total = 0,
    count = 0
  const archive = new Unzip((entry) => {
    const cleanName = normalizeArchivePath(entry.name)
    if (!include(cleanName)) return
    check(++count, total + (entry.originalSize ?? 0))
    const chunks: Uint8Array<ArrayBuffer>[] = []
    entry.ondata = (err, data, final) => {
      if (err) throw err
      total += data.length
      check(count, total)
      chunks.push(data.slice())
      if (final) items.push({ path: cleanName, file: new Blob(chunks) })
    }
    entry.start()
  })
  archive.register(UnzipInflate)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const yieldToBrowser = createYieldPoint()
  for (let i = 0; i < bytes.length; i += 8192) {
    archive.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length)
    if (i % 65536 === 0) await yieldToBrowser()
  }
  if (count !== items.length || !count) throw Error('ZIP 内容不完整或为空')
  const prefix = items[0].path.split('/')[0] + '/'
  if (prefix !== 'src/' && items.every((i) => i.path.startsWith(prefix)))
    for (const i of items) i.path = i.path.slice(prefix.length)
  return items
}
export async function importTree(input: File[]) {
  if (input.some((f) => !f.webkitRelativePath && /\.zip$/i.test(f.name))) {
    if (input.length !== 1) throw Error('请单独选择一个项目 ZIP')
    return unpack(input[0])
  }
  return input
    .map((file) => ({ file, path: file.webkitRelativePath?.replace(/^[^/]+\//, '') || file.name }))
    .filter((i) => include(i.path))
}
export function checkTree(items: Item[]) {
  check(
    items.length,
    items.reduce((sum, i) => sum + i.file.size, 0)
  )
}
