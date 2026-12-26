import type { Layer } from './render'

const voidTags = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
])

const protectedTags = new Set(['html', 'head', 'body', 'template'])

export interface ElementSpan {
  start: number
  end: number
}

// Skip a balanced JS/JSX expression `{ ... }` starting at `start`, respecting
// string literals, template literals (including `${...}`), and JS comments so
// strings like `{"</div>"}` are never mistaken for real closing tags.
function skipBraceExpr(text: string, start: number): number {
  const len = text.length
  let i = start + 1
  let depth = 1
  while (i < len && depth > 0) {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i + 2)
      i = nl < 0 ? len : nl + 1
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) return -1
      i = end + 2
      continue
    }
    if (ch === '"' || ch === "'") {
      i++
      while (i < len) {
        if (text[i] === '\\') i += 2
        else if (text[i] === ch) {
          i++
          break
        } else i++
      }
      continue
    }
    if (ch === '`') {
      i++
      while (i < len) {
        if (text[i] === '\\') i += 2
        else if (text[i] === '$' && text[i + 1] === '{') {
          const next = skipBraceExpr(text, i + 1)
          if (next < 0) return -1
          i = next
        } else if (text[i] === '`') {
          i++
          break
        } else i++
      }
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') depth--
    i++
  }
  return depth === 0 ? i : -1
}

export type JsxSlotKind = 'none' | 'conditional' | 'parenthesized' | 'bare-expr'

// Classify where a JSX element at `start` sits in JavaScript/JSX grammar:
// - 'none': normal JSX child inside a parent tag or fragment (`<div><Child/></div>`)
// - 'conditional': branch of `? :`, `&&`, `||`, `??`, array literal, or comma expr
// - 'parenthesized': top expression wrapped in `(...)` (e.g. `return (\n  <App/>\n)`)
// - 'bare-expr': unparenthesized single expression (e.g. `return <App/>`, `() => <App/>`)
export function classifyJsxSlot(text: string, start: number): JsxSlotKind {
  let i = start - 1
  while (i >= 0) {
    while (i >= 0 && /\s/.test(text[i])) i--
    if (i >= 1 && text[i] === '/' && text[i - 1] === '*') {
      const open = text.lastIndexOf('/*', i - 2)
      if (open < 0) break
      i = open - 1
      continue
    }
    break
  }
  if (i < 0) return 'bare-expr'
  if (text[i] === '>' && text[i - 1] !== '=') return 'none'
  if (text[i] === '}') return 'none'

  if (text[i] === '(') {
    let k = i - 1
    while (k >= 0 && /\s/.test(text[k])) k--
    const preParen = text.slice(Math.max(0, k - 16), k + 1)
    if (/(?:\?|:|&&|\|\||\?\?)$/.test(preParen)) return 'conditional'
    return 'parenthesized'
  }

  const before = text.slice(Math.max(0, i - 16), i + 1)
  if (/(?:\?|:|&&|\|\||\?\?|,|\[)$/.test(before)) return 'conditional'
  if (/(?:return|=>|=)$/.test(before)) return 'bare-expr'
  return 'none'
}

export function isSingleJsxRoot(text: string, start: number): boolean {
  return classifyJsxSlot(text, start) !== 'none'
}

// Locate the complete element range [start, end) in HTML / Vue template / JSX
// given the opening tag offsets [layer.from, layer.to]. Returns undefined if
// the span cannot be determined unambiguously.
export function findElementSpan(
  text: string,
  layer: Pick<Layer, 'tag' | 'from' | 'to'>
): ElementSpan | undefined {
  const { tag, from, to } = layer
  if (from < 0 || to <= from || to > text.length) return undefined
  const openTag = text.slice(from, to)
  const tagLower = tag.toLowerCase()
  if (!openTag.startsWith('<') || !openTag.endsWith('>')) return undefined
  const openNameRaw = openTag.slice(1).match(/^([A-Za-z][A-Za-z0-9:._-]*)/)?.[1]
  const openName = openNameRaw?.toLowerCase()
  if (openName !== tagLower) return undefined
  // If the target tag in source is lowercase (e.g. `<header>`), never collide with a PascalCase
  // JSX component of the same spelling (e.g. `<Header>` or `<Header<Props> />`).
  const isLowerSourceTag = openNameRaw === tagLower
  const matchesTargetTag = (rawTagName: string) =>
    isLowerSourceTag ? rawTagName === tagLower : rawTagName.toLowerCase() === tagLower

  if (openTag.endsWith('/>') || voidTags.has(tagLower)) {
    return { start: from, end: to }
  }

  let i = to
  let depth = 1
  const len = text.length

  while (i < len) {
    if (text.startsWith('<!--', i)) {
      const endComment = text.indexOf('-->', i + 4)
      if (endComment < 0) return undefined
      i = endComment + 3
      continue
    }
    if (text.startsWith('{/*', i)) {
      const endComment = text.indexOf('*/}', i + 3)
      if (endComment < 0) return undefined
      i = endComment + 3
      continue
    }
    if (text[i] === '{') {
      const afterExpr = skipBraceExpr(text, i)
      if (afterExpr > i) {
        i = afterExpr
        continue
      }
    }
    if (text[i] === '<') {
      // Closing tag </tag>
      if (text[i + 1] === '/') {
        const closeMatch = text.slice(i + 2).match(/^([A-Za-z][A-Za-z0-9:._-]*)\s*>/)
        if (closeMatch) {
          const closeNameRaw = closeMatch[1]
          const closeEnd = i + 2 + closeMatch[0].length
          if (matchesTargetTag(closeNameRaw)) {
            depth--
            if (depth === 0) return { start: from, end: closeEnd }
          }
          i = closeEnd
          continue
        }
      } else if (/[A-Za-z]/.test(text[i + 1] ?? '')) {
        // Opening tag <name ...> (including TSX generics like <Header<ItemProps> />)
        const nameMatch = text.slice(i + 1).match(/^([A-Za-z][A-Za-z0-9:._-]*)/)
        if (nameMatch) {
          const rawName = nameMatch[1]
          const name = rawName.toLowerCase()
          let j = i + 1 + nameMatch[0].length
          let quote = ''
          let braceDepth = 0
          let angleDepth = 0
          while (j < len) {
            const ch = text[j]
            if (quote) {
              if (ch === '\\') j++
              else if (ch === quote) quote = ''
            } else if (braceDepth > 0 && ch === '/' && text[j + 1] === '/') {
              const nl = text.indexOf('\n', j + 2)
              j = nl < 0 ? len : nl
              continue
            } else if (braceDepth > 0 && ch === '/' && text[j + 1] === '*') {
              const endC = text.indexOf('*/', j + 2)
              j = endC < 0 ? len : endC + 1
            } else if (ch === '"' || ch === "'" || ch === '`') {
              quote = ch
            } else if (ch === '{') {
              braceDepth++
            } else if (ch === '}' && braceDepth > 0) {
              braceDepth--
            } else if (ch === '<' && braceDepth === 0) {
              angleDepth++
            } else if (ch === '>' && braceDepth === 0) {
              if (angleDepth > 0) {
                angleDepth--
              } else {
                const selfClosing = text[j - 1] === '/'
                if (matchesTargetTag(rawName) && !selfClosing && !voidTags.has(name)) {
                  depth++
                }
                j++
                break
              }
            }
            j++
          }
          i = j
          continue
        }
      }
    }
    i++
  }
  return undefined
}

export function canEditStructure(layer: Pick<Layer, 'tag' | 'from' | 'to'> | undefined): boolean {
  if (!layer) return false
  if (protectedTags.has(layer.tag.toLowerCase())) return false
  return layer.from >= 0 && layer.to > layer.from
}

export function canDuplicateElement(
  text: string,
  layer: Pick<Layer, 'tag' | 'from' | 'to'>,
  _path?: string
): boolean {
  if (!canEditStructure(layer)) return false
  return Boolean(findElementSpan(text, layer))
}

export function duplicateElement(
  text: string,
  layer: Pick<Layer, 'tag' | 'from' | 'to'>,
  path?: string
): string | undefined {
  if (!canDuplicateElement(text, layer, path)) return undefined
  const span = findElementSpan(text, layer)
  if (!span) return undefined
  const lineStart = text.lastIndexOf('\n', span.start - 1) + 1
  const beforeOnLine = text.slice(lineStart, span.start)
  const indent = /^\s*$/.test(beforeOnLine) ? beforeOnLine : ''
  const snippet = text.slice(span.start, span.end)

  if (path && /\.[cm]?[jt]sx$/i.test(path)) {
    const slot = classifyJsxSlot(text, span.start)
    if (slot !== 'none') {
      const childIndent = indent + '  '
      const reindented = snippet
        .split('\n')
        .map((line, idx) => (idx === 0 ? line : '  ' + line))
        .join('\n')
      const frag = `<>\n${childIndent}${reindented}\n${childIndent}${reindented}\n${indent}</>`
      const wrapped = slot === 'parenthesized' ? frag : `(${frag})`
      return text.slice(0, span.start) + wrapped + text.slice(span.end)
    }
  }

  const sep = /^\s*$/.test(beforeOnLine) ? '\n' + indent : ''
  return text.slice(0, span.end) + sep + snippet + text.slice(span.end)
}

export function deleteElement(
  text: string,
  layer: Pick<Layer, 'tag' | 'from' | 'to'>,
  path?: string
): string | undefined {
  if (!canEditStructure(layer)) return undefined
  const span = findElementSpan(text, layer)
  if (!span) return undefined

  if (path && /\.[cm]?[jt]sx$/i.test(path)) {
    const slot = classifyJsxSlot(text, span.start)
    if (slot === 'conditional') {
      return text.slice(0, span.start) + 'null' + text.slice(span.end)
    }
    if (slot !== 'none') {
      return text.slice(0, span.start) + '<></>' + text.slice(span.end)
    }
  }

  let start = span.start
  let end = span.end
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const beforeOnLine = text.slice(lineStart, start)
  const nextNewline = text.indexOf('\n', end)
  const afterOnLine = nextNewline >= 0 ? text.slice(end, nextNewline) : text.slice(end)
  if (/^\s*$/.test(beforeOnLine) && /^\s*$/.test(afterOnLine)) {
    start = lineStart
    end = nextNewline >= 0 ? nextNewline + 1 : text.length
  }
  const removed = text.slice(0, start) + text.slice(end)

  if (path && /\.vue$/i.test(path)) {
    return removed.replace(
      /(<template(?:\s[^>]*)?>)\s*(<\/template>)/i,
      '$1\n  <!-- empty -->\n$2'
    )
  }
  return removed
}

export function swapSiblingElements(
  text: string,
  a: Pick<Layer, 'tag' | 'from' | 'to'>,
  b: Pick<Layer, 'tag' | 'from' | 'to'>
): string | undefined {
  if (!canEditStructure(a) || !canEditStructure(b)) return undefined
  const spanA = findElementSpan(text, a)
  const spanB = findElementSpan(text, b)
  if (!spanA || !spanB) return undefined
  const [first, second] = spanA.start < spanB.start ? [spanA, spanB] : [spanB, spanA]
  if (first.end > second.start) return undefined
  const firstText = text.slice(first.start, first.end)
  const secondText = text.slice(second.start, second.end)
  return (
    text.slice(0, first.start) +
    secondText +
    text.slice(first.end, second.start) +
    firstText +
    text.slice(second.end)
  )
}
