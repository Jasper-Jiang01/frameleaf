import { diffLines } from 'diff'
import { source, type Project } from './project'

interface Hunk {
  baseStart: number
  baseEnd: number
  replacement: string[]
}

export interface MergeConflict {
  id: string
  path: string
  line: number
  baseText: string
  draftText: string
  incomingText: string
}

export interface FileMergePlan {
  path: string
  status: 'unchanged' | 'updated' | 'auto-merged' | 'conflict' | 'added'
  incomingText: string
  mergedText: string
  conflicts: MergeConflict[]
}

export interface ProjectSyncPlan {
  files: FileMergePlan[]
  conflicts: MergeConflict[]
  addedCount: number
  autoMergedCount: number
  updatedCount: number
}

function splitLines(text: string): string[] {
  if (!text) return []
  return text.match(/[^\n]*\n|[^\n]+/g) ?? []
}

function toHunks(base: string, target: string): Hunk[] {
  const parts = diffLines(base, target)
  const hunks: Hunk[] = []
  let baseLine = 0
  let i = 0
  while (i < parts.length) {
    const p = parts[i]
    if (!p.added && !p.removed) {
      baseLine += splitLines(p.value).length
      i++
      continue
    }
    const baseStart = baseLine
    let removedCount = 0
    const replacement: string[] = []
    while (i < parts.length && (parts[i].added || parts[i].removed)) {
      const lines = splitLines(parts[i].value)
      if (parts[i].removed) removedCount += lines.length
      if (parts[i].added) replacement.push(...lines)
      i++
    }
    hunks.push({ baseStart, baseEnd: baseStart + removedCount, replacement })
    baseLine += removedCount
  }
  return hunks
}

function overlaps(a: Hunk, b: Hunk): boolean {
  if (a.baseStart === a.baseEnd && b.baseStart === b.baseEnd) return a.baseStart === b.baseStart
  return a.baseStart < b.baseEnd && b.baseStart < a.baseEnd
}

// Line-level three-way merge preserving non-overlapping visual edits and colleague
// logic changes, while surfacing overlapping edits as explicit resolvable conflicts.
export function threeWayMerge(
  path: string,
  base: string,
  draft: string,
  incoming: string,
  choices?: Record<string, 'incoming' | 'draft'>
): { merged: string; conflicts: MergeConflict[]; status: FileMergePlan['status'] } {
  if (draft === incoming) return { merged: incoming, conflicts: [], status: 'unchanged' }
  if (base === draft) return { merged: incoming, conflicts: [], status: 'updated' }
  if (base === incoming) return { merged: draft, conflicts: [], status: 'auto-merged' }

  const baseLines = splitLines(base)
  const draftHunks = toHunks(base, draft)
  const incHunks = toHunks(base, incoming)
  const conflicts: MergeConflict[] = []
  const out: string[] = []

  let cursor = 0
  let di = 0
  let ii = 0

  while (di < draftHunks.length || ii < incHunks.length) {
    const dh = draftHunks[di]
    const ih = incHunks[ii]

    if (dh && ih && overlaps(dh, ih)) {
      const start = Math.min(dh.baseStart, ih.baseStart)
      const end = Math.max(dh.baseEnd, ih.baseEnd)
      while (cursor < start) out.push(baseLines[cursor++])

      const draftChunk = [
        ...baseLines.slice(start, dh.baseStart),
        ...dh.replacement,
        ...baseLines.slice(dh.baseEnd, end)
      ].join('')
      const incomingChunk = [
        ...baseLines.slice(start, ih.baseStart),
        ...ih.replacement,
        ...baseLines.slice(ih.baseEnd, end)
      ].join('')

      if (draftChunk === incomingChunk) {
        out.push(incomingChunk)
      } else {
        const id = `${path}:${start + 1}`
        conflicts.push({
          id,
          path,
          line: start + 1,
          baseText: baseLines.slice(start, end).join('').trim(),
          draftText: draftChunk.trim(),
          incomingText: incomingChunk.trim()
        })
        const pick = choices?.[id] ?? 'incoming'
        out.push(pick === 'draft' ? draftChunk : incomingChunk)
      }
      cursor = end
      di++
      ii++
    } else if (dh && (!ih || dh.baseStart < ih.baseStart)) {
      while (cursor < dh.baseStart) out.push(baseLines[cursor++])
      out.push(...dh.replacement)
      cursor = dh.baseEnd
      di++
    } else if (ih) {
      while (cursor < ih.baseStart) out.push(baseLines[cursor++])
      out.push(...ih.replacement)
      cursor = ih.baseEnd
      ii++
    }
  }
  while (cursor < baseLines.length) out.push(baseLines[cursor++])

  return {
    merged: out.join(''),
    conflicts,
    status: conflicts.length ? 'conflict' : 'auto-merged'
  }
}

export function planProjectSync(current: Project, incoming: Project): ProjectSyncPlan {
  const currentMap = new Map(current.sources.map((f) => [f.path, f]))
  const files: FileMergePlan[] = []
  const conflicts: MergeConflict[] = []
  let addedCount = 0
  let autoMergedCount = 0
  let updatedCount = 0

  for (const nextFile of incoming.sources) {
    const prev = currentMap.get(nextFile.path)
    if (!prev) {
      addedCount++
      files.push({
        path: nextFile.path,
        status: 'added',
        incomingText: nextFile.text,
        mergedText: nextFile.text,
        conflicts: []
      })
      continue
    }
    const res = threeWayMerge(nextFile.path, prev.original, prev.text, nextFile.text)
    if (res.status === 'auto-merged') autoMergedCount++
    else if (res.status === 'updated') updatedCount++
    conflicts.push(...res.conflicts)
    files.push({
      path: nextFile.path,
      status: res.status,
      incomingText: nextFile.text,
      mergedText: res.merged,
      conflicts: res.conflicts
    })
  }

  return { files, conflicts, addedCount, autoMergedCount, updatedCount }
}

// Apply the resolved sync plan to `current` in place, advancing every synced file's
// `original` baseline to the latest incoming content so next-round patches stay clean.
export function applyProjectSync(
  current: Project,
  incoming: Project,
  choices: Record<string, 'incoming' | 'draft'>
) {
  const currentMap = new Map(current.sources.map((f) => [f.path, f]))
  for (const nextFile of incoming.sources) {
    const prev = currentMap.get(nextFile.path)
    if (!prev) {
      current.sources.push(source(nextFile.path, nextFile.text))
      continue
    }
    const res = threeWayMerge(nextFile.path, prev.original, prev.text, nextFile.text, choices)
    prev.original = nextFile.text
    prev.text = res.merged
  }
  const existingAssets = new Set(current.assets.map((a) => a.path))
  for (const asset of incoming.assets) {
    if (!existingAssets.has(asset.path)) current.assets.push(asset)
  }
}
