import { parse } from 'sucrase/dist/esm/parser/index.js'
import { TokenType } from 'sucrase/dist/esm/parser/tokenizer/types.js'
import type { TemplateTarget } from './vueComponent'

function lineOf(text: string, offset: number) {
  let line = 1
  for (let i = 0; i < offset; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

function camelToKebab(name: string) {
  return name.startsWith('--') ? name : name.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
}

function kebabToCamel(name: string) {
  return name.startsWith('--') ? name : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
}

// Parse simple static JSX style object literal `{ borderRadius: '12px', opacity: 0.8 }`
// into a CSS declaration string. Returns undefined if any value is dynamic.
export function parseJsxStyle(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return undefined
  const body = trimmed.slice(1, -1).trim()
  if (!body) return ''
  const parts: string[] = []
  let i = 0
  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i])) i++
    if (i >= body.length) break
    let key = ''
    if (body[i] === '"' || body[i] === "'") {
      const q = body[i++]
      const start = i
      while (i < body.length && body[i] !== q) {
        if (body[i] === '\\') i++
        i++
      }
      if (i >= body.length) return undefined
      key = body.slice(start, i++)
    } else {
      const start = i
      while (i < body.length && /[\w$-]/.test(body[i])) i++
      key = body.slice(start, i)
    }
    if (!key) return undefined
    while (i < body.length && /\s/.test(body[i])) i++
    if (body[i++] !== ':') return undefined
    while (i < body.length && /\s/.test(body[i])) i++
    let value = ''
    if (body[i] === '"' || body[i] === "'") {
      const q = body[i++]
      const start = i
      while (i < body.length && body[i] !== q) {
        if (body[i] === '\\') i++
        i++
      }
      if (i >= body.length) return undefined
      value = body.slice(start, i++)
    } else {
      const start = i
      while (i < body.length && /[\d.-]/.test(body[i])) i++
      const num = body.slice(start, i)
      if (!num || Number.isNaN(Number(num))) return undefined
      value = num
    }
    parts.push(camelToKebab(key) + ': ' + value)
    while (i < body.length && /\s/.test(body[i])) i++
    if (i < body.length && body[i] !== ',') return undefined
  }
  return parts.join('; ')
}

export function cssToJsxStyle(css: string): string {
  const pairs: string[] = []
  for (const decl of css.split(';')) {
    const colon = decl.indexOf(':')
    if (colon < 0) continue
    const prop = decl.slice(0, colon).trim()
    const val = decl.slice(colon + 1).trim()
    if (!prop || !val) continue
    const key = prop.startsWith('--') ? JSON.stringify(prop) : kebabToCamel(prop)
    pairs.push(key + ': ' + JSON.stringify(val))
  }
  return '{{ ' + pairs.join(', ') + ' }}'
}

export interface ReactInstrumentContext {
  path: string
  text: string
  id: string
  targets: Map<string, TemplateTarget>
  asset: (ref: string, path: string) => string
}

// Source locations always refer to the unmodified JSX/TSX file. Only the preview
// copy receives data-fl-template attributes and __flSource component tags.
export function instrumentJsx(c: ReactInstrumentContext) {
  const { path, text, id, targets } = c
  const isTs = /\.[cm]?tsx$/i.test(path)
  const { tokens } = parse(text, true, isTs, false)
  const changes: { from: number; to: number; insert: string }[] = []

  const componentNames = new Set<string>()
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    if (
      tok.type === TokenType._function &&
      tokens[i + 1]?.type === TokenType.name &&
      /^[A-Z]/.test(text.slice(tokens[i + 1].start, tokens[i + 1].end))
    ) {
      componentNames.add(text.slice(tokens[i + 1].start, tokens[i + 1].end))
    }
    if (
      (tok.type === TokenType._const || tok.type === TokenType._let) &&
      tokens[i + 1]?.type === TokenType.name &&
      /^[A-Z]/.test(text.slice(tokens[i + 1].start, tokens[i + 1].end))
    ) {
      componentNames.add(text.slice(tokens[i + 1].start, tokens[i + 1].end))
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== TokenType.jsxTagStart) continue
    const next = tokens[i + 1]
    if (!next || next.type !== TokenType.jsxName) continue
    // Skip member expressions like <Foo.Bar> or capitalized React components.
    if (tokens[i + 2]?.type === TokenType.dot) continue
    const tag = text.slice(next.start, next.end)
    if (!/^[a-z][a-z0-9-]*$/.test(tag)) continue

    const from = tokens[i].start
    const nameEnd = next.end
    let j = i + 2
    let braceDepth = 0
    let selfClosing = false
    let inline: TemplateTarget['inline']
    let classAttr: TemplateTarget['classAttr']
    let classBound = false
    let bound = false

    while (j < tokens.length) {
      const t = tokens[j]
      if (braceDepth === 0 && t.type === TokenType.jsxTagEnd) {
        selfClosing = tokens[j - 1]?.type === TokenType.slash
        break
      }
      if (t.type === TokenType.braceL) {
        if (braceDepth === 0 && tokens[j + 1]?.type === TokenType.ellipsis) bound = true
        braceDepth++
        j++
        continue
      }
      if (t.type === TokenType.braceR) {
        braceDepth = Math.max(0, braceDepth - 1)
        j++
        continue
      }
      if (braceDepth === 0 && t.type === TokenType.jsxName) {
        const attrName = text.slice(t.start, t.end)
        if (tokens[j + 1]?.type === TokenType.eq) {
          const valTok = tokens[j + 2]
          if (valTok?.type === TokenType.string) {
            const rawVal = text.slice(valTok.start + 1, valTok.end - 1)
            if (attrName === 'className') {
              classAttr = { from: t.start, to: valTok.end, value: rawVal, attr: 'className' }
            }
            if (attrName === 'src' || attrName === 'poster') {
              const resolved = c.asset(rawVal, path)
              if (resolved)
                changes.push({
                  from: valTok.start,
                  to: valTok.end,
                  insert: JSON.stringify(resolved)
                })
            }
            j += 3
            continue
          }
          if (valTok?.type === TokenType.braceL) {
            let k = j + 3
            let depth = 1
            while (k < tokens.length && depth > 0) {
              if (tokens[k].type === TokenType.braceL) depth++
              else if (tokens[k].type === TokenType.braceR) depth--
              k++
            }
            const closeTok = tokens[k - 1]
            if (closeTok && attrName === 'className') {
              classBound = true
            }
            if (closeTok && attrName === 'style') {
              const expr = text.slice(valTok.end, closeTok.start)
              const parsed = parseJsxStyle(expr)
              if (parsed !== undefined) {
                inline = { from: t.start, to: closeTok.end, css: parsed }
              } else {
                bound = true
              }
            }
            j = k
            continue
          }
        }
      }
      j++
    }

    if (j >= tokens.length || tokens[j].type !== TokenType.jsxTagEnd) continue
    const to = tokens[j].end
    const targetId = String(targets.size)
    const layer: TemplateTarget = {
      path,
      from,
      to,
      tag,
      line: lineOf(text, from),
      ...(inline ? { inline } : {}),
      ...(classAttr ? { classAttr } : {}),
      ...(classBound ? { classBound: true } : {}),
      ...(bound ? { bound: true } : {})
    }

    // Plain single static JSX text child directly followed by closing tag </tag>.
    if (!selfClosing) {
      const c1 = tokens[j + 1]
      const c2 = tokens[j + 2]
      const c3 = tokens[j + 3]
      const c4 = tokens[j + 4]
      if (
        c1?.type === TokenType.jsxText &&
        c2?.type === TokenType.jsxTagStart &&
        c3?.type === TokenType.slash &&
        c4?.type === TokenType.jsxName &&
        text.slice(c4.start, c4.end) === tag
      ) {
        const value = text.slice(c1.start, c1.end)
        if (!value.includes('\n')) layer.text = { from: c1.start, to: c1.end, value }
      } else if (
        c1?.type === TokenType.jsxTagStart &&
        c2?.type === TokenType.slash &&
        c3?.type === TokenType.jsxName &&
        text.slice(c3.start, c3.end) === tag
      ) {
        layer.text = { from: to, to, value: '' }
      }
    }

    targets.set(targetId, layer)
    changes.push({ from: nameEnd, to: nameEnd, insert: ' data-fl-template="' + targetId + '"' })
  }

  let result = text
  for (const { from, to, insert } of changes.sort((a, b) => b.from - a.from))
    result = result.slice(0, from) + insert + result.slice(to)

  if (componentNames.size) {
    const tags = [...componentNames]
      .map(
        (name) =>
          `try{if(typeof ${name}==='function')${name}.__flSource=${JSON.stringify(id)}}catch{}`
      )
      .join('\n')
    result += '\n' + tags + '\n'
  }
  return result
}
