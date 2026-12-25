import postcss from 'postcss'

export interface BridgeRulePreview {
  selector: string
  prop: string
  value: string
  important: boolean
}

export interface BridgeCssSource {
  path: string
  text: string
}

export interface BridgeCssTarget {
  tag?: string
  id: string
  className: string
}

// Parse a single selector segment and check if it directly targets the element itself
// (no descendant/child/sibling combinators, no pseudo-classes/elements like :hover / ::before).
function matchesDirectSelector(
  rawSelector: string,
  targetIds: Set<string>,
  targetClasses: Set<string>,
  targetTag: string
): boolean {
  const sel = rawSelector.trim()
  if (!/^(?:[a-z][\w-]*)?(?:[.#][a-z_-][\w-]*)+$/i.test(sel)) return false
  const tagMatch = sel.match(/^([a-zA-Z][\w-]*)/)
  if (tagMatch && targetTag && tagMatch[1].toLowerCase() !== targetTag) return false

  const ids = [...sel.matchAll(/#([A-Za-z_-][\w-]*)/g)].map((m) => m[1])
  const classes = [...sel.matchAll(/\.([A-Za-z_-][\w-]*)/g)].map((m) => m[1])
  if (!ids.length && !classes.length) return false

  for (const id of ids) if (!targetIds.has(id)) return false
  for (const cls of classes) if (!targetClasses.has(cls)) return false
  return true
}

const bridgeLengthProps = new Set([
  'width',
  'height',
  'border-radius',
  'padding',
  'margin',
  'gap',
  'font-size',
  'letter-spacing',
  'top',
  'left'
])

export function normalizeBridgeCssValue(prop: string, rawValue: string): string | undefined {
  const cleanProp = prop.trim().toLowerCase()
  let cleanValue = rawValue.trim()
  if (!/^[a-z-]+$/.test(cleanProp) || !cleanValue) return undefined
  // Strip any explicit trailing `!important` so callers never duplicate `!important !important`.
  cleanValue = cleanValue.replace(/\s*!\s*important\s*$/i, '').trim()
  if (bridgeLengthProps.has(cleanProp) && !cleanValue.includes('(')) {
    cleanValue = cleanValue.replace(/(^|\s)(-?(?:\d+\.?\d*|\.\d+))(?=\s|$)/g, '$1$2px')
  }
  if (
    !cleanValue ||
    /[;{}<>]/.test(cleanValue) ||
    cleanValue.includes('/*') ||
    cleanValue.includes('*/') ||
    /!\s*important/i.test(cleanValue)
  ) {
    return undefined
  }
  if (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    !CSS.supports(cleanProp, cleanValue)
  ) {
    return undefined
  }
  return cleanValue
}

// Pure PostCSS-based rule matcher & minimal in-place patcher for Bridge live CSS edits.
// Zero browser/asset imports so it can be unit-tested directly in Node.
export function patchBridgeCssSources(
  sources: BridgeCssSource[],
  el: BridgeCssTarget,
  prop: string,
  value: string
): { path: string; next: string; before: string; rule: BridgeRulePreview } | undefined {
  const cleanProp = prop.trim().toLowerCase()
  const hadExplicitImportant = /!\s*important\s*$/i.test(value.trim())
  const cleanValue = normalizeBridgeCssValue(cleanProp, value)
  if (!cleanValue) return undefined

  const targetIds = new Set(el.id ? [el.id] : [])
  const targetClasses = new Set(
    el.className.split(/\s+/).filter((c) => /^[A-Za-z_-][\w-]*$/.test(c))
  )
  const targetTag = (el.tag || '').toLowerCase()
  if (!targetIds.size && !targetClasses.size) return undefined

  const candidates: { file: BridgeCssSource; rule: postcss.Rule }[] = []

  for (const file of sources) {
    if (!/\.css$/i.test(file.path)) continue
    let root: postcss.Root
    try {
      root = postcss.parse(file.text, { from: file.path })
    } catch {
      continue
    }
    root.walkRules((rule) => {
      // Skip rules inside @media / @keyframes / @supports so we don't blindly edit conditional contexts.
      if (rule.parent && rule.parent.type !== 'root') return
      const selectors = rule.selectors ?? [rule.selector]
      // Only match when EVERY selector in the group targets this element (avoid mutating shared selector lists)
      // or when a single-selector rule directly matches the element.
      if (
        selectors.length === 1 &&
        matchesDirectSelector(selectors[0], targetIds, targetClasses, targetTag)
      ) {
        candidates.push({ file, rule })
      }
    })
  }

  // Require a single unambiguous rule match.
  if (candidates.length !== 1) return undefined
  const { file, rule } = candidates[0]
  const startOff = rule.source?.start?.offset
  const endOff = rule.source?.end?.offset
  if (startOff === undefined || endOff === undefined) return undefined

  const ruleText = file.text.slice(startOff, endOff + 1)
  const openBrace = ruleText.indexOf('{')
  const closeBrace = ruleText.lastIndexOf('}')
  if (openBrace < 0 || closeBrace <= openBrace) return undefined

  // Check if property already exists in this rule.
  let existing: postcss.Declaration | undefined
  rule.walkDecls((decl) => {
    if (decl.parent === rule && decl.prop.toLowerCase() === cleanProp) existing = decl
  })

  const preview = {
    selector: rule.selector.trim(),
    prop: cleanProp,
    value: cleanValue,
    important: !!existing?.important || hadExplicitImportant
  }
  if (
    existing &&
    existing.source?.start?.offset !== undefined &&
    existing.source?.end?.offset !== undefined
  ) {
    const dStart = existing.source.start.offset
    const dEnd = existing.source.end.offset
    const declSlice = file.text.slice(dStart, dEnd + 1)
    const colon = declSlice.indexOf(':')
    if (colon < 0) return undefined
    const hasSemi = declSlice.trimEnd().endsWith(';')
    const trailingWs = declSlice.match(/\s*$/)?.[0] ?? ''
    const important = existing.important || hadExplicitImportant ? ' !important' : ''
    const replacement = `${declSlice.slice(0, colon + 1)} ${cleanValue}${important}${hasSemi ? ';' : ''}${trailingWs}`
    const next = file.text.slice(0, dStart) + replacement + file.text.slice(dEnd + 1)
    return { path: file.path, next, rule: preview, before: existing.value }
  }

  const bodyStart = startOff + openBrace + 1
  const bodyEnd = startOff + closeBrace
  const body = file.text.slice(bodyStart, bodyEnd)
  const trimmed = body.trimEnd()
  const needsSemi = trimmed.length > 0 && !trimmed.endsWith(';')
  const multiline = body.includes('\n')
  const sep = needsSemi ? ';' : ''
  const impSuffix = hadExplicitImportant ? ' !important' : ''
  const nextBody = multiline
    ? `${trimmed}${sep}\n  ${cleanProp}: ${cleanValue}${impSuffix};\n`
    : `${trimmed}${sep}${trimmed ? ' ' : ''}${cleanProp}: ${cleanValue}${impSuffix};`
  const next = file.text.slice(0, bodyStart) + nextBody + file.text.slice(bodyEnd)
  return { path: file.path, next, rule: preview, before: '' }
}
