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
    // A concatenation such as 'url(' + icon + ')' is a runtime binding, not a literal.
    if (/^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/.test(v)) {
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
export function patchJsxStyleAttr(
  rawAttr: string,
  updates: [string, string][]
): string | undefined {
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
    const innerClose = offset + scanned.closeBrace + delta
    if (innerClose < 0 || result[innerClose] !== '}') return undefined
    const beforeClose = result.slice(0, innerClose)
    const trimmed = beforeClose.trimEnd()
    const hasMembers = scanned.members.length > 0
    const multiline = beforeClose.includes('\n')
    const hasTrailingComma = trimmed.endsWith(',')
    const memberIndent = multiline ? (beforeClose.match(/\n([ \t]+)\S/)?.[1] ?? '  ') : ''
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
      const insert = multiline
        ? `\n${memberIndent}${entriesText}\n${closeIndent}`
        : ` ${entriesText} `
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
