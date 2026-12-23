import { isReact, isVue, source, type Project } from './project'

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
  bounds: { left: number; top: number; width: number; height: number }
  styles: Record<string, string>
}

export async function connectBridge(rawUrl: string, token: string): Promise<{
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
    const detail = Array.isArray(data.conflicts)
      ? `以下本地文件已被外部修改，已阻止覆盖：${data.conflicts.join('、')}`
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
  el: Pick<BridgePickedElement, 'id' | 'className'>,
  prop: string,
  value: string
): { path: string; next: string; before: string } | undefined {
  const selectors: string[] = []
  if (el.id) selectors.push('#' + el.id)
  for (const cls of el.className.split(/\s+/).filter((c) => /^[A-Za-z_-][\w-]*$/.test(c))) {
    selectors.push('.' + cls)
  }
  if (!selectors.length) return undefined

  for (const file of project.sources) {
    if (!/\.css$/i.test(file.path)) continue
    for (const sel of selectors) {
      const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const ruleRe = new RegExp(`(^|[,\\s}])${escaped}(?=[\\s,{:])[^{]*\\{([^{}]*)\\}`, 'm')
      const match = ruleRe.exec(file.text)
      if (!match) continue
      const body = match[2]
      const bodyStart = match.index + match[0].indexOf('{') + 1
      const bodyEnd = bodyStart + body.length
      const propEsc = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const declRe = new RegExp(`(^|[;\\s])(${propEsc}\\s*:\\s*)([^;}\\n]+)(;?)`, 'i')
      const decl = declRe.exec(body)
      let nextBody: string
      let before = ''
      if (decl) {
        before = decl[3].trim()
        const valStart = decl.index + decl[1].length + decl[2].length
        const valEnd = valStart + decl[3].length
        nextBody = body.slice(0, valStart) + value + body.slice(valEnd)
      } else {
        const trimmed = body.trimEnd()
        const needsSemi = trimmed.length > 0 && !trimmed.endsWith(';')
        const multiline = body.includes('\n')
        const sep = needsSemi ? ';' : ''
        nextBody = multiline
          ? `${trimmed}${sep}\n  ${prop}: ${value};\n`
          : `${trimmed}${sep}${trimmed ? ' ' : ''}${prop}: ${value};`
      }
      const next = file.text.slice(0, bodyStart) + nextBody + file.text.slice(bodyEnd)
      return { path: file.path, next, before }
    }
  }
  return undefined
}
