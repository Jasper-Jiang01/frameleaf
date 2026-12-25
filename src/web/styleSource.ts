import postcss, { type Container } from 'postcss'
import { isHtml, isReact, type Project } from './project'
import { cssToJsxStyle, patchJsxStyleAttr } from './jsxStyle'
import {
  extractClassAttrValue,
  hasTailwind,
  tailwindPatch,
  tailwindProperties
} from './tailwindSource'
import type { Layer } from './render'

export const properties = [
  'width',
  'height',
  'border-radius',
  'opacity',
  'background-color',
  'color',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'text-align',
  'display',
  'position',
  'top',
  'left',
  'flex-direction',
  'justify-content',
  'align-items',
  'gap',
  'padding',
  'margin',
  'grid-template-columns',
  'border',
  'box-shadow'
] as const
export type Property = (typeof properties)[number]
type Block = {
  path: string
  scopeId?: string
  selector: string
  context: string
  start: number
  end: number
  inline?: string
}
type Entry = {
  block: Block
  start: number
  end: number
  valueStart: number
  valueEnd: number
  value: string
  important: boolean
  appendOnly: boolean
}
export interface Field {
  css: string
  computed: string
  entry?: Entry
  block?: Block
  matches: number
  shared: boolean
}
export type Fields = Record<Property, Field>
export type Scope = 'auto' | 'inline' | 'rule' | 'isolate'
export interface Patch {
  path: string
  from: number
  to: number
  insert: string
}
const prefix = '--fl-source-'
export const markerReset =
  '@layer{:where(*){' + [...properties, 'rule'].map((k) => prefix + k + ':initial').join(';') + '}}'

// Each declaration gets a parallel custom property in the preview only.
// The browser resolves specificity, media queries, source order and !important.
// Reset on every element so an inherited value never points at an ancestor.
export function styleIndex() {
  const entries: Entry[] = []
  const blocks: Block[] = []
  function annotate(text: string, path: string, offset: number, inline = false, scopeId?: string) {
    if (!text.trim()) return text
    try {
      const ast = postcss.parse(text, { from: undefined })
      function mark(container: Container, block: Block, base: boolean) {
        const marker = (prop: string, id: number, important = false) => {
          container.append({ prop: prefix + prop, value: String(id), important })
        }
        if (base) marker('rule', blocks.push(block) - 1)
        for (const decl of [...(container.nodes ?? [])]) {
          if (decl.type !== 'decl' || !decl.source?.end) continue
          const key = decl.prop.toLowerCase()
          const targets =
            key === 'background'
              ? ['background-color']
              : key === 'font'
                ? ['font-size', 'font-weight', 'line-height']
                : [key]
          if (!properties.includes(targets[0] as Property) || !CSS.supports(key, decl.value))
            continue
          const valueStart =
            decl.source.start!.offset + decl.prop.length + (decl.raws.between ?? ':').length
          const raw = decl.raws.value?.raw ?? decl.value
          if (text.slice(valueStart, valueStart + raw.length) !== raw) continue
          const appendOnly =
            key === 'font' ||
            (key === 'background' && !CSS.supports('background-color', decl.value))
          const id =
            entries.push({
              block,
              start: offset + decl.source.start!.offset,
              end: offset + decl.source.end.offset,
              valueStart: offset + valueStart,
              valueEnd: offset + valueStart + raw.length,
              value: decl.value,
              important: !!decl.important,
              appendOnly
            }) - 1
          for (const prop of targets) marker(prop, id, decl.important)
        }
      }
      if (inline) {
        if (ast.nodes.some((n) => n.type !== 'decl' && n.type !== 'comment')) return text
        mark(
          ast,
          { path, selector: 'style', context: '', start: 0, end: text.length, inline: text },
          false
        )
      } else {
        ast.walkRules((rule) => {
          if (!rule.source?.end) return
          const context: string[] = []
          for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
            if (node.type !== 'atrule' || /keyframes$/i.test(node.name)) return
            context.unshift('@' + node.name + ' ' + node.params)
          }
          const end = rule.source.end.offset - 1
          if (text[end] !== '}') return
          const start = rule.source.start!.offset
          const base = !context.length && !/[:*,]/.test(rule.selector)
          mark(
            rule,
            {
              path,
              scopeId,
              selector: rule.selector,
              context: context.join(' '),
              start: start + offset,
              end: end + offset
            },
            base
          )
        })
      }
      return ast.toString()
    } catch {
      // Leave incomplete CSS visible while the source editor is mid-keystroke.
      return text
    }
  }
  return { annotate, entries, blocks }
}
export type StyleIndex = ReturnType<typeof styleIndex>

export function readStyles(el: HTMLElement, index: StyleIndex, project: Project): Fields {
  const doc = el.ownerDocument
  const style = doc.defaultView!.getComputedStyle(el)
  const counts = new Map<string, number>()
  function lookup<T>(name: string, list: T[]) {
    const key = style.getPropertyValue(prefix + name).trim()
    return key === '' ? undefined : list[Number(key)]
  }
  const base = lookup('rule', index.blocks)
  const multiplePages = project.sources.filter((f) => isHtml(f.path)).length > 1
  return Object.fromEntries(
    properties.map((name) => {
      const entry = lookup(name, index.entries)
      const block = entry?.block ?? base
      const computed = style.getPropertyValue(name)
      const css = entry && !entry.appendOnly ? entry.value : computed
      let matches = 1
      let shared = false
      if (block && block.inline === undefined) {
        const selector = block.scopeId ? block.selector + '[' + block.scopeId + ']' : block.selector
        if (!counts.has(selector)) {
          try {
            counts.set(selector, doc.querySelectorAll(selector).length)
          } catch {
            counts.set(selector, 0)
          }
        }
        matches = counts.get(selector)!
        shared = matches !== 1 || /[,:*]/.test(selector) || (multiplePages && !isHtml(block.path))
      }
      return [name, { css, computed, entry, block, matches, shared }]
    })
  ) as Fields
}
export function isLocal(field: Field, scope: Scope) {
  return (
    !field.block ||
    field.block.inline !== undefined ||
    scope === 'inline' ||
    (scope === 'auto' && field.shared)
  )
}

const lengthProps = new Set([
  'width',
  'height',
  'border-radius',
  'padding',
  'margin',
  'gap',
  'font-size',
  'letter-spacing',
  'top',
  'left'
])
export function normalize(prop: Property, input: string) {
  let value = input.trim()
  if (lengthProps.has(prop) && !value.includes('('))
    value = value.replace(/(^|\s)(-?(?:\d+\.?\d*|\.\d+))(?=\s|$)/g, '$1$2px')
  if (
    !value ||
    /[;{}<>]/.test(value) ||
    value.includes('/*') ||
    /!\s*important/i.test(value) ||
    (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && !CSS.supports(prop, value))
  )
    throw Error('无效的 ' + prop + ' 值，原代码已保留')
  if (
    prop === 'opacity' &&
    (parseFloat(value) < 0 || parseFloat(value) > (value.endsWith('%') ? 100 : 1))
  )
    throw Error('不透明度请输入 0 到 1 或百分比')
  return value
}

function append(text: string, end: number, decl: string, inline = false) {
  const before = text.slice(0, end).trimEnd()
  const at = before.length
  const semi = before && !/[;{]$/.test(before) ? ';' : ''
  const line = before.slice(before.lastIndexOf('\n') + 1)
  const indent = line.match(/^\s*/)?.[0] ?? ''
  const multiline = !inline && (text.slice(at, end).includes('\n') || !line.includes('{'))
  const space = multiline ? '\n' + indent + (line.endsWith('{') ? '  ' : '') : before ? ' ' : ''
  return { from: at, to: at, insert: semi + space + decl }
}
export function escapeAttribute(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}
export function stylePatch(
  project: Project,
  layer: Layer,
  prop: Property,
  value: string,
  field: Field,
  scope: Scope
): Patch {
  if (
    hasTailwind(project) &&
    scope !== 'inline' &&
    (!field.block || field.block.inline !== undefined)
  ) {
    if (scope === 'rule' && layer.classBound && !layer.classAttr)
      throw Error('此元素使用动态类名，请在模板或脚本中修改绑定')
    if (layer.classAttr && tailwindProperties.has(prop)) {
      const tw = tailwindPatch(project, layer, prop, value)
      if (tw) return tw
    }
  }
  const local = isLocal(field, scope)
  if (local && layer.bound) {
    throw Error('此元素使用动态样式绑定，无法写入行内样式，请在源码中修改')
  }
  const path = local ? (layer.path ?? project.entry) : field.block!.path
  const text = project.sources.find((f) => f.path === path)!.text
  const entry = field.entry
  const original = local ? (layer.inline?.css ?? '') : text
  const direct = entry && !entry.appendOnly && (!local || entry.block.inline !== undefined)
  const important = entry?.important ? ' !important' : ''
  const edit = direct
    ? { from: entry.valueStart, to: entry.valueEnd, insert: value }
    : append(
        original,
        local ? original.length : field.block!.end,
        prop + ': ' + value + important + ';',
        local
      )
  if (!local) return { path, ...edit }
  const at = text[layer.to - 2] === '/' ? layer.to - 2 : layer.to - 1
  if (text[layer.to - 1] !== '>') throw Error('请先补全 HTML 标签')
  if (isReact(path) && layer.inline) {
    const rawAttr = text.slice(layer.inline.from, layer.inline.to)
    const patched = patchJsxStyleAttr(rawAttr, [[prop, value]])
    if (!patched) throw Error('此 JSX 样式对象包含动态表达式，请在源码中修改')
    return { path, from: layer.inline.from, to: layer.inline.to, insert: patched }
  }
  const updated = original.slice(0, edit.from) + edit.insert + original.slice(edit.to)
  const attr = isReact(path)
    ? 'style=' + cssToJsxStyle(updated)
    : 'style="' + escapeAttribute(updated) + '"'
  return {
    path,
    from: layer.inline?.from ?? at,
    to: layer.inline?.to ?? at,
    insert: (layer.inline ? '' : ' ') + attr
  }
}

// Update or insert multiple declarations inside an HTML/Vue inline `style="..."` string
// using PostCSS so existing declarations are replaced in-place with zero duplicates.
export function mergeInlineCss(origCss: string, updates: [Property, string][]): string {
  let ast: ReturnType<typeof postcss.parse>
  try {
    ast = postcss.parse(origCss, { from: undefined })
  } catch {
    throw Error('行内样式语法不完整，请先在源码中修正')
  }
  for (const [prop, val] of updates) {
    const matches: postcss.Declaration[] = []
    ast.walkDecls((decl) => {
      if (decl.prop.toLowerCase() === prop) matches.push(decl)
    })
    if (matches.length) {
      for (let i = 0; i < matches.length - 1; i++) matches[i].remove()
      matches[matches.length - 1].value = val
    } else {
      ast.append({ prop, value: val })
    }
  }
  return ast.toString()
}

// Apply two style edits (e.g. corner drag width + height) atomically against the
// unmodified source text without shifting offsets or duplicating inline properties.
export function applyStylePair(
  project: Project,
  layer: Layer,
  first: [Property, string],
  second: [Property, string],
  fields: Fields,
  scope: Scope
): { path: string; text: string }[] {
  const p1 = stylePatch(project, layer, first[0], first[1], fields[first[0]], scope)
  const p2 = stylePatch(project, layer, second[0], second[1], fields[second[0]], scope)
  const f1 = project.sources.find((f) => f.path === p1.path)
  const f2 = project.sources.find((f) => f.path === p2.path)
  if (!f1 || !f2) return []

  // Cross-file edits (e.g. width in a.css, height in b.css): apply both cleanly!
  if (p1.path !== p2.path) {
    return [
      { path: p1.path, text: f1.text.slice(0, p1.from) + p1.insert + f1.text.slice(p1.to) },
      { path: p2.path, text: f2.text.slice(0, p2.from) + p2.insert + f2.text.slice(p2.to) }
    ]
  }

  const text = f1.text

  // Case 1: Both edits replace the exact same attribute span (inline style or Tailwind className).
  if (p1.from === p2.from && p1.to === p2.to && p1.from < p1.to) {
    const isTw =
      hasTailwind(project) &&
      scope !== 'inline' &&
      layer.classAttr &&
      p1.from === layer.classAttr.from &&
      p1.to === layer.classAttr.to
    if (isTw && layer.classAttr) {
      const nextVal = extractClassAttrValue(p1.insert)
      if (nextVal !== undefined) {
        const nextLayer: Layer = {
          ...layer,
          classAttr: { ...layer.classAttr, value: nextVal }
        }
        const combined = tailwindPatch(project, nextLayer, second[0], second[1])
        if (combined) {
          return [
            {
              path: p1.path,
              text: text.slice(0, p1.from) + combined.insert + text.slice(p1.to)
            }
          ]
        }
      }
    }
    if (isReact(p1.path)) {
      const rawAttr = text.slice(p1.from, p1.to)
      const patched = patchJsxStyleAttr(rawAttr, [first, second])
      if (!patched) throw Error('此 JSX 样式对象包含动态表达式，请在源码中修改')
      return [{ path: p1.path, text: text.slice(0, p1.from) + patched + text.slice(p1.to) }]
    }
    const mergedCss = mergeInlineCss(layer.inline?.css ?? '', [first, second])
    const attr = 'style="' + escapeAttribute(mergedCss) + '"'
    return [{ path: p1.path, text: text.slice(0, p1.from) + attr + text.slice(p1.to) }]
  }

  // Case 2: Both edits are pure insertions at the exact same offset.
  if (p1.from === p1.to && p2.from === p2.to && p1.from === p2.from) {
    const local1 = isLocal(fields[first[0]], scope)
    const local2 = isLocal(fields[second[0]], scope)
    if (local1 && local2) {
      const css = `${first[0]}: ${first[1]}; ${second[0]}: ${second[1]};`
      const attr = isReact(p1.path)
        ? ' style=' + cssToJsxStyle(css)
        : ' style="' + escapeAttribute(css) + '"'
      return [{ path: p1.path, text: text.slice(0, p1.from) + attr + text.slice(p1.to) }]
    }
    const secondInsert = p2.insert.replace(/^;/, '')
    return [
      {
        path: p1.path,
        text: text.slice(0, p1.from) + p1.insert + secondInsert + text.slice(p1.to)
      }
    ]
  }

  // Case 3: Non-overlapping ranges in the same file — apply higher offset first.
  if (p1.to <= p2.from || p2.to <= p1.from) {
    const [hi, lo] = p1.from > p2.from ? [p1, p2] : [p2, p1]
    const afterHi = text.slice(0, hi.from) + hi.insert + text.slice(hi.to)
    const afterLo = afterHi.slice(0, lo.from) + lo.insert + afterHi.slice(lo.to)
    return [{ path: p1.path, text: afterLo }]
  }

  return []
}

// Apply 1..N style edits (e.g. position + left + top from canvas drag-to-move) atomically
// without shifting offsets or duplicating inline properties.
export function applyStyleEdits(
  project: Project,
  layer: Layer,
  edits: [Property, string][],
  fields: Fields,
  scope: Scope
): { path: string; text: string }[] {
  if (!edits.length) return []
  if (edits.length === 1) {
    const p = stylePatch(project, layer, edits[0][0], edits[0][1], fields[edits[0][0]], scope)
    const f = project.sources.find((s) => s.path === p.path)
    if (!f) return []
    return [{ path: p.path, text: f.text.slice(0, p.from) + p.insert + f.text.slice(p.to) }]
  }
  if (edits.length === 2) {
    return applyStylePair(project, layer, edits[0], edits[1], fields, scope)
  }

  const patches = edits.map((edit) => ({
    edit,
    patch: stylePatch(project, layer, edit[0], edit[1], fields[edit[0]], scope)
  }))

  // Group patches by file path.
  const byFile = new Map<string, typeof patches>()
  for (const item of patches) {
    const list = byFile.get(item.patch.path) ?? []
    list.push(item)
    byFile.set(item.patch.path, list)
  }

  const results: { path: string; text: string }[] = []
  for (const [path, items] of byFile) {
    const file = project.sources.find((s) => s.path === path)
    if (!file) return []
    const text = file.text

    // Merge items sharing the exact same span (inline style / JSX style / same-offset insertion).
    const spanGroups = new Map<string, typeof items>()
    for (const item of items) {
      const key = `${item.patch.from}:${item.patch.to}`
      const list = spanGroups.get(key) ?? []
      list.push(item)
      spanGroups.set(key, list)
    }

    const merged: { from: number; to: number; insert: string }[] = []
    for (const group of spanGroups.values()) {
      if (group.length === 1) {
        merged.push(group[0].patch)
        continue
      }
      const { from, to } = group[0].patch
      const pairs = group.map((g) => g.edit)
      if (from < to) {
        const isTw =
          hasTailwind(project) &&
          scope !== 'inline' &&
          layer.classAttr &&
          from === layer.classAttr.from &&
          to === layer.classAttr.to
        if (isTw && layer.classAttr) {
          let curLayer: Layer = layer
          let lastPatch: Patch | undefined
          for (const [prop, val] of pairs) {
            const nextPatch = tailwindPatch(project, curLayer, prop, val)
            if (!nextPatch) break
            lastPatch = nextPatch
            const nextVal = extractClassAttrValue(nextPatch.insert)
            if (nextVal !== undefined && curLayer.classAttr) {
              curLayer = { ...curLayer, classAttr: { ...curLayer.classAttr, value: nextVal } }
            }
          }
          if (lastPatch) {
            merged.push({ from, to, insert: lastPatch.insert })
            continue
          }
        }
        if (isReact(path)) {
          const patched = patchJsxStyleAttr(text.slice(from, to), pairs)
          if (!patched) throw Error('此 JSX 样式对象包含动态表达式，请在源码中修改')
          merged.push({ from, to, insert: patched })
        } else {
          const mergedCss = mergeInlineCss(layer.inline?.css ?? '', pairs)
          merged.push({ from, to, insert: 'style="' + escapeAttribute(mergedCss) + '"' })
        }
      } else {
        const allLocal = group.every((g) => isLocal(fields[g.edit[0]], scope))
        if (allLocal) {
          const css = pairs.map(([k, v]) => `${k}: ${v};`).join(' ')
          const attr = isReact(path)
            ? ' style=' + cssToJsxStyle(css)
            : ' style="' + escapeAttribute(css) + '"'
          merged.push({ from, to, insert: attr })
        } else {
          const combined = group
            .map((g, i) => (i === 0 ? g.patch.insert : g.patch.insert.replace(/^;/, '')))
            .join('')
          merged.push({ from, to, insert: combined })
        }
      }
    }

    // Verify non-overlapping spans and apply from highest offset downward.
    merged.sort((a, b) => b.from - a.from)
    for (let i = 1; i < merged.length; i++) {
      if (merged[i].to > merged[i - 1].from) return []
    }
    let nextText = text
    for (const op of merged) {
      nextText = nextText.slice(0, op.from) + op.insert + nextText.slice(op.to)
    }
    results.push({ path, text: nextText })
  }
  return results
}
