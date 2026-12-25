import { shallowReactive } from 'vue'
import type { BridgeRulePreview } from './bridgeCss'
import type { Project, Source } from './project'

export interface EditNote {
  bridgeRule?: BridgeRulePreview
  target: string
  label: string
  before: string
  after: string
}
export interface Edit {
  path: string
  start: number
  removed: string
  inserted: string
  time: number
  note?: EditNote
  batch?: number
}

// Keep project history independent of the optional source view. Store only the changed range.
export function projectHistory(project: Project) {
  const past = shallowReactive<Edit[]>([])
  const future = shallowReactive<Edit[]>([])
  let bytes = 0
  const cost = (e: Edit) => (e.removed.length + e.inserted.length) * 2
  function write(file: Source, next: string, note?: EditNote, batch?: number) {
    const old = file.text
    if (old === next) return
    let start = 0,
      suffix = 0
    const min = Math.min(old.length, next.length)
    while (start < min && old[start] === next[start]) start++
    while (suffix < min - start && old[old.length - 1 - suffix] === next[next.length - 1 - suffix])
      suffix++
    const removed = old.slice(start, old.length - suffix)
    const inserted = next.slice(start, next.length - suffix)
    const time = Date.now()
    const previous = past.at(-1)
    // Combine contiguous typing, never two inspector commits.
    if (
      !note &&
      !batch &&
      !future.length &&
      previous &&
      !previous.note &&
      !previous.batch &&
      previous.path === file.path &&
      !removed &&
      !previous.removed &&
      time - previous.time < 500 &&
      start === previous.start + previous.inserted.length
    ) {
      previous.inserted += inserted
      previous.time = time
      bytes += inserted.length * 2
    } else {
      const edit = {
        path: file.path,
        start,
        removed,
        inserted,
        note,
        time,
        ...(batch ? { batch } : {})
      }
      past.push(edit)
      bytes += cost(edit)
    }
    while (past.length > 1 && (bytes > 8_000_000 || past.length > 200)) {
      const dropBatch = past[0].batch
      let dropCount = 1
      if (dropBatch) {
        while (dropCount < past.length && past[dropCount].batch === dropBatch) dropCount++
      }
      if (dropCount >= past.length) break
      for (let i = 0; i < dropCount; i++) bytes -= cost(past.shift()!)
    }
    future.length = 0
    file.text = next
  }
  function step(redo: boolean) {
    const stack = redo ? future : past
    const first = stack.at(-1)
    if (!first) return
    const batch = first.batch
    const entries: Edit[] = []
    for (let i = stack.length - 1; i >= 0; i--) {
      const edit = stack[i]
      if (entries.length && (!batch || edit.batch !== batch)) break
      entries.push(edit)
      if (!batch) break
    }
    const staged = new Map<Source, string>()
    let lastRange: { path: string; start: number; end: number } | undefined
    for (const edit of entries) {
      const file = project.sources.find((f) => f.path === edit.path)
      if (!file) throw Error('文件内容已变化，无法恢复这一步')
      const text = staged.get(file) ?? file.text
      const { start, removed, inserted } = edit
      const [from, to] = redo ? [removed, inserted] : [inserted, removed]
      if (text.slice(start, start + from.length) !== from)
        throw Error('文件内容已变化，无法恢复这一步')
      staged.set(file, text.slice(0, start) + to + text.slice(start + from.length))
      lastRange = { path: file.path, start, end: start + to.length }
    }
    for (const [file, text] of staged) file.text = text
    const destination = redo ? past : future
    for (const edit of entries) {
      stack.pop()
      destination.push(edit)
      bytes += (redo ? 1 : -1) * cost(edit)
    }
    return lastRange
  }
  return { past, future, write, step }
}
