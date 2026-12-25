import type { EditNote } from './history'
import { propertyLabel } from './inspectorGroups'
import { cssToJsxStyle, patchJsxStyleAttr } from './jsxStyle'
import { layerTitle, templateKey, type LayerIndex } from './layers'
import { isReact, type Project } from './project'
import type { Layer } from './render'
import {
  escapeAttribute,
  isLocal,
  mergeInlineCss,
  properties,
  readStyles,
  stylePatch,
  type Field,
  type Fields,
  type Patch,
  type Property,
  type Scope,
  type StyleIndex
} from './styleSource'
import { extractClassAttrValue, hasTailwind, tailwindPatch } from './tailwindSource'

export interface DraftStyleEdit {
  prop: Property
  value: string
  field: Field
}

export type DraftAction =
  | {
      kind: 'style'
      layerId: string
      templateId: string
      scope: Scope
      edits: DraftStyleEdit[]
      label: string
    }
  | {
      kind: 'text'
      layerId: string
      templateId: string
      value: string
    }

export interface DraftDomCache {
  origStyles: Map<string, string | null>
  origTexts: Map<string, string>
}

export function createDraftDomCache(): DraftDomCache {
  return {
    origStyles: new Map(),
    origTexts: new Map()
  }
}

function sameBlockKey(a?: Field['block'], b?: Field['block']): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  return a.path === b.path && a.start === b.start && a.context === b.context
}

export function coalesceDraftAction(past: DraftAction[], next: DraftAction): DraftAction[] {
  if (past.length > 0) {
    const last = past[past.length - 1]
    if (
      last.kind === 'style' &&
      next.kind === 'style' &&
      last.templateId === next.templateId &&
      last.scope === next.scope &&
      last.edits.length === 1 &&
      next.edits.length === 1 &&
      last.edits[0].prop === next.edits[0].prop &&
      sameBlockKey(last.edits[0].field.block, next.edits[0].field.block)
    ) {
      return [
        ...past.slice(0, -1),
        { ...next, edits: [{ ...next.edits[0], field: last.edits[0].field }] }
      ]
    }
    if (last.kind === 'text' && next.kind === 'text' && last.templateId === next.templateId) {
      return [...past.slice(0, -1), next]
    }
  }
  return [...past, next]
}

function queryNode(doc: Document, id: string): HTMLElement | null {
  return doc.querySelector<HTMLElement>('[data-fl-node="' + id + '"]')
}

function touchStyleEl(el: HTMLElement, cache: DraftDomCache) {
  const nodeId = el.getAttribute('data-fl-node')
  if (nodeId && !cache.origStyles.has(nodeId)) {
    cache.origStyles.set(nodeId, el.getAttribute('style'))
  }
}

export function restoreStaticDom(doc: Document, cache: DraftDomCache) {
  for (const [id, orig] of cache.origStyles) {
    const el = queryNode(doc, id)
    if (!el) continue
    if (orig === null) el.removeAttribute('style')
    else el.setAttribute('style', orig)
  }
  for (const [id, orig] of cache.origTexts) {
    const el = queryNode(doc, id)
    if (el) el.textContent = orig
  }
}

export function readUntouchedStyles(
  doc: Document,
  layerId: string,
  styles: StyleIndex,
  project: Project,
  cache: DraftDomCache
): Fields | undefined {
  const el = queryNode(doc, layerId)
  if (!el || !doc.defaultView) return undefined
  if (!cache.origStyles.has(layerId)) {
    return readStyles(el, styles, project)
  }
  const current = el.getAttribute('style')
  const orig = cache.origStyles.get(layerId) ?? null
  if (orig === null) el.removeAttribute('style')
  else el.setAttribute('style', orig)
  const clean = readStyles(el, styles, project)
  if (current === null) el.removeAttribute('style')
  else el.setAttribute('style', current)
  return clean
}

function contextMatchesViewport(doc: Document, context?: string): boolean {
  if (!context || !doc.defaultView) return true
  const mediaMatches = [...context.matchAll(/@media\s+([^@]+)/gi)]
  for (const m of mediaMatches) {
    const query = m[1].trim()
    if (query && !doc.defaultView.matchMedia(query).matches) return false
  }
  return true
}

export function applyDraftToStaticDom(
  doc: Document,
  index: LayerIndex,
  actions: DraftAction[],
  cache: DraftDomCache
) {
  restoreStaticDom(doc, cache)

  for (const action of actions) {
    const row = index.elements.get(action.layerId)
    if (!row) continue

    if (action.kind === 'text') {
      const targets =
        (row.layer.instances ?? 1) > 1
          ? (index.repeats.get(action.templateId) ?? [row.layer])
          : [row.layer]
      for (const tl of targets) {
        const tel = queryNode(doc, tl.id)
        if (!tel) continue
        if (!cache.origTexts.has(tl.id)) cache.origTexts.set(tl.id, tel.textContent ?? '')
        tel.textContent = action.value
      }
      continue
    }

    for (const { prop, value: val, field } of action.edits) {
      const ruleMode =
        !isLocal(field, action.scope) && field.block && field.block.inline === undefined
      if (ruleMode && field.block) {
        if (!contextMatchesViewport(doc, field.block.context)) continue
        const sel = field.block.scopeId
          ? `${field.block.selector}[${field.block.scopeId}]`
          : field.block.selector
        let matched = false
        try {
          for (const rawEl of doc.querySelectorAll(sel)) {
            if (!('style' in rawEl)) continue
            const htmlEl = rawEl as HTMLElement
            if (htmlEl.getAttribute('data-fl-node')) {
              touchStyleEl(htmlEl, cache)
              htmlEl.style.setProperty(prop, val, 'important')
              matched = true
            }
          }
        } catch {
          /* fall back to direct target */
        }
        if (matched) continue
      }

      const targets =
        (row.layer.instances ?? 1) > 1 && action.scope !== 'isolate'
          ? (index.repeats.get(action.templateId) ?? [row.layer])
          : [row.layer]
      for (const tl of targets) {
        const tel = queryNode(doc, tl.id)
        if (!tel) continue
        touchStyleEl(tel, cache)
        tel.style.setProperty(prop, val, 'important')
      }
    }
  }
}

export function overlayDraftText(layer: Layer, actions: DraftAction[]): string | undefined {
  const tKey = templateKey(layer)
  let found: string | undefined
  for (const a of actions) {
    if (a.kind === 'text' && a.templateId === tKey) found = a.value
  }
  return found
}

export function overlayDraftFields(
  base: Fields,
  liveEl: HTMLElement,
  layer: Layer,
  actions: DraftAction[]
): Fields {
  const doc = liveEl.ownerDocument
  const view = doc.defaultView
  const live = view ? view.getComputedStyle(liveEl) : undefined
  const tKey = templateKey(layer)
  const staged = new Map<Property, string>()

  for (const a of actions) {
    if (a.kind !== 'style') continue
    for (const { prop: p, value: v, field } of a.edits) {
      const ruleMode = !isLocal(field, a.scope) && field.block && field.block.inline === undefined
      if (ruleMode && field.block) {
        if (!contextMatchesViewport(doc, field.block.context)) continue
        if (a.templateId === tKey && sameBlockKey(base[p].block, field.block)) {
          staged.set(p, v)
          continue
        }
        const sel = field.block.scopeId
          ? `${field.block.selector}[${field.block.scopeId}]`
          : field.block.selector
        try {
          if (liveEl.matches(sel) && sameBlockKey(base[p].block, field.block)) staged.set(p, v)
        } catch {
          /* ignore */
        }
      } else if (a.templateId === tKey) {
        staged.set(p, v)
      }
    }
  }

  return Object.fromEntries(
    properties.map((name) => {
      const orig = base[name]
      const computed = live ? live.getPropertyValue(name) : orig.computed
      const css = staged.get(name) ?? orig.css
      return [name, { ...orig, css, computed }]
    })
  ) as Fields
}

function escapeTextInsert(project: Project, value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('{{', project.vue ? '&#123;&#123;' : '{{')
    .replaceAll('{', project.react ? '&#123;' : '{')
    .replaceAll('}', project.react ? '&#125;' : '}')
}

export interface CompiledFileUpdate {
  path: string
  text: string
  notes: EditNote[]
  highlightRange?: { from: number; to: number }
  mapOffset: (offset: number) => number
}

export function compileDraftActions(
  project: Project,
  index: LayerIndex,
  actions: DraftAction[]
): CompiledFileUpdate[] {
  if (!actions.length) return []

  // 1. Fold actions into net final edits keyed by (templateId + target rule/local slot).
  type StyleSlot = {
    layer: Layer
    prop: Property
    value: string
    scope: Scope
    field: Field
  }
  const styleSlots = new Map<string, StyleSlot>()
  const textSlots = new Map<string, { layer: Layer; value: string }>()

  for (const action of actions) {
    const row = index.elements.get(action.layerId)
    if (!row) continue
    if (action.kind === 'text') {
      textSlots.set(action.templateId, { layer: row.layer, value: action.value })
    } else {
      for (const edit of action.edits) {
        const local = isLocal(edit.field, action.scope)
        const blockKey =
          !local && edit.field.block
            ? `rule:${edit.field.block.path}:${edit.field.block.start}`
            : `local:${action.templateId}`
        styleSlots.set(`${blockKey}:${edit.prop}`, {
          layer: row.layer,
          prop: edit.prop,
          value: edit.value,
          scope: action.scope,
          field: edit.field
        })
      }
    }
  }

  // 2. Generate raw atomic operations grouped by target file path.
  type RawFileOp =
    | {
        type: 'style'
        layer: Layer
        field: Field
        prop: Property
        value: string
        scope: Scope
        patch: Patch
        note: EditNote
      }
    | {
        type: 'text'
        layer: Layer
        patch: Patch
        note: EditNote
      }

  const latest = actions.at(-1)
  let latestPath: string | undefined
  const opsByFile = new Map<string, RawFileOp[]>()
  const pushOp = (path: string, op: RawFileOp) => {
    const list = opsByFile.get(path) ?? []
    list.push(op)
    opsByFile.set(path, list)
  }

  for (const { layer, prop, value, scope, field } of styleSlots.values()) {
    if (value === field.css) continue
    const patch = stylePatch(project, layer, prop, value, field, scope)
    if (latest?.kind === 'style' && latest.edits.some((e) => e.field === field && e.prop === prop))
      latestPath = patch.path
    pushOp(patch.path, {
      type: 'style',
      layer,
      field,
      prop,
      value,
      scope,
      patch,
      note: {
        target: layerTitle(layer),
        label: propertyLabel(prop),
        before: field.css || field.computed,
        after: value
      }
    })
  }

  for (const { layer, value: text } of textSlots.values()) {
    if (layer.text && text !== layer.text.value) {
      const path = layer.path ?? project.entry
      if (latest?.kind === 'text' && latest.templateId === templateKey(layer)) latestPath = path
      pushOp(path, {
        type: 'text',
        layer,
        patch: {
          path,
          from: layer.text.from,
          to: layer.text.to,
          insert: escapeTextInsert(project, text)
        },
        note: {
          target: layerTitle(layer),
          label: '文本',
          before: layer.text.value,
          after: text
        }
      })
    }
  }

  // 3. Merge same-span operations per file and apply from highest offset to lowest.
  const updates: CompiledFileUpdate[] = []
  const twEnabled = hasTailwind(project)

  for (const [path, ops] of opsByFile) {
    const file = project.sources.find((s) => s.path === path)
    if (!file || !ops.length) continue
    const text = file.text

    const spanGroups = new Map<string, RawFileOp[]>()
    for (const op of ops) {
      const key = `${op.patch.from}:${op.patch.to}`
      const list = spanGroups.get(key) ?? []
      list.push(op)
      spanGroups.set(key, list)
    }

    const merged: { from: number; to: number; insert: string }[] = []
    for (const group of spanGroups.values()) {
      if (group.length === 1) {
        merged.push(group[0].patch)
        continue
      }
      const { from, to } = group[0].patch
      const styleOps = group.filter(
        (g): g is Extract<RawFileOp, { type: 'style' }> => g.type === 'style'
      )
      if (styleOps.length !== group.length) {
        merged.push(group[group.length - 1].patch)
        continue
      }

      const repLayer = styleOps[0].layer
      const pairs: [Property, string][] = styleOps.map((s) => [s.prop, s.value])

      if (from < to) {
        const isTwSpan =
          twEnabled &&
          repLayer.classAttr &&
          from === repLayer.classAttr.from &&
          to === repLayer.classAttr.to &&
          styleOps.every((s) => s.scope !== 'inline')
        if (isTwSpan && repLayer.classAttr) {
          let curLayer: Layer = repLayer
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

        const isInlineSpan =
          repLayer.inline && from === repLayer.inline.from && to === repLayer.inline.to
        if (isInlineSpan) {
          if (isReact(path)) {
            const patched = patchJsxStyleAttr(text.slice(from, to), pairs)
            if (!patched) throw Error('此 JSX 样式对象包含动态表达式，请在源码中修改')
            merged.push({ from, to, insert: patched })
          } else {
            const pairsWithImportant: [Property, string][] = styleOps.map((s) => [
              s.prop,
              s.value + (s.field.entry?.important ? ' !important' : '')
            ])
            const mergedCss = mergeInlineCss(repLayer.inline?.css ?? '', pairsWithImportant)
            merged.push({ from, to, insert: 'style="' + escapeAttribute(mergedCss) + '"' })
          }
          continue
        }

        merged.push(styleOps[styleOps.length - 1].patch)
      } else {
        const allLocal = styleOps.every((s) => isLocal(s.field, s.scope))
        if (allLocal) {
          const css = styleOps
            .map((s) => {
              const imp = !isReact(path) && s.field.entry?.important ? ' !important' : ''
              return `${s.prop}: ${s.value}${imp};`
            })
            .join(' ')
          const attr = isReact(path)
            ? ' style=' + cssToJsxStyle(css)
            : ' style="' + escapeAttribute(css) + '"'
          merged.push({ from, to, insert: attr })
        } else {
          const deduped = new Map<Property, Extract<RawFileOp, { type: 'style' }>>()
          for (const s of styleOps) deduped.set(s.prop, s)
          const combined = [...deduped.values()]
            .map((s, i) => (i === 0 ? s.patch.insert : s.patch.insert.replace(/^;/, '')))
            .join('')
          merged.push({ from, to, insert: combined })
        }
      }
    }

    merged.sort((a, b) => b.from - a.from)
    for (let i = 1; i < merged.length; i++) {
      if (merged[i].to > merged[i - 1].from) {
        throw Error('多处修改位置重叠，请先应用当前修改再继续')
      }
    }

    let nextText = text
    let lastHighlight: { from: number; to: number } | undefined
    for (const op of merged) {
      nextText = nextText.slice(0, op.from) + op.insert + nextText.slice(op.to)
      lastHighlight = { from: op.from, to: op.from + op.insert.length }
    }

    if (nextText !== text) {
      updates.push({
        path,
        text: nextText,
        notes: ops.map((o) => o.note),
        highlightRange: lastHighlight,
        // The canvas still uses the original opening tag positions until refreshed.
        mapOffset(offset) {
          let mapped = offset
          for (const op of merged) {
            if (op.to <= offset && op.from < offset) mapped += op.insert.length - (op.to - op.from)
          }
          return mapped
        }
      })
    }
  }

  // Explicit code navigation should reveal the most recent edit, even when
  // earlier actions in the same draft targeted a different file.
  const preferred = updates.findIndex((u) => u.path === latestPath)
  if (preferred > 0) updates.unshift(...updates.splice(preferred, 1))
  return updates
}

export function countDraftTouchedFiles(
  project: Project,
  index: LayerIndex,
  actions: DraftAction[]
): Set<string> {
  const touched = new Set<string>()
  for (const a of actions) {
    const row = index.elements.get(a.layerId)
    if (!row) continue
    if (a.kind === 'text') {
      if (row.layer.text && a.value !== row.layer.text.value) {
        touched.add(row.layer.path ?? project.entry)
      }
      continue
    }
    for (const { value: val, field } of a.edits) {
      if (val === field.css) continue
      if (!isLocal(field, a.scope) && field.block) {
        touched.add(field.block.path)
      } else {
        touched.add(row.layer.path ?? project.entry)
      }
    }
  }
  return touched
}
