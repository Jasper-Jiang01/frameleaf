import type { Layer, ComponentOwner } from './render'
import { filename } from './project'

const layerKinds: Record<string, string> = {
  main: '页面',
  nav: '导航',
  header: '页头',
  footer: '页脚',
  section: '区块',
  article: '内容',
  img: '图片',
  button: '按钮',
  a: '链接',
  ul: '列表',
  li: '列表项',
  div: '容器',
  span: '文字'
}
const layerKindsEn: Record<string, string> = {
  main: 'main',
  nav: 'nav',
  header: 'header',
  footer: 'footer',
  section: 'section',
  article: 'article',
  img: 'image',
  button: 'button',
  a: 'link',
  ul: 'list',
  li: 'item',
  div: 'div',
  span: 'span'
}
export function layerTitle(item: Layer) {
  const isEn = typeof document !== 'undefined' && document.documentElement.lang === 'en'
  const kinds = isEn ? layerKindsEn : layerKinds
  return item.caption || (item.name !== item.tag ? item.name : kinds[item.tag] || item.name)
}

export interface Row {
  id: string
  layer: Layer
  title: string
  path?: string
  parent?: Row
  depth: number
  branch: boolean
  number?: number
  total?: number
}
export function ancestors(row?: Row) {
  const result: Row[] = []
  for (let r = row; r; r = r.parent) result.unshift(r)
  return result
}
export function componentTitle(owner: ComponentOwner) {
  return filename(owner.path).replace(/\.(vue|[cm]?[jt]sx)$/i, '')
}

// Both views resolve to real template-backed elements, even for wrapper-only SFCs.
export function indexLayers(layers: Layer[]) {
  const elements = new Map<string, Row>()
  const components = new Map<string, Row>()
  const stack: Row[] = []
  const grouped = new Map<string, Row[]>()
  const repeats = new Map<string, Layer[]>()
  for (const layer of layers) {
    const { depth, id } = layer
    const parent = stack[depth - 1]
    if (parent) parent.branch = true
    const row = { id, layer, title: layerTitle(layer), depth, parent, branch: false }
    elements.set(id, row)
    stack[depth] = row
    stack.length = depth + 1
    if (layer.path) {
      const key = templateKey(layer)
      if (!repeats.has(key)) repeats.set(key, [])
      repeats.get(key)!.push(layer)
    }
    let container: Row | undefined
    for (const owner of layer.owners ?? []) {
      let component = components.get(owner.id)
      if (!component) {
        if (container) container.branch = true
        component = {
          id: owner.id,
          path: owner.path,
          layer,
          title: componentTitle(owner),
          parent: container,
          depth: container ? container.depth + 1 : 0,
          branch: false
        }
        components.set(owner.id, component)
        if (!grouped.has(owner.path)) grouped.set(owner.path, [])
        grouped.get(owner.path)!.push(component)
      }
      container = component
    }
  }
  for (const instances of grouped.values())
    if (instances.length > 1)
      instances.forEach((row, i) => {
        row.number = i + 1
        row.total = instances.length
      })
  return { elements, components, repeats }
}
export function templateKey(layer: Layer) {
  return layer.path + ':' + layer.from
}
export type LayerIndex = ReturnType<typeof indexLayers>

export function restoreSelection(
  old: Layer,
  previous: Layer[],
  next: Layer[],
  sameRuntime: boolean
) {
  if (sameRuntime && old.runtimeId) {
    const live = next.find(
      (l) => l.runtimeId === old.runtimeId && l.path === old.path && l.tag === old.tag
    )
    // A removed keyed instance must not silently select its former neighbour.
    if (live || next.some((l) => l.runtimeId)) return live
  }
  const same = (l: Layer) => l.path === old.path && l.tag === old.tag && l.name === old.name
  const candidates = next.filter(same)
  if (candidates.length > 1 && old.caption) {
    const named = candidates.filter((l) => l.caption === old.caption)
    if (named.length === 1) return named[0]
  }
  const index = previous.filter(same).indexOf(old)
  if (candidates[index]) return candidates[index]
  const at = next[Number(old.id)]
  if (at?.tag === old.tag && at.path === old.path && at.from === old.from) return at
}
