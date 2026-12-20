import postcss, { type Container } from 'postcss'
import { isHtml, isReact, type Project } from './project'
import { cssToJsxStyle } from './reactComponent'
import { hasTailwind, tailwindPatch, tailwindProperties } from './tailwindSource'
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
    !CSS.supports(prop, value)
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
function escapeAttribute(s: string) {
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
    if (layer.classBound && !layer.classAttr)
      throw Error('此元素使用动态类名，请在模板或脚本中修改绑定')
    if (layer.classAttr && tailwindProperties.has(prop)) {
      const tw = tailwindPatch(project, layer, prop, value)
      if (tw) return tw
    }
  }
  const local = isLocal(field, scope)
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
  const updated = original.slice(0, edit.from) + edit.insert + original.slice(edit.to)
  const at = text[layer.to - 2] === '/' ? layer.to - 2 : layer.to - 1
  if (text[layer.to - 1] !== '>') throw Error('请先补全 HTML 标签')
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
