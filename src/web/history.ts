import { shallowReactive } from 'vue'
import type { Project, Source } from './project'

export interface EditNote {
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
      const edit = { path: file.path, start, removed, inserted, note, time, ...(batch ? { batch } : {}) }
      past.push(edit)
      bytes += cost(edit)
    }
    while (past.length > 1 && (bytes > 8_000_000 || past.length > 200)) bytes -= cost(past.shift()!)
    future.length = 0
    file.text = next
  }
  function step(redo: boolean) {
    const stack = redo ? future : past
    const first = stack.at(-1)
    if (!first) return
    const batch = first.batch
    let lastRange: { path: string; start: number; end: number } | undefined
    while (stack.length) {
      const edit = stack.at(-1)!
      if (lastRange && (!batch || edit.batch !== batch)) break
      const file = project.sources.find((f) => f.path === edit.path)
      const { start, removed, inserted } = edit
      const [from, to] = redo ? [removed, inserted] : [inserted, removed]
      if (!file || file.text.slice(start, start + from.length) !== from)
        throw Error('文件内容已变化，无法恢复这一步')
      file.text = file.text.slice(0, start) + to + file.text.slice(start + from.length)
      stack.pop()
      const destination = redo ? past : future
      destination.push(edit)
      bytes += (redo ? 1 : -1) * cost(edit)
      lastRange = { path: file.path, start, end: start + to.length }
      if (!batch) break
    }
    return lastRange
  }
  return { past, future, write, step }
}
