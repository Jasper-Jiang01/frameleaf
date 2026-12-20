import { createTwoFilesPatch } from 'diff'
import type { Edit } from './history'
import type { Project } from './project'

export interface SelectiveResult {
  texts: Map<string, string>
  conflicts: string[]
}

// Reconstruct the pre-session base text of a file by reversing in-session edits
// backwards from `file.text`. This preserves edits already saved in a restored
// IndexedDB draft instead of dropping them when replaying a subset of new edits.
function reconstructSessionBase(currentText: string, entries: { edit: Edit }[]): string | undefined {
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
        // Transform existing skipped ranges into post-edit full-history coordinates.
        let merged = false
        for (const s of skipped) {
          if (s.start >= editEnd) {
            s.start += delta
            s.end += delta
          } else if (s.end > editStart || (s.start === s.end && s.start === editStart)) {
            s.start = Math.min(s.start, editStart)
            s.end = Math.max(s.end, editEnd) + delta
            s.delta += delta
            merged = true
          }
        }
        if (!merged) skipped.push({ start: editStart, end: editStart + edit.inserted.length, delta })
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

// Generate a concise Chinese delivery summary strictly matching the selected patch files.
export function createDeliverySummary(
  project: Project,
  past: readonly Edit[],
  excluded: ReadonlySet<number>
): string {
  const selective = buildSelectiveTexts(project, past, excluded)
  const lines: string[] = ['# Frameleaf 视觉修改摘要', '']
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
          lines.push(
            `- ${s.note.target} · ${s.note.label}：\`${s.note.before || '空'}\` → \`${s.note.after || '空'}\``
          )
        } else {
          lines.push('- 手动源码调整')
        }
      }
    } else {
      lines.push('- 包含已保存草稿的源码变更')
    }
    lines.push('')
  }
  return lines.join('\n').trim() + '\n'
}
