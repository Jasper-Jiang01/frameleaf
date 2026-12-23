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

// Locate the complete element range [start, end) in HTML / Vue template / JSX
// given the opening tag offsets [layer.from, layer.to]. Returns undefined if
// the span cannot be determined unambiguously.
export function findElementSpan(text: string, layer: Pick<Layer, 'tag' | 'from' | 'to'>): ElementSpan | undefined {
  const { tag, from, to } = layer
  if (from < 0 || to <= from || to > text.length) return undefined
  const openTag = text.slice(from, to)
  const tagLower = tag.toLowerCase()
  if (!openTag.startsWith('<') || !openTag.endsWith('>')) return undefined
  const openName = openTag.slice(1).match(/^([A-Za-z][A-Za-z0-9:._-]*)/)?.[1]?.toLowerCase()
  if (openName !== tagLower) return undefined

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
    if (text[i] === '<') {
      // Closing tag </tag>
      if (text[i + 1] === '/') {
        const closeMatch = text.slice(i + 2).match(/^([A-Za-z][A-Za-z0-9:._-]*)\s*>/)
        if (closeMatch) {
          const closeName = closeMatch[1].toLowerCase()
          const closeEnd = i + 2 + closeMatch[0].length
          if (closeName === tagLower) {
            depth--
            if (depth === 0) return { start: from, end: closeEnd }
          }
          i = closeEnd
          continue
        }
      } else if (/[A-Za-z]/.test(text[i + 1] ?? '')) {
        // Opening tag <name ...>
        const nameMatch = text.slice(i + 1).match(/^([A-Za-z][A-Za-z0-9:._-]*)/)
        if (nameMatch) {
          const name = nameMatch[1].toLowerCase()
          let j = i + 1 + nameMatch[0].length
          let quote = ''
          let braceDepth = 0
          while (j < len) {
            const ch = text[j]
            if (quote) {
              if (ch === '\\') j++
              else if (ch === quote) quote = ''
            } else if (ch === '"' || ch === "'" || ch === '`') {
              quote = ch
            } else if (ch === '{') {
              braceDepth++
            } else if (ch === '}' && braceDepth > 0) {
              braceDepth--
            } else if (ch === '>' && braceDepth === 0) {
              const selfClosing = text[j - 1] === '/'
              if (name === tagLower && !selfClosing && !voidTags.has(name)) {
                depth++
              }
              j++
              break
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

export function duplicateElement(text: string, layer: Pick<Layer, 'tag' | 'from' | 'to'>): string | undefined {
  if (!canEditStructure(layer)) return undefined
  const span = findElementSpan(text, layer)
  if (!span) return undefined
  const lineStart = text.lastIndexOf('\n', span.start - 1) + 1
  const beforeOnLine = text.slice(lineStart, span.start)
  const indent = /^\s*$/.test(beforeOnLine) ? beforeOnLine : ''
  const snippet = text.slice(span.start, span.end)
  const sep = /^\s*$/.test(beforeOnLine) ? '\n' + indent : ''
  return text.slice(0, span.end) + sep + snippet + text.slice(span.end)
}

export function deleteElement(text: string, layer: Pick<Layer, 'tag' | 'from' | 'to'>): string | undefined {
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
