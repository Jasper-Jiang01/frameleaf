import { createTwoFilesPatch } from 'diff'
import type { Edit } from './history'
import type { Project } from './project'

export interface SelectiveResult {
  texts: Map<string, string>
  conflicts: string[]
}

// Replay only the selected subset of edits onto each file's original baseline.
// Tracks cumulative offset shifts when edits are non-overlapping; reports a
// conflict if an excluded edit overlaps with a kept edit in the same range.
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
    const kept = entries.filter((e) => !excluded.has(e.index))
    if (!kept.length) continue

    // Replay onto file.original while tracking how skipped earlier edits shifted offsets.
    let current = file.original
    let failed = false
    const skipped: { start: number; end: number; delta: number }[] = []

    for (const { index, edit } of entries) {
      const delta = edit.inserted.length - edit.removed.length
      if (excluded.has(index)) {
        skipped.push({ start: edit.start, end: edit.start + edit.removed.length, delta })
        continue
      }
      // Adjust edit.start back to the coordinate space without skipped edits.
      let shift = 0
      for (const s of skipped) {
        if (edit.start >= s.start + (s.end - s.start) + s.delta) {
          shift -= s.delta
        } else if (edit.start + edit.removed.length > s.start) {
          failed = true
          break
        }
      }
      if (failed) break
      const at = edit.start + shift
      if (at < 0 || at + edit.removed.length > current.length) {
        failed = true
        break
      }
      if (current.slice(at, at + edit.removed.length) !== edit.removed) {
        failed = true
        break
      }
      current = current.slice(0, at) + edit.inserted + current.slice(at + edit.removed.length)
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
export function createUnifiedPatch(project: Project, selectedTexts: Map<string, string>): string {
  const chunks: string[] = []
  for (const file of project.sources) {
    const next = selectedTexts.get(file.path)
    if (next === undefined || next === file.original) continue
    const body = createTwoFilesPatch(
      'a/' + file.path,
      'b/' + file.path,
      file.original,
      next,
      '',
      '',
      { context: 3 }
    )
    // Strip leading `===================================================================` header
    // and prepend standard `diff --git` header for clean `git apply` compatibility.
    const clean = body.replace(/^Index:[^\n]*\n=+\n/, '')
    chunks.push(`diff --git a/${file.path} b/${file.path}\n${clean}`)
  }
  return chunks.join('\n')
}

// Generate a concise Chinese delivery summary for PR descriptions or developer handoff.
export function createDeliverySummary(
  project: Project,
  past: readonly Edit[],
  excluded: ReadonlySet<number>
): string {
  const lines: string[] = ['# Frameleaf 视觉修改摘要', '']
  const byFile = new Map<string, Edit[]>()
  past.forEach((edit, index) => {
    if (excluded.has(index)) return
    const list = byFile.get(edit.path) ?? []
    list.push(edit)
    byFile.set(edit.path, list)
  })
  for (const file of project.sources) {
    if (file.text === file.original) continue
    const steps = byFile.get(file.path)
    if (steps && !steps.length) continue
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
      lines.push('- 包含草稿源码变更')
    }
    lines.push('')
  }
  return lines.join('\n').trim() + '\n'
}
