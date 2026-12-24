import type { SceneGraph } from '@open-pencil/scene-graph'

export interface Draft {
  title: string
  bytes: Uint8Array
}

export async function parse(name: string, data: Uint8Array) {
  const { figFormat, penFormat, sketchFormat } = await import('@open-pencil/core/io')
  const format = [figFormat, penFormat, sketchFormat].find((f) => f.matchesFile?.(name))
  if (!format?.readDocument) throw Error('无法识别文件格式')
  const { graph } = await format.readDocument({ name, data })
  if (!graph.getPages().length || graph.documentKind !== 'design') throw Error('需要设计文档')
  return graph
}

export async function serialize(graph: SceneGraph, title: string): Promise<Draft> {
  const { figFormat } = await import('@open-pencil/core/io')
  const { data } = await figFormat.writeDocument!(graph, { documentName: title })
  if (typeof data === 'string') throw Error('设计文件编码错误')
  return { title, bytes: data }
}

export function download(name: string, data: Uint8Array) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([new Uint8Array(data)]))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function dataUrl(bytes: Uint8Array, type: string) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(new Blob([new Uint8Array(bytes)], { type }))
  })
}

export function localDraft(next?: Draft) {
  return storedDraft<Draft>('latest', next)
}

export function storedDraft<T>(key: string, next?: T) {
  return draftTransaction<T | undefined>(next ? 'readwrite' : 'readonly', (store) => {
    const request = next ? store.put(next, key) : store.get(key)
    return () => next ?? request.result
  })
}

export function draftTransaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => () => T
) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('frameleaf', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('drafts')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('drafts', mode)
      const store = tx.objectStore('drafts')
      const result = action(store)
      tx.oncomplete = () => {
        db.close()
        resolve(result())
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}
