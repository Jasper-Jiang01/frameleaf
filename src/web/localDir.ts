import type { Project } from './project'

export interface FsWritable {
  write(data: string): Promise<void>
  close(): Promise<void>
}
export interface FsFileHandle {
  kind: 'file'
  name: string
  getFile(): Promise<File>
  createWritable(): Promise<FsWritable>
}
export interface FsDirectoryHandle {
  kind: 'directory'
  name: string
  entries(): AsyncIterableIterator<[string, FsDirectoryHandle | FsFileHandle]>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsDirectoryHandle>
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsFileHandle>
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>
}

const skip = /(^|\/)(\.[^/]*|node_modules|dist|coverage|__MACOSX|build|vendor)(\/|$)/
const excluded = /\.(pem|key|p12|pfx|jks|keystore|crt|cer|env|zip|tar|gz|7z|db|sqlite|log)$/i
const maxFiles = 1000
const maxSize = 40 * 1024 * 1024

export function supportsLocalDir(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
}

export async function pickLocalDir(mode: 'read' | 'readwrite' = 'read'): Promise<FsDirectoryHandle | undefined> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FsDirectoryHandle>
    }
  ).showDirectoryPicker
  if (!picker) return undefined
  try {
    return await picker({ mode })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return undefined
    throw err
  }
}

export async function readDirectoryHandle(dir: FsDirectoryHandle): Promise<File[]> {
  const files: File[] = []
  let totalBytes = 0

  async function walk(handle: FsDirectoryHandle, prefix: string) {
    for await (const [name, entry] of handle.entries()) {
      const rel = prefix ? `${prefix}/${name}` : name
      if (skip.test(rel)) continue
      if (entry.kind === 'directory') {
        await walk(entry, rel)
      } else {
        if (excluded.test(rel) || rel.endsWith('frameleaf-deps.json')) continue
        const f = await entry.getFile()
        totalBytes += f.size
        if (files.length + 1 > maxFiles || totalBytes > maxSize) {
          throw Error('单次导入上限为 1000 个文件、40 MB')
        }
        Object.defineProperty(f, 'webkitRelativePath', {
          value: `${dir.name}/${rel}`,
          configurable: true
        })
        files.push(f)
      }
    }
  }

  await walk(dir, '')
  return files
}

async function resolveFileHandle(
  root: FsDirectoryHandle,
  relPath: string,
  create: boolean
): Promise<FsFileHandle> {
  const parts = relPath.split('/').filter(Boolean)
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p === '__proto__')) {
    throw Error('非法文件路径：' + relPath)
  }
  let dir = root
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create })
  }
  return dir.getFileHandle(parts[parts.length - 1], { create })
}

export interface LocalWriteResult {
  ok: boolean
  written: string[]
  conflicts: string[]
  error?: string
}

// Atomically verify every target file on disk still matches `file.original` before
// writing any selected diff changes, preventing silent overwrites of external edits.
export async function applyChangesToLocalDir(
  dir: FsDirectoryHandle,
  project: Project,
  selectedTexts: Map<string, string>
): Promise<LocalWriteResult> {
  if (dir.queryPermission && dir.requestPermission) {
    let perm = await dir.queryPermission({ mode: 'readwrite' })
    if (perm !== 'granted') perm = await dir.requestPermission({ mode: 'readwrite' })
    if (perm !== 'granted') {
      return { ok: false, written: [], conflicts: [], error: '未获得本地目录写入权限' }
    }
  }

  const plan: { file: Project['sources'][number]; next: string }[] = []
  const conflicts: string[] = []

  for (const file of project.sources) {
    const next = selectedTexts.get(file.path)
    if (next === undefined || next === file.original) continue
    if (!file.created) {
      try {
        const handle = await resolveFileHandle(dir, file.path, false)
        const diskText = await (await handle.getFile()).text()
        if (diskText !== file.original) {
          conflicts.push(file.path)
          continue
        }
      } catch {
        conflicts.push(file.path)
        continue
      }
    }
    plan.push({ file, next })
  }

  if (conflicts.length) {
    return {
      ok: false,
      written: [],
      conflicts,
      error: `以下本地文件已被外部修改或移动，已阻止覆盖：${conflicts.join('、')}。请先「同步新版」后再写回。`
    }
  }
  if (!plan.length) {
    return { ok: false, written: [], conflicts: [], error: '请至少保留一项有效修改后再写回' }
  }

  const written: string[] = []
  for (const { file, next } of plan) {
    const handle = await resolveFileHandle(dir, file.path, true)
    const writable = await handle.createWritable()
    await writable.write(next)
    await writable.close()
    file.original = next
    // Keep any unselected in-session edits intact if `file.text !== next`; otherwise baseline matches text.
    if (file.text === next) delete file.created
    else delete file.created
    written.push(file.path)
  }

  return { ok: true, written, conflicts: [] }
}
