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

// Detect whether a JSX element at [start, end) sits in a single-expression JS slot
// (e.g. `return (<div/>)`, `() => <div/>`, `cond ? <div/> : null`, `cond && <div/>`)
// where inserting a sibling JSX node directly would produce invalid TSX/JSX.
export function isSingleJsxRoot(text: string, start: number): boolean {
  let i = start - 1
  while (i >= 0) {
    // Skip whitespace
    while (i >= 0 && /\s/.test(text[i])) i--
    // Skip block comments /* ... */
    if (i >= 1 && text[i] === '/' && text[i - 1] === '*') {
      const open = text.lastIndexOf('/*', i - 2)
      if (open < 0) break
      i = open - 1
      continue
    }
    break
  }
  if (i < 0) return true
  const before = text.slice(Math.max(0, i - 16), i + 1)
  // Inside a parent JSX element or fragment (`>` precedes it, unless it's `=>`).
  if (text[i] === '>' && text[i - 1] !== '=') return false
  // Preceded by a JSX expression sibling `}` inside a parent JSX element? Check if it's a JS block or JSX child.
  if (/(?:return|=>|\?|:|&&|\|\||\?\?|\(|=|\[|,)$/.test(before)) return true
  return false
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
  path?: string
): boolean {
  if (!canEditStructure(layer)) return false
  const span = findElementSpan(text, layer)
  if (!span) return false
  if (path && /\.[cm]?[jt]sx$/i.test(path) && isSingleJsxRoot(text, span.start)) return false
  return true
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
  const sep = /^\s*$/.test(beforeOnLine) ? '\n' + indent : ''
  return text.slice(0, span.end) + sep + snippet + text.slice(span.end)
}

export function deleteElement(
  text: string,
  layer: Pick<Layer, 'tag' | 'from' | 'to'>
): string | undefined {
  if (!canEditStructure(layer)) return undefined
  const span = findElementSpan(text, layer)
  if (!span) return undefined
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
  return text.slice(0, start) + text.slice(end)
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
