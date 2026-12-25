import {
  parse,
  parseFragment,
  serialize,
  defaultTreeAdapter as tree,
  type DefaultTreeAdapterMap
} from 'parse5'
import type { TemplateTarget } from './vueComponent'
import { styleIndex, markerReset, type StyleIndex } from './styleSource'
import { tailwindPreviewCss } from './tailwindSource'
import type { Project } from './project'
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline'

type ElementNode = DefaultTreeAdapterMap['element']
export interface ComponentOwner {
  id: string
  path: string
}
export interface VueSnapshot {
  cssText?: string
  componentPaths: Map<string, string>
  html: string
  styles: StyleIndex
  targets: Map<string, TemplateTarget>
  sources: Map<string, string>
}
export interface Layer {
  path?: string
  bound?: boolean
  classBound?: boolean
  classAttr?: {
    from: number
    to: number
    value: string
    attr: 'class' | 'className'
    literalOnly?: boolean
    quote?: '"' | "'"
    helper?: string
  }
  instances?: number
  owners?: ComponentOwner[]
  runtimeId?: string
  id: string
  depth: number
  name: string
  caption?: string
  classes?: string
  tag: string
  from: number
  to: number
  inline?: { from: number; to: number; css: string }
  text?: { from: number; to: number; value: string }
  line: number
}
const policy =
  "default-src 'none'; style-src 'unsafe-inline'; font-src data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'"
const blocked =
  /^(script|iframe|frame|frameset|object|embed|base|meta|foreignobject|template|animate.*|set|noscript|portal|noembed|applet)$/i

// Parse outside the live DOM, then resolve local URLs without making network requests.
// The preview iframe never gets allow-scripts. Original files stay intact for export.
export function buildPage(project: Project, urls: Map<string, string>, snapshot?: VueSnapshot) {
  const path = project.entry
  const sources = snapshot?.sources ?? new Map(project.sources.map((f) => [f.path, f.text]))
  const html = snapshot?.html ?? (project.vue || project.react ? '' : (sources.get(path) ?? ''))
  const doc = parse(html, { sourceCodeLocationInfo: true })
  const styles = styleIndex()
  if (snapshot) {
    styles.entries.push(...snapshot.styles.entries)
    styles.blocks.push(...snapshot.styles.blocks)
  }
  const layers: Layer[] = []
  const missing = new Set<string>()
  const used = new Set<string>()
  const rootPrefix = project.vue?.root ?? project.react?.root ?? ''
  function resolve(raw: string, base: string) {
    if (!raw || raw.startsWith('#') || /^data:/i.test(raw)) return raw
    const stripped = raw.split(/[?#]/)[0]
    if (!stripped) return ''
    try {
      const url = new URL(
        stripped,
        'https://local.invalid/' + base.split('/').map(encodeURIComponent).join('/')
      )
      if (url.origin === 'https://local.invalid') {
        const name = decodeURIComponent(url.pathname.slice(1))
        const candidates = [
          name,
          rootPrefix ? rootPrefix + name : '',
          rootPrefix ? rootPrefix + 'public/' + name : '',
          'public/' + name
        ].filter(Boolean)
        for (const cand of candidates) {
          if (sources.has(cand) || urls.has(cand)) return cand
        }
      }
    } catch {
      /* Report unresolved references in the status bar. */
    }
    missing.add(raw)
    return ''
  }
  function asset(raw: string, base: string) {
    const key = resolve(raw, base)
    return urls.get(key) ?? (key.match(/^(data:|#)/i) ? key : '')
  }
  let imports = 0
  function css(text: string, base: string, parents: string[] = []): string {
    return text
      .replace(/@import\s+(?:url\(\s*)?["']?([^"'\s;)]+)["']?\s*\)?\s*;/gi, (_, ref: string) => {
        const name = resolve(ref, base)
        if (
          !sources.has(name) ||
          parents.includes(name) ||
          parents.length > 12 ||
          ++imports > 300 ||
          !/\.css$/i.test(name)
        )
          return ''
        used.add(name)
        return css(styles.annotate(sources.get(name)!, name, 0), name, [...parents, name])
      })
      .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_, quote, ref: string) => {
        const result = asset(ref.trim(), base)
        return result ? 'url("' + result.replaceAll('"', '%22') + '")' : 'none'
      })
      .replace(/<\/style/gi, '<\\/style')
  }
  function visit(parent: DefaultTreeAdapterMap['parentNode'], depth: number, inBody = false) {
    for (const child of [...parent.childNodes]) {
      if (!('tagName' in child)) continue
      const node: ElementNode = child
      const tag = node.tagName.toLowerCase()
      const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value ?? ''
      if (blocked.test(tag)) {
        tree.detachNode(node)
        continue
      }
      if (tag === 'link') {
        if (snapshot || !/\bstylesheet\b/i.test(attr('rel'))) {
          tree.detachNode(node)
          continue
        }
        const file = resolve(attr('href'), path)
        if (!/\.css$/i.test(file) || !sources.has(file)) {
          tree.detachNode(node)
          continue
        }
        used.add(file)
        node.tagName = node.nodeName = 'style'
        node.attrs = node.attrs.filter((a) => a.name === 'media')
        tree.insertText(node, css(styles.annotate(sources.get(file)!, file, 0), file, [file]))
        continue
      }
      if (tag === 'style') {
        const loc = node.sourceCodeLocation
        if (loc?.startTag && loc.endTag) {
          const start = loc.startTag.endOffset
          const raw = html.slice(start, loc.endTag.startOffset)
          for (const c of node.childNodes)
            if ('value' in c)
              c.value = snapshot ? raw : css(styles.annotate(raw, path, start), path)
        }
        continue
      }
      const target = snapshot?.targets.get(attr('data-fl-template'))
      const runtimeId = snapshot ? attr('data-fl-identity') : undefined
      const owners: ComponentOwner[] = []
      if (snapshot && target) {
        for (const id of attr('data-fl-owners').split(',', 128)) {
          const [file, uid] = id.split(':')
          const ownerPath = snapshot.componentPaths.get(file)
          if (ownerPath && /^\d+$/.test(uid)) owners.push({ id: file + ':' + uid, path: ownerPath })
        }
        node.attrs = node.attrs.filter(
          (a) => a.name !== 'data-fl-owners' && a.name !== 'data-fl-identity'
        )
      }
      const inlineLoc = node.sourceCodeLocation?.attrs?.style
      const inline = inlineLoc
        ? { from: inlineLoc.startOffset, to: inlineLoc.endOffset, css: attr('style') }
        : undefined
      const classLoc = node.sourceCodeLocation?.attrs?.class
      const classAttr = classLoc
        ? {
            from: classLoc.startOffset,
            to: classLoc.endOffset,
            value: attr('class'),
            attr: 'class' as const
          }
        : undefined
      node.attrs = node.attrs.filter(
        (a) =>
          !/^on|^(data-fl-node|srcset|action|formaction|target|ping|autofocus|is|srcdoc|nonce)$/i.test(
            a.name
          )
      )
      for (const a of node.attrs) {
        if (
          a.name === 'src' ||
          a.name === 'poster' ||
          a.name === 'background' ||
          a.name === 'href'
        ) {
          a.value = tag === 'a' && !a.value.startsWith('#') ? '' : asset(a.value, path)
        }
        if (a.name === 'style') {
          if (!snapshot) a.value = css(styles.annotate(a.value, path, 0, true), path)
          else if (target?.inline && !target.bound)
            a.value = css(styles.annotate(target.inline.css, target.path!, 0, true), target.path!)
          else if (/url\(/i.test(a.value))
            a.value = a.value.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_, __, ref: string) => {
              const url = asset(ref, target?.path ?? path)
              return url ? 'url("' + url.replaceAll('"', '%22') + '")' : 'none'
            })
        }
      }
      node.attrs = node.attrs.filter(
        (a) => !['src', 'href', 'poster'].includes(a.name) || !!a.value
      )
      const loc = node.sourceCodeLocation?.startTag
      const visible = inBody && !!loc && tag !== 'title' && (!snapshot || target?.tag === tag)
      if (visible) {
        const id = String(layers.length)
        const name = attr('id')
          ? '#' + attr('id')
          : attr('class')
            ? '.' + attr('class').trim().split(/\s+/)[0]
            : tag
        const only = node.childNodes.length === 1 ? node.childNodes[0] : undefined
        let text: Layer['text']
        if (!['textarea', 'title', 'iframe', 'xmp'].includes(tag)) {
          if (only && 'value' in only && only.sourceCodeLocation)
            text = {
              from: only.sourceCodeLocation.startOffset,
              to: only.sourceCodeLocation.endOffset,
              value: only.value
            }
          else if (
            !node.childNodes.length &&
            node.sourceCodeLocation?.endTag?.startOffset === loc.endOffset
          )
            text = { from: loc.endOffset, to: loc.endOffset, value: '' }
        }
        layers.push({
          inline,
          classAttr,
          text,
          id,
          depth,
          name,
          classes: attr('class')
            .trim()
            .split(/\s+/)
            .map((c) => (c ? '.' + c : ''))
            .join(' '),
          caption: (attr('aria-label') || attr('alt') || text?.value || '')
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 80),
          tag,
          from: loc.startOffset,
          to: loc.endOffset,
          line: loc.startLine,
          ...(target
            ? {
                ...target,
                runtimeId,
                owners,
                inline: target.inline,
                classAttr: target.classAttr,
                classBound: target.classBound,
                text: target.text
              }
            : {})
        })
        node.attrs.push({ name: 'data-fl-node', value: id })
      }
      visit(node, depth + (visible ? 1 : 0), inBody || tag === 'body')
    }
  }
  visit(doc, 0)
  if (snapshot) {
    const counts = new Map<string, number>()
    const key = (l: Layer) => l.path + ':' + l.from
    for (const l of layers) counts.set(key(l), (counts.get(key(l)) ?? 0) + 1)
    for (const l of layers) l.instances = counts.get(key(l))
  }
  const twCss = snapshot ? '' : tailwindPreviewCss(project)
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>@font-face{font-family:Inter;src:url("${inter}");font-weight:100 900}${markerReset}${twCss}</style>`
  const root = doc.childNodes.find((c) => 'tagName' in c && c.tagName === 'html') as ElementNode
  const header = root.childNodes.find((c) => 'tagName' in c && c.tagName === 'head') as ElementNode
  const meta = parseFragment(header, head, {})
  for (const tag of meta.childNodes) tag.parentNode = header
  header.childNodes.unshift(...meta.childNodes)
  // The compiler has already escaped closing style tags. Avoid parsing megabytes
  // of inlined images as HTML and keep the policy ahead of all project styles.
  if (snapshot?.cssText) {
    const sheet = tree.createElement('style', header.namespaceURI, [])
    tree.insertText(sheet, snapshot.cssText.replace(/<\/style/gi, '<\\/style'))
    tree.appendChild(header, sheet)
  }
  const srcdoc = '<!doctype html>' + serialize(doc).replace(/^<!doctype html>/i, '')
  return { srcdoc, styles, sources, layers, missing: [...missing], used }
}
