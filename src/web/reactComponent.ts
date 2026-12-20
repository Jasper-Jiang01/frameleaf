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

const unitlessCssProps = new Set([
  'opacity',
  'z-index',
  'font-weight',
  'line-height',
  'flex',
  'flex-grow',
  'flex-shrink',
  'order',
  'zoom',
  'aspect-ratio',
  'grid-column',
  'grid-row',
  'column-count',
  'columns',
  'orphans',
  'widows',
  'fill-opacity',
  'stroke-opacity',
  'scale'
])

interface JsxStyleMember {
  prop: string
  valueStart: number
  valueEnd: number
  rawValue: string
}

// Scan top-level members of a JSX style object literal `{ ... }` with exact byte
// offsets relative to `raw`, properly skipping strings (including Data URLs with
// semicolons/colons), comments, and nested brackets. Returns undefined if the
// object contains a spread (`...expr`) or cannot be safely scanned.
function scanJsxObjectMembers(
  raw: string
): { openBrace: number; closeBrace: number; members: JsxStyleMember[] } | undefined {
  const openBrace = raw.indexOf('{')
  const closeBrace = raw.lastIndexOf('}')
  if (openBrace < 0 || closeBrace <= openBrace) return undefined
  const members: JsxStyleMember[] = []
  let i = openBrace + 1

  const skipWsAndComments = () => {
    while (i < closeBrace) {
      if (/\s/.test(raw[i])) {
        i++
      } else if (raw[i] === '/' && raw[i + 1] === '/') {
        i += 2
        while (i < closeBrace && raw[i] !== '\n') i++
      } else if (raw[i] === '/' && raw[i + 1] === '*') {
        i += 2
        while (i < closeBrace && !(raw[i] === '*' && raw[i + 1] === '/')) i++
        i += 2
      } else {
        break
      }
    }
  }

  while (i < closeBrace) {
    skipWsAndComments()
    if (i >= closeBrace) break
    if (raw[i] === ',') {
      i++
      continue
    }
    if (raw.slice(i, i + 3) === '...') return undefined
    let key = ''
    if (raw[i] === '"' || raw[i] === "'") {
      const q = raw[i++]
      const start = i
      while (i < closeBrace && raw[i] !== q) {
        if (raw[i] === '\\') i++
        i++
      }
      if (i >= closeBrace) return undefined
      key = raw.slice(start, i++)
    } else {
      const start = i
      while (i < closeBrace && /[\w$-]/.test(raw[i])) i++
      key = raw.slice(start, i)
    }
    if (!key) return undefined
    skipWsAndComments()
    if (raw[i] !== ':') return undefined
    i++
    skipWsAndComments()
    const valueStart = i
    let depth = 0
    while (i < closeBrace) {
      const ch = raw[i]
      if (ch === '"' || ch === "'" || ch === '`') {
        const q = raw[i++]
        while (i < closeBrace && raw[i] !== q) {
          if (raw[i] === '\\') i++
          i++
        }
        if (i < closeBrace) i++
        continue
      }
      if (ch === '/' && raw[i + 1] === '/') {
        i += 2
        while (i < closeBrace && raw[i] !== '\n') i++
        continue
      }
      if (ch === '/' && raw[i + 1] === '*') {
        i += 2
        while (i < closeBrace && !(raw[i] === '*' && raw[i + 1] === '/')) i++
        i += 2
        continue
      }
      if (ch === '(' || ch === '[' || ch === '{') depth++
      else if (ch === ')' || ch === ']' || ch === '}') depth--
      else if (ch === ',' && depth === 0) break
      i++
    }
    let valueEnd = i
    while (valueEnd > valueStart && /\s/.test(raw[valueEnd - 1])) valueEnd--
    if (valueEnd <= valueStart) return undefined
    members.push({
      prop: camelToKebab(key),
      valueStart,
      valueEnd,
      rawValue: raw.slice(valueStart, valueEnd)
    })
    if (raw[i] === ',') i++
  }
  return { openBrace, closeBrace, members }
}

function formatJsxValue(prop: string, val: string): string {
  const v = val.trim()
  return unitlessCssProps.has(prop) && /^-?\d+(?:\.\d+)?$/.test(v) ? v : JSON.stringify(v)
}

// Parse simple static JSX style object literal `{ width: 120, borderRadius: '12px' }`
// into a preview-only CSS declaration string (never used to overwrite untouched JSX members).
export function parseJsxStyle(raw: string): string | undefined {
  const scanned = scanJsxObjectMembers(raw)
  if (!scanned) return undefined
  const parts: string[] = []
  for (const m of scanned.members) {
    const v = m.rawValue
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      parts.push(m.prop + ': ' + v.slice(1, -1))
    } else if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(v)) {
      const cssVal = unitlessCssProps.has(m.prop) || v === '0' ? v : v + 'px'
      parts.push(m.prop + ': ' + cssVal)
    } else {
      return undefined
    }
  }
  return parts.join('; ')
}

// Surgically patch one or more CSS properties inside an existing JSX `style={{ ... }}`
// attribute string, preserving untouched members, numeric types, Data URLs, quotes,
// comments, and multiline formatting verbatim.
export function patchJsxStyleAttr(rawAttr: string, updates: [string, string][]): string | undefined {
  const eq = rawAttr.indexOf('=')
  if (eq < 0) return undefined
  const outerOpen = rawAttr.indexOf('{', eq)
  const outerClose = rawAttr.lastIndexOf('}')
  if (outerOpen < 0 || outerClose <= outerOpen) return undefined
  const innerExpr = rawAttr.slice(outerOpen + 1, outerClose)
  const scanned = scanJsxObjectMembers(innerExpr)
  if (!scanned) return undefined

  const offset = outerOpen + 1
  const edits: { from: number; to: number; insert: string }[] = []
  const toAppend: [string, string][] = []

  for (const [prop, val] of updates) {
    const existing = scanned.members.find((m) => m.prop === prop)
    const formatted = formatJsxValue(prop, val)
    if (existing) {
      edits.push({
        from: offset + existing.valueStart,
        to: offset + existing.valueEnd,
        insert: formatted
      })
    } else {
      toAppend.push([prop, formatted])
    }
  }

  let result = rawAttr
  let delta = 0
  for (const e of edits.sort((a, b) => b.from - a.from)) {
    result = result.slice(0, e.from) + e.insert + result.slice(e.to)
    delta += e.insert.length - (e.to - e.from)
  }

  if (toAppend.length) {
    // Use exact scanned closeBrace adjusted by in-place edit deltas (never fooled by `}` inside strings/comments).
    const innerClose = offset + scanned.closeBrace + delta
    if (innerClose < 0 || result[innerClose] !== '}') return undefined
    const beforeClose = result.slice(0, innerClose)
    const trimmed = beforeClose.trimEnd()
    const hasMembers = scanned.members.length > 0
    const multiline = beforeClose.includes('\n')
    const hasTrailingComma = trimmed.endsWith(',')
    const memberIndent = multiline
      ? (beforeClose.match(/\n([ \t]+)\S/)?.[1] ?? '  ')
      : ''
    const closeIndent = multiline
      ? (beforeClose.slice(beforeClose.lastIndexOf('\n') + 1).match(/^[ \t]*/)?.[0] ?? '')
      : ''
    const entriesText = toAppend
      .map(([prop, formatted]) => {
        const key = prop.startsWith('--') ? JSON.stringify(prop) : kebabToCamel(prop)
        return `${key}: ${formatted}`
      })
      .join(multiline ? `,\n${memberIndent}` : ', ')

    if (!hasMembers) {
      const insert = multiline ? `\n${memberIndent}${entriesText}\n${closeIndent}` : ` ${entriesText} `
      result = trimmed + insert + result.slice(innerClose)
    } else if (multiline) {
      const sep = hasTrailingComma ? `\n${memberIndent}` : `,\n${memberIndent}`
      result = trimmed + sep + entriesText + `\n${closeIndent}` + result.slice(innerClose)
    } else {
      const sep = hasTrailingComma ? ' ' : ', '
      result = trimmed + sep + entriesText + ' ' + result.slice(innerClose)
    }
  }

  return result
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
    pairs.push(key + ': ' + formatJsxValue(prop, val))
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
