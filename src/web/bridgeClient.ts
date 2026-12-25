import { isReact, isVue, source, type Project } from './project'
import { normalize, properties, type Property } from './styleSource'
import {
  extractClassAttrValue,
  hasTailwind,
  tailwindPatch,
  tailwindProperties
} from './tailwindSource'
import { patchJsxStyleAttr } from './jsxStyle'
import type { Layer } from './render'
import { normalizeBridgeCssValue, patchBridgeCssSources } from './bridgeCss'

export interface BridgeTreeNode {
  id: string
  tag: string
  cls: string
  text: string
  depth: number
  component: string
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function safeTagName(tag: string | undefined): string | undefined {
  if (!tag) return undefined
  const clean = tag.trim().toLowerCase()
  return /^[a-z][a-z0-9-]*$/.test(clean) ? clean : undefined
}

export function matchBridgeComponentFile<T extends { path: string }>(
  sources: readonly T[],
  componentName: string | undefined,
  sourceFile?: string
): T | undefined {
  if (sourceFile?.trim()) {
    const norm = sourceFile
      .trim()
      .replace(/\\/g, '/')
      .split(/[?#]/)[0]
    let best: T | undefined
    for (const f of sources) {
      if (norm === f.path || norm.endsWith('/' + f.path) || f.path.endsWith('/' + norm)) {
        if (!best || f.path.length > best.path.length) best = f
      }
    }
    if (best) return best
  }
  const clean = componentName?.trim()
  if (!clean) return undefined
  const escaped = escapeRegExp(clean)
  const re = new RegExp(`(^|/)${escaped}\\.(tsx|jsx|vue)$`, 'i')
  return sources.find((f) => re.test(f.path))
}

export interface BridgeConfig {
  url: string
  token: string
  targetUrl: string
}

export interface BridgePickedElement {
  tag: string
  id: string
  className: string
  text: string
  component: string
  sourceFile?: string
  sourceLine?: number
  bounds: { left: number; top: number; width: number; height: number }
  styles: Record<string, string>
}

export async function connectBridge(
  rawUrl: string,
  token: string
): Promise<{
  name: string
  project: Project
}> {
  const baseUrl = rawUrl.trim().replace(/\/+$/, '')
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(baseUrl)) {
    throw Error('本地桥接地址仅支持 localhost 或 127.0.0.1')
  }
  const res = await fetch(baseUrl + '/bundle', {
    headers: { 'X-Frameleaf-Token': token.trim() }
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.ok) {
    throw Error(data.error || `连接本地桥接失败（HTTP ${res.status}）`)
  }
  const sources = (data.sources as { path: string; text: string }[]).map((f) =>
    source(f.path, f.text)
  )
  if (!sources.length) throw Error('本地桥接目录中未找到源码文件')
  const hasVue = sources.some((f) => isVue(f.path))
  const hasReact = !hasVue && sources.some((f) => isReact(f.path))
  const entry =
    sources.find((f) => /(^|\/)src\/App\.(vue|[cm]?[jt]sx)$/i.test(f.path))?.path ??
    sources.find((f) => /(^|\/)index\.html?$/i.test(f.path))?.path ??
    sources[0].path
  const project: Project = {
    sources,
    assets: [],
    entry,
    active: entry,
    width: 1440,
    height: 900,
    ...(hasVue ? { vue: { main: '', root: '', component: '' } } : {}),
    ...(hasReact ? { react: { main: '', root: '', component: '' } } : {}),
    bridge: {
      url: baseUrl,
      token: token.trim(),
      targetUrl: data.targetUrl || ''
    }
  }
  return { name: data.project || '本地工程', project }
}

export async function applyChangesToBridge(
  bridge: BridgeConfig,
  project: Project,
  selectedTexts: Map<string, string>
): Promise<{ ok: boolean; written: string[]; error?: string }> {
  const payload: { path: string; expected: string; next: string; created?: boolean }[] = []
  for (const file of project.sources) {
    const next = selectedTexts.get(file.path)
    if (next === undefined || next === file.original) continue
    payload.push({
      path: file.path,
      expected: file.original,
      next,
      ...(file.created ? { created: true } : {})
    })
  }
  if (!payload.length) {
    return { ok: false, written: [], error: '请至少保留一项有效修改后再写回' }
  }
  const res = await fetch(bridge.url + '/write', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Frameleaf-Token': bridge.token
    },
    body: JSON.stringify({ files: payload })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.ok) {
    const detail =
      Array.isArray(data.conflicts) && data.conflicts.length
        ? `以下本地路径存在冲突，已阻止覆盖：${data.conflicts.join('、')}`
        : Array.isArray(data.unrecovered) && data.unrecovered.length
          ? `写回中断，待人工核对：${data.unrecovered.join('、')}`
          : data.error || `写回失败（HTTP ${res.status}）`
    return { ok: false, written: [], error: detail }
  }
  for (const item of payload) {
    const file = project.sources.find((f) => f.path === item.path)
    if (file) {
      file.original = item.next
      delete file.created
    }
  }
  return { ok: true, written: data.written ?? payload.map((p) => p.path) }
}

// Locate a matching CSS rule for a picked Bridge element (#id or .class) across
// project CSS sources and perform a minimal in-place declaration update/insert.
export function patchBridgeCss(
  project: Project,
  el: Pick<BridgePickedElement, 'id' | 'className'> & { tag?: string },
  prop: string,
  value: string
): { path: string; next: string; before: string } | undefined {
  return patchBridgeCssSources(project.sources, el, prop, value)
}

function candidateTemplateFiles(project: Project, preferredPath?: string) {
  const list = project.sources.filter((f) => /\.(tsx|jsx|vue|html?)$/i.test(f.path))
  if (!preferredPath) return list
  return [
    ...list.filter((f) => f.path === preferredPath),
    ...list.filter((f) => f.path !== preferredPath)
  ]
}

function lineOfOffset(text: string, offset: number): number {
  let line = 1
  for (let i = 0; i < offset; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

// Patch a static Tailwind `className="..."` / `class="..."` attribute or the first
// unconditional string argument inside `cn(...)` / `clsx(...)` / `twMerge(...)` / `cx(...)`
// in-place for an element picked from a live Local Dev Server. Rejects ambiguous matches.
export function patchBridgeTailwind(
  project: Project,
  el: Pick<BridgePickedElement, 'tag' | 'className' | 'text'> & { sourceLine?: number },
  prop: Property,
  value: string,
  preferredPath?: string
): { path: string; next: string; before: string; after: string } | undefined {
  if (!hasTailwind(project) || !tailwindProperties.has(prop)) return undefined
  const safeTag = safeTagName(el.tag)
  if (!safeTag) return undefined
  let cleanVal: string
  try {
    cleanVal = normalize(prop, value)
  } catch {
    return undefined
  }
  const rawClass = el.className.trim().replace(/\s+/g, ' ')
  if (!rawClass) return undefined
  const wantedTokens = rawClass.split(' ')
  const runtimeSet = new Set(wantedTokens)
  const attrRe = /\b(className|class)\s*=\s*(["'])([^"']+)\2/g
  const helperRe =
    /\bclassName\s*=\s*\{\s*(cn|clsx|twMerge|cx|classNames|classnames)\s*\(\s*(["'])([^"'\\]+)\2(?=\s*[,)])/g

  const candidates: {
    file: Project['sources'][number]
    from: number
    to: number
    attr: 'class' | 'className'
    quote: '"' | "'"
    val: string
    helper?: string
    score: number
  }[] = []

  const addBonus = (file: Project['sources'][number], from: number, to: number, baseScore: number) => {
    let score = baseScore
    const nearby = file.text.slice(Math.max(0, from - 120), Math.min(file.text.length, to + 160))
    if (new RegExp(`<${escapeRegExp(safeTag)}\\b`, 'i').test(nearby)) score += 20
    if (el.text && nearby.includes(el.text)) score += 20
    if (file.path === preferredPath) score += 10
    if (el.sourceLine && el.sourceLine > 0) {
      const line = lineOfOffset(file.text, from)
      if (Math.abs(line - el.sourceLine) <= 5) score += 15
    }
    return score
  }

  for (const file of candidateTemplateFiles(project, preferredPath)) {
    for (const m of file.text.matchAll(attrRe)) {
      const attr = m[1] as 'class' | 'className'
      const quote = m[2] as '"' | "'"
      const val = m[3]
      const norm = val.trim().replace(/\s+/g, ' ')
      const from = m.index!
      const to = from + m[0].length
      let score = 0
      if (norm === rawClass) score = 100
      else {
        const toks = new Set(norm.split(' '))
        if (wantedTokens.every((t) => toks.has(t))) score = 60
      }
      if (!score) continue
      candidates.push({ file, from, to, attr, quote, val, score: addBonus(file, from, to, score) })
    }

    for (const m of file.text.matchAll(helperRe)) {
      const helper = m[1]
      const quote = m[2] as '"' | "'"
      const val = m[3]
      const norm = val.trim().replace(/\s+/g, ' ')
      if (!norm) continue
      const baseTokens = norm.split(' ')
      let score = 0
      if (norm === rawClass) score = 100
      else if (baseTokens.length >= 1 && baseTokens.every((t) => runtimeSet.has(t))) {
        score = baseTokens.length >= 2 ? 85 : 60
      }
      if (!score) continue
      const matchStart = m.index!
      const openQuoteIdx = m[0].indexOf(quote)
      if (openQuoteIdx < 0) continue
      const from = matchStart + openQuoteIdx
      const to = from + val.length + 2
      candidates.push({
        file,
        from,
        to,
        attr: 'className',
        quote,
        val,
        helper,
        score: addBonus(file, matchStart, to, score)
      })
    }
  }
  if (!candidates.length) return undefined
  candidates.sort((a, b) => b.score - a.score)
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) return undefined

  const best = candidates[0]
  const stubLayer = {
    id: 'bridge',
    path: best.file.path,
    tag: safeTag,
    name: safeTag,
    depth: 0,
    from: best.from,
    to: best.to,
    line: 1,
    classAttr: best.helper
      ? {
          from: best.from,
          to: best.to,
          value: best.val,
          attr: best.attr,
          literalOnly: true,
          quote: best.quote,
          helper: best.helper
        }
      : { from: best.from, to: best.to, value: best.val, attr: best.attr }
  } as Layer
  const patch = tailwindPatch(project, stubLayer, prop, cleanVal)
  if (!patch) return undefined
  const nextVal = extractClassAttrValue(patch.insert) ?? best.val
  const insertText = best.helper
    ? patch.insert
    : best.quote === "'" && !nextVal.includes("'")
      ? `${best.attr}='${nextVal}'`
      : patch.insert
  const next = best.file.text.slice(0, patch.from) + insertText + best.file.text.slice(patch.to)
  if (next === best.file.text) return undefined
  return { path: best.file.path, next, before: best.val, after: nextVal }
}

// Patch a static text child of an element picked from a live Local Dev Server.
// Rejects ambiguous matches when multiple identical elements share the same score.
export function patchBridgeText(
  project: Project,
  el: Pick<BridgePickedElement, 'tag' | 'className' | 'text'>,
  nextText: string,
  preferredPath?: string
): { path: string; next: string; before: string; after: string } | undefined {
  const safeTag = safeTagName(el.tag)
  const oldText = el.text.trim()
  if (!safeTag || !oldText || oldText === nextText) return undefined
  const escaped = escapeRegExp(oldText)
  const re = new RegExp(`(>\\s*)(${escaped})(\\s*<\\/${escapeRegExp(safeTag)}\\s*>)`, 'gi')

  const candidates: {
    file: Project['sources'][number]
    start: number
    end: number
    score: number
  }[] = []

  for (const file of candidateTemplateFiles(project, preferredPath)) {
    for (const m of file.text.matchAll(re)) {
      const start = m.index! + m[1].length
      const end = start + m[2].length
      let score = 10
      const beforeCtx = file.text.slice(Math.max(0, m.index! - 200), m.index!)
      if (
        el.className &&
        el.className.split(/\s+/).some((c) => c.length > 2 && beforeCtx.includes(c))
      ) {
        score += 30
      }
      if (file.path === preferredPath) score += 10
      candidates.push({ file, start, end, score })
    }
  }
  if (!candidates.length) return undefined
  candidates.sort((a, b) => b.score - a.score)
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) return undefined

  const best = candidates[0]
  const jsxFile = isReact(best.file.path)
  const vueFile = isVue(best.file.path)
  const safeInsert = nextText
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('{{', vueFile ? '&#123;&#123;' : '{{')
    .replaceAll('{', jsxFile ? '&#123;' : '{')
    .replaceAll('}', jsxFile ? '&#125;' : '}')
  const next = best.file.text.slice(0, best.start) + safeInsert + best.file.text.slice(best.end)
  return { path: best.file.path, next, before: oldText, after: nextText }
}

// Patch a static JSX `style={{ ... }}` attribute in-place for an element picked
// from a live Local Dev Server. Rejects ambiguous matches.
export function patchBridgeInlineStyle(
  project: Project,
  el: Pick<BridgePickedElement, 'tag' | 'className' | 'text'>,
  prop: string,
  value: string,
  preferredPath?: string
): { path: string; next: string; before: string; after: string } | undefined {
  const safeTag = safeTagName(el.tag)
  if (!safeTag) return undefined
  let cleanVal: string | undefined
  if (properties.includes(prop as Property)) {
    try {
      cleanVal = normalize(prop as Property, value)
    } catch {
      return undefined
    }
  } else {
    cleanVal = normalizeBridgeCssValue(prop, value)
  }
  if (!cleanVal) return undefined

  const jsxFiles = candidateTemplateFiles(project, preferredPath).filter((f) =>
    /\.[cm]?[jt]sx$/i.test(f.path)
  )
  const styleRe = /\bstyle\s*=\s*\{\{[\s\S]*?\}\}/g
  const candidates: {
    file: Project['sources'][number]
    from: number
    to: number
    raw: string
    score: number
  }[] = []

  for (const file of jsxFiles) {
    for (const m of file.text.matchAll(styleRe)) {
      const from = m.index!
      const to = from + m[0].length
      const beforeTag = file.text.slice(Math.max(0, from - 160), from)
      const afterTag = file.text.slice(to, Math.min(file.text.length, to + 160))
      if (!new RegExp(`<${escapeRegExp(safeTag)}\\b[^>]*$`, 'i').test(beforeTag)) continue
      let score = 20
      if (
        el.className &&
        el.className.split(/\s+/).some((c) => c.length > 2 && (beforeTag + afterTag).includes(c))
      ) {
        score += 30
      }
      if (el.text && afterTag.includes(el.text)) score += 30
      if (file.path === preferredPath) score += 10
      candidates.push({ file, from, to, raw: m[0], score })
    }
  }
  if (!candidates.length) return undefined
  candidates.sort((a, b) => b.score - a.score)
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) return undefined

  const best = candidates[0]
  const patchedAttr = patchJsxStyleAttr(best.raw, [[prop, cleanVal]])
  if (!patchedAttr || patchedAttr === best.raw) return undefined
  const next = best.file.text.slice(0, best.from) + patchedAttr + best.file.text.slice(best.to)
  return { path: best.file.path, next, before: best.raw, after: patchedAttr }
}
