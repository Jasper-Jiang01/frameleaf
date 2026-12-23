import { diffLines } from 'diff'
import type { Project } from './project'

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
  status: 'unchanged' | 'updated' | 'auto-merged' | 'conflict' | 'added' | 'deleted'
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
  deletedCount: number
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

// Reconstruct a contiguous slice [start, end) of baseLines with a sorted list of
// non-overlapping hunks from one side applied.
function applyClusterHunks(baseLines: string[], start: number, end: number, hunks: Hunk[]): string {
  const out: string[] = []
  let pos = start
  for (const h of hunks) {
    while (pos < h.baseStart) out.push(baseLines[pos++])
    out.push(...h.replacement)
    pos = h.baseEnd
  }
  while (pos < end) out.push(baseLines[pos++])
  return out.join('')
}

// Strict cluster-based line-level three-way merge (diff3 semantics).
// Any overlapping OR boundary-touching edits (including an insertion right at the
// start/end of a replacement on the other side) are grouped into one cluster and
// surfaced as an explicit conflict unless both sides produced identical text.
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
    const nextD = draftHunks[di]
    const nextI = incHunks[ii]

    // Seed the next cluster from whichever side begins earliest in baseLines.
    let clusterStart: number
    let clusterEnd: number
    const cDraft: Hunk[] = []
    const cInc: Hunk[] = []

    if (nextD && (!nextI || nextD.baseStart <= nextI.baseStart)) {
      clusterStart = nextD.baseStart
      clusterEnd = nextD.baseEnd
      cDraft.push(nextD)
      di++
    } else {
      clusterStart = nextI!.baseStart
      clusterEnd = nextI!.baseEnd
      cInc.push(nextI!)
      ii++
    }

    // Expand cluster until no remaining hunk from either side overlaps or touches [clusterStart, clusterEnd].
    let expanded = true
    while (expanded) {
      expanded = false
      while (di < draftHunks.length && draftHunks[di].baseStart <= clusterEnd) {
        const h = draftHunks[di++]
        cDraft.push(h)
        if (h.baseEnd > clusterEnd) {
          clusterEnd = h.baseEnd
          expanded = true
        }
      }
      while (ii < incHunks.length && incHunks[ii].baseStart <= clusterEnd) {
        const h = incHunks[ii++]
        cInc.push(h)
        if (h.baseEnd > clusterEnd) {
          clusterEnd = h.baseEnd
          expanded = true
        }
      }
    }

    while (cursor < clusterStart) out.push(baseLines[cursor++])

    if (cDraft.length && !cInc.length) {
      out.push(applyClusterHunks(baseLines, clusterStart, clusterEnd, cDraft))
    } else if (cInc.length && !cDraft.length) {
      out.push(applyClusterHunks(baseLines, clusterStart, clusterEnd, cInc))
    } else {
      const draftChunk = applyClusterHunks(baseLines, clusterStart, clusterEnd, cDraft)
      const incomingChunk = applyClusterHunks(baseLines, clusterStart, clusterEnd, cInc)
      if (draftChunk === incomingChunk) {
        out.push(incomingChunk)
      } else {
        const id = `${path}:${clusterStart + 1}`
        conflicts.push({
          id,
          path,
          line: clusterStart + 1,
          baseText: baseLines.slice(clusterStart, clusterEnd).join('').trim(),
          draftText: draftChunk.trim(),
          incomingText: incomingChunk.trim()
        })
        const pick = choices?.[id] ?? 'incoming'
        out.push(pick === 'draft' ? draftChunk : incomingChunk)
      }
    }
    cursor = clusterEnd
  }

  while (cursor < baseLines.length) out.push(baseLines[cursor++])

  return {
    merged: out.join(''),
    conflicts,
    status: conflicts.length ? 'conflict' : 'auto-merged'
  }
}

function isFullArchive(incoming: Project): boolean {
  return incoming.sources.some((f) => /(^|\/)(package\.json|index\.html?)$/i.test(f.path))
}

export function planProjectSync(current: Project, incoming: Project): ProjectSyncPlan {
  const currentMap = new Map(current.sources.map((f) => [f.path, f]))
  const incomingSet = new Set(incoming.sources.map((f) => f.path))
  const files: FileMergePlan[] = []
  const conflicts: MergeConflict[] = []
  let addedCount = 0
  let autoMergedCount = 0
  let updatedCount = 0
  let deletedCount = 0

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

  // Only detect deleted files when syncing a full project archive (not a partial patch/single-file drop).
  if (isFullArchive(incoming)) {
    for (const prev of current.sources) {
      if (incomingSet.has(prev.path) || prev.created) continue
      if (prev.text === prev.original) {
        deletedCount++
        files.push({
          path: prev.path,
          status: 'deleted',
          incomingText: '',
          mergedText: '',
          conflicts: []
        })
      } else {
        const conflict: MergeConflict = {
          id: `${prev.path}:deleted`,
          path: prev.path,
          line: 1,
          baseText: prev.original.slice(0, 160).trim(),
          draftText: prev.text.slice(0, 160).trim(),
          incomingText: '（新版已删除此文件）'
        }
        conflicts.push(conflict)
        files.push({
          path: prev.path,
          status: 'conflict',
          incomingText: '',
          mergedText: '',
          conflicts: [conflict]
        })
      }
    }
  }

  return { files, conflicts, addedCount, autoMergedCount, updatedCount, deletedCount }
}

// Apply the resolved sync plan to `current` in place, advancing every synced file's
// `original` baseline to the latest incoming content, removing deleted files on full sync,
// and updating same-path assets.
export function applyProjectSync(
  current: Project,
  incoming: Project,
  choices: Record<string, 'incoming' | 'draft'>
) {
  const currentMap = new Map(current.sources.map((f) => [f.path, f]))
  const incomingSet = new Set(incoming.sources.map((f) => f.path))
  for (const nextFile of incoming.sources) {
    const prev = currentMap.get(nextFile.path)
    if (!prev) {
      current.sources.push({ path: nextFile.path, text: nextFile.text, original: nextFile.text })
      continue
    }
    const res = threeWayMerge(nextFile.path, prev.original, prev.text, nextFile.text, choices)
    prev.original = nextFile.text
    prev.text = res.merged
    delete prev.created
  }
  if (isFullArchive(incoming)) {
    current.sources = current.sources.filter((f) => {
      if (incomingSet.has(f.path) || f.created) return true
      if (f.text === f.original) return false
      if (choices[`${f.path}:deleted`] === 'draft') {
        f.original = ''
        f.created = true
        return true
      }
      return false
    })
  }
  if (isFullArchive(incoming)) {
    const incomingAssetSet = new Set(incoming.assets.map((a) => a.path))
    current.assets = current.assets.filter((a) => incomingAssetSet.has(a.path))
  }
  const assetMap = new Map(current.assets.map((a, idx) => [a.path, idx]))
  for (const asset of incoming.assets) {
    const existingIdx = assetMap.get(asset.path)
    if (existingIdx !== undefined) current.assets[existingIdx] = asset
    else current.assets.push(asset)
  }
}
