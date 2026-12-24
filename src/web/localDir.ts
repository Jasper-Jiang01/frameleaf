import type { Project } from './project'

export interface FsWritable {
  write(data: string): Promise<void>
  close(): Promise<void>
  abort?(): Promise<void>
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
  removeEntry?(name: string): Promise<void>
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>
}

const skip = /(^|\/)(\.[^/]*|node_modules|dist|coverage|__MACOSX|build|vendor)(\/|$)/
const excluded = /\.(pem|key|p12|pfx|jks|keystore|crt|cer|env|zip|tar|gz|7z|db|sqlite|log)$/i
const maxFiles = 1000
const maxSize = 40 * 1024 * 1024

export function supportsLocalDir(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
      'function'
  )
}

export async function pickLocalDir(
  mode: 'read' | 'readwrite' = 'read'
): Promise<FsDirectoryHandle | undefined> {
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

async function resolveParentDir(
  root: FsDirectoryHandle,
  relPath: string,
  create: boolean
): Promise<{ dir: FsDirectoryHandle; name: string }> {
  const parts = relPath.split('/').filter(Boolean)
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p === '__proto__')) {
    throw Error('非法文件路径：' + relPath)
  }
  let dir = root
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create })
  }
  return { dir, name: parts[parts.length - 1] }
}

async function resolveFileHandle(
  root: FsDirectoryHandle,
  relPath: string,
  create: boolean
): Promise<FsFileHandle> {
  const { dir, name } = await resolveParentDir(root, relPath, create)
  return dir.getFileHandle(name, { create })
}

function isNotFoundError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'NotFoundError') ||
    (typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: string }).name === 'NotFoundError')
  )
}

async function checkPathExists(
  root: FsDirectoryHandle,
  relPath: string
): Promise<'missing' | 'exists'> {
  let parent: FsDirectoryHandle
  let name: string
  try {
    const resolved = await resolveParentDir(root, relPath, false)
    parent = resolved.dir
    name = resolved.name
  } catch (err) {
    if (isNotFoundError(err)) return 'missing'
    throw err
  }
  try {
    await parent.getFileHandle(name, { create: false })
    return 'exists'
  } catch (err) {
    if (!isNotFoundError(err)) {
      // TypeMismatchError means a directory exists at this exact path.
      if (
        typeof err === 'object' &&
        err !== null &&
        'name' in err &&
        (err as { name?: string }).name === 'TypeMismatchError'
      ) {
        return 'exists'
      }
      throw err
    }
  }
  try {
    await parent.getDirectoryHandle(name, { create: false })
    return 'exists'
  } catch (err) {
    if (isNotFoundError(err)) return 'missing'
    if (
      typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: string }).name === 'TypeMismatchError'
    ) {
      return 'exists'
    }
    throw err
  }
}

export interface LocalWriteResult {
  ok: boolean
  written: string[]
  conflicts: string[]
  rolledBack?: string[]
  unrecovered?: string[]
  error?: string
}

// Atomically verify every target file on disk still matches `file.original` (or does not
// exist yet for created files) before writing any changes, with reverse rollback on failure.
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

  const plan: {
    file: Project['sources'][number]
    next: string
    created: boolean
    prevText: string
  }[] = []
  const conflicts: string[] = []

  for (const file of project.sources) {
    const next = selectedTexts.get(file.path)
    if (next === undefined || next === file.original) continue
    if (file.created) {
      try {
        const status = await checkPathExists(dir, file.path)
        if (status === 'exists') {
          conflicts.push(file.path)
          continue
        }
      } catch (err) {
        return {
          ok: false,
          written: [],
          conflicts: [],
          error: `无法检查目标路径 ${file.path}：${err instanceof Error ? err.message : String(err)}`
        }
      }
      plan.push({ file, next, created: true, prevText: '' })
    } else {
      try {
        const handle = await resolveFileHandle(dir, file.path, false)
        const diskText = await (await handle.getFile()).text()
        if (diskText !== file.original) {
          conflicts.push(file.path)
          continue
        }
        plan.push({ file, next, created: false, prevText: diskText })
      } catch {
        conflicts.push(file.path)
        continue
      }
    }
  }

  if (conflicts.length) {
    return {
      ok: false,
      written: [],
      conflicts,
      error: `以下本地路径存在冲突（文件已被外部修改、移动或已有同名文件/目录），已阻止覆盖：${conflicts.join('、')}。请先「同步新版」或改名后再写回。`
    }
  }
  if (!plan.length) {
    return { ok: false, written: [], conflicts: [], error: '请至少保留一项有效修改后再写回' }
  }

  const committed: {
    file: Project['sources'][number]
    next: string
    created: boolean
    prevText: string
    handle: FsFileHandle
    parentDir: FsDirectoryHandle
    leafName: string
  }[] = []

  try {
    for (const item of plan) {
      if (item.created) {
        const recheck = await checkPathExists(dir, item.file.path)
        if (recheck === 'exists') {
          throw Error(`目标路径已存在同名文件：${item.file.path}`)
        }
      }
      const { dir: parentDir, name: leafName } = await resolveParentDir(dir, item.file.path, true)
      const handle = await parentDir.getFileHandle(leafName, { create: item.created })
      const writable = await handle.createWritable()
      try {
        await writable.write(item.next)
        await writable.close()
      } catch (writeErr) {
        try {
          await writable.abort?.()
        } catch {
          // Ignore abort errors
        }
        throw writeErr
      }
      committed.push({ ...item, handle, parentDir, leafName })
    }
  } catch (err) {
    const rolledBack: string[] = []
    const unrecovered: string[] = []
    for (let i = committed.length - 1; i >= 0; i--) {
      const done = committed[i]
      try {
        const currentDisk = await (await done.handle.getFile()).text()
        if (currentDisk !== done.next) {
          unrecovered.push(done.file.path)
          continue
        }
        if (done.created) {
          if (done.parentDir.removeEntry) {
            await done.parentDir.removeEntry(done.leafName)
            rolledBack.push(done.file.path)
          } else {
            unrecovered.push(done.file.path)
          }
        } else {
          const rw = await done.handle.createWritable()
          await rw.write(done.prevText)
          await rw.close()
          rolledBack.push(done.file.path)
        }
      } catch {
        unrecovered.push(done.file.path)
      }
    }
    const baseMsg = err instanceof Error ? err.message : String(err)
    const detail = unrecovered.length
      ? `写入中断（${baseMsg}），已恢复：${rolledBack.join('、') || '无'}；待人工核对：${unrecovered.join('、')}`
      : `写入中断（${baseMsg}），已安全回滚本批写入的文件，原基线未改动。`
    return {
      ok: false,
      written: [],
      conflicts: [],
      rolledBack,
      unrecovered,
      error: detail
    }
  }

  // Only advance baselines after every file in the batch has been committed cleanly.
  const written: string[] = []
  for (const item of committed) {
    item.file.original = item.next
    delete item.file.created
    written.push(item.file.path)
  }

  return { ok: true, written, conflicts: [] }
}
