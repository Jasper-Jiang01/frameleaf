import { createTwoFilesPatch } from 'diff'
import type { Edit } from './history'
import { localizeEditLabel } from './inspectorGroups'
import type { Project } from './project'

export interface SelectiveResult {
  texts: Map<string, string>
  conflicts: string[]
}

// Reconstruct the pre-session base text of a file by reversing in-session edits
// backwards from `file.text`. This preserves edits already saved in a restored
// IndexedDB draft instead of dropping them when replaying a subset of new edits.
function reconstructSessionBase(
  currentText: string,
  entries: { edit: Edit }[]
): string | undefined {
  let text = currentText
  for (let i = entries.length - 1; i >= 0; i--) {
    const { start, removed, inserted } = entries[i].edit
    if (start < 0 || start + inserted.length > text.length) return undefined
    if (text.slice(start, start + inserted.length) !== inserted) return undefined
    text = text.slice(0, start) + removed + text.slice(start + inserted.length)
  }
  return text
}

// Replay only the selected subset of edits onto each file's pre-session base.
// Skipped edit ranges are maintained in the CURRENT full-history coordinate space
// and transformed forward after every step, so earlier-in-file edits never corrupt
// later-in-file offsets.
export function buildSelectiveTexts(
  project: Project,
  past: readonly Edit[],
  excluded: ReadonlySet<number>
): SelectiveResult {
  const texts = new Map<string, string>()
  const conflicts: string[] = []
  const byFile = new Map<string, { index: number; edit: Edit }[]>()

  past.forEach((edit, index) => {
    const list = byFile.get(edit.path) ?? []
    list.push({ index, edit })
    byFile.set(edit.path, list)
  })

  for (const file of project.sources) {
    if (file.text === file.original) continue
    const entries = byFile.get(file.path)
    if (!entries?.length) {
      // Restored draft without in-session edit steps: keep current file text.
      texts.set(file.path, file.text)
      continue
    }
    const hasExcluded = entries.some((e) => excluded.has(e.index))
    if (!hasExcluded) {
      texts.set(file.path, file.text)
      continue
    }

    const sessionBase = reconstructSessionBase(file.text, entries)
    if (sessionBase === undefined) {
      conflicts.push(file.path + ' 历史记录与当前文本不一致，无法单独拆分所选项')
      continue
    }

    const kept = entries.filter((e) => !excluded.has(e.index))
    if (!kept.length) {
      if (sessionBase !== file.original) texts.set(file.path, sessionBase)
      continue
    }

    let current = sessionBase
    let failed = false
    // Each skipped entry represents a span [start, end) in the FULL-HISTORY text
    // right before the current step, with net length difference `delta = inserted - removed`.
    const skipped: { start: number; end: number; delta: number }[] = []

    for (const { index, edit } of entries) {
      const editStart = edit.start
      const editEnd = edit.start + edit.removed.length
      const delta = edit.inserted.length - edit.removed.length

      if (excluded.has(index)) {
        // Partition existing skipped spans into before, overlapping/bridged, and after,
        // coalescing all bridged spans into a single disjoint span so deltas never double-count.
        const before: typeof skipped = []
        const after: typeof skipped = []
        let minStart = editStart
        let maxEnd = editEnd
        let sumDelta = 0
        for (const s of skipped) {
          const isPointBoth = s.start === s.end && editStart === editEnd && s.start === editStart
          if (!isPointBoth && s.end <= editStart) {
            before.push(s)
          } else if (!isPointBoth && s.start >= editEnd) {
            after.push({ start: s.start + delta, end: s.end + delta, delta: s.delta })
          } else {
            minStart = Math.min(minStart, s.start)
            maxEnd = Math.max(maxEnd, s.end)
            sumDelta += s.delta
          }
        }
        skipped.length = 0
        skipped.push(
          ...before,
          { start: minStart, end: maxEnd + delta, delta: sumDelta + delta },
          ...after
        )
        continue
      }

      // Check whether this kept edit overlaps any skipped range in the same coordinate space.
      for (const s of skipped) {
        const bothPoint = s.start === s.end && editStart === editEnd && s.start === editStart
        const rangeOverlap = editStart < s.end && editEnd > s.start
        if (bothPoint || rangeOverlap) {
          failed = true
          break
        }
      }
      if (failed) break

      // Map editStart from full-history coordinates into `current` coordinates.
      let shift = 0
      for (const s of skipped) {
        if (s.end <= editStart) shift += s.delta
      }
      const at = editStart - shift
      if (at < 0 || at + edit.removed.length > current.length) {
        failed = true
        break
      }
      if (current.slice(at, at + edit.removed.length) !== edit.removed) {
        failed = true
        break
      }
      current = current.slice(0, at) + edit.inserted + current.slice(at + edit.removed.length)

      // Transform skipped ranges lying after this kept edit into post-edit full-history coordinates.
      for (const s of skipped) {
        if (s.start >= editEnd) {
          s.start += delta
          s.end += delta
        }
      }
    }

    if (failed) {
      conflicts.push(file.path + ' 存在重叠或依赖修改，无法单独拆分所选项')
    } else if (current !== file.original) {
      texts.set(file.path, current)
    }
  }

  return { texts, conflicts }
}

// Generate a standard `git apply`-compatible unified diff patch against original files.
// Uses explicit `file.created` flag so existing empty baseline files are NOT treated as new files.
export function createUnifiedPatch(project: Project, selectedTexts: Map<string, string>): string {
  const chunks: string[] = []
  for (const file of project.sources) {
    const next = selectedTexts.get(file.path)
    if (next === undefined || next === file.original) continue
    const isNew = Boolean(file.created)
    const oldName = isNew ? '/dev/null' : 'a/' + file.path
    const body = createTwoFilesPatch(oldName, 'b/' + file.path, file.original, next, '', '', {
      context: 3
    })
    const clean = body.replace(/^(?:Index:[^\n]*\n)?=+\n/, '')
    const modeLine = isNew ? 'new file mode 100644\n' : ''
    chunks.push(`diff --git a/${file.path} b/${file.path}\n${modeLine}${clean}`)
  }
  return chunks.join('\n')
}

// Generate a concise delivery summary strictly matching the selected patch files.
export function createDeliverySummary(
  project: Project,
  past: readonly Edit[],
  excluded: ReadonlySet<number>,
  locale: 'zh' | 'en' = 'zh'
): string {
  const en = locale === 'en'
  const selective = buildSelectiveTexts(project, past, excluded)
  const lines: string[] = [en ? '# Frameleaf Visual Edit Summary' : '# Frameleaf 视觉修改摘要', '']
  const byFile = new Map<string, Edit[]>()
  past.forEach((edit, index) => {
    if (excluded.has(index)) return
    const list = byFile.get(edit.path) ?? []
    list.push(edit)
    byFile.set(edit.path, list)
  })
  for (const file of project.sources) {
    if (!selective.texts.has(file.path)) continue
    const steps = byFile.get(file.path)
    lines.push(`## ${file.path}`)
    if (steps?.length) {
      for (const s of steps) {
        if (s.note) {
          const empty = en ? 'empty' : '空'
          const sep = en ? ': ' : '：'
          const label = localizeEditLabel(s.note.label, locale)
          lines.push(
            `- ${s.note.target} · ${label}${sep}\`${s.note.before || empty}\` → \`${s.note.after || empty}\``
          )
        } else {
          lines.push(en ? '- Manual source edit' : '- 手动源码调整')
        }
      }
    } else {
      lines.push(en ? '- Includes saved draft source changes' : '- 包含已保存草稿的源码变更')
    }
    lines.push('')
  }
  return lines.join('\n').trim() + '\n'
}

function diffSingleEdit(path: string, base: string, target: string, note?: Edit['note']): Edit {
  let start = 0
  let suffix = 0
  const min = Math.min(base.length, target.length)
  while (start < min && base[start] === target[start]) start++
  while (
    suffix < min - start &&
    base[base.length - 1 - suffix] === target[target.length - 1 - suffix]
  ) {
    suffix++
  }
  return {
    path,
    start,
    removed: base.slice(start, base.length - suffix),
    inserted: target.slice(start, target.length - suffix),
    time: Date.now(),
    ...(note ? { note } : {})
  }
}

// Rebase in-memory undo history after writing a subset (or all) of edits to disk
// so `file.original` + remaining `past` edits always reconstruct `file.text` cleanly
// without ever reverting already-committed edits on subsequent selective deliveries.
export function rebaseHistoryAfterApply(
  project: Project,
  past: Edit[],
  future: Edit[],
  excluded: ReadonlySet<number>
): void {
  future.length = 0
  if (excluded.size === 0) {
    past.length = 0
    return
  }

  const byFile = new Map<string, { index: number; edit: Edit }[]>()
  past.forEach((edit, index) => {
    const list = byFile.get(edit.path) ?? []
    list.push({ index, edit })
    byFile.set(edit.path, list)
  })

  // Track each excluded edit's start offset shifted by all LATER kept edits in the same file
  // that occurred earlier in the document.
  const rebasedByIndex = new Map<number, Edit>()

  for (const [path, entries] of byFile) {
    const file = project.sources.find((f) => f.path === path)
    if (!file || file.text === file.original) continue

    const excludedEntries = entries.filter((e) => excluded.has(e.index))
    if (!excludedEntries.length) continue

    const keptEntries = entries.filter((e) => !excluded.has(e.index))
    if (!keptEntries.length) {
      for (const e of excludedEntries) rebasedByIndex.set(e.index, e.edit)
      continue
    }

    const candidateEdits: { index: number; edit: Edit }[] = []
    // Compute exact position of each excluded edit in post-kept coordinates by propagating
    // its anchor across steps > j and accumulating shifts solely from later kept edits.
    for (let j = 0; j < entries.length; j++) {
      if (!excluded.has(entries[j].index)) continue
      const pos = entries[j].edit.start
      let cursorInFull = pos
      let shiftFromLaterKept = 0
      for (let k = j + 1; k < entries.length; k++) {
        const stepEdit = entries[k].edit
        const stepEnd = stepEdit.start + stepEdit.removed.length
        const stepDelta = stepEdit.inserted.length - stepEdit.removed.length
        if (stepEnd <= cursorInFull) {
          cursorInFull += stepDelta
          if (!excluded.has(entries[k].index)) {
            shiftFromLaterKept += stepDelta
          }
        }
      }
      candidateEdits.push({
        index: entries[j].index,
        edit: { ...entries[j].edit, start: pos + shiftFromLaterKept }
      })
    }

    // Verify replaying candidateEdits onto `file.original` yields `file.text` byte-for-byte.
    let sim = file.original
    let valid = true
    for (const { edit } of candidateEdits) {
      if (
        edit.start < 0 ||
        edit.start + edit.removed.length > sim.length ||
        sim.slice(edit.start, edit.start + edit.removed.length) !== edit.removed
      ) {
        valid = false
        break
      }
      sim = sim.slice(0, edit.start) + edit.inserted + sim.slice(edit.start + edit.removed.length)
    }
    if (valid && sim === file.text) {
      for (const c of candidateEdits) rebasedByIndex.set(c.index, c.edit)
    } else {
      const firstIdx = candidateEdits[0].index
      rebasedByIndex.set(
        firstIdx,
        diffSingleEdit(path, file.original, file.text, candidateEdits.at(-1)?.edit.note)
      )
    }
  }

  const nextPast: Edit[] = []
  past.forEach((_, idx) => {
    const keptRebased = rebasedByIndex.get(idx)
    if (keptRebased) nextPast.push(keptRebased)
  })
  past.splice(0, past.length, ...nextPast)
}
