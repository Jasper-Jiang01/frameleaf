import { parse } from 'sucrase/dist/esm/parser/index.js'
import { TokenType } from 'sucrase/dist/esm/parser/tokenizer/types.js'
import type { TemplateTarget } from './vueComponent'
import { cssToJsxStyle, parseJsxStyle, patchJsxStyleAttr } from './jsxStyle'

export { cssToJsxStyle, parseJsxStyle, patchJsxStyleAttr }

function lineOf(text: string, offset: number) {
  let line = 1
  for (let i = 0; i < offset; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

const classHelperNames = new Set(['cn', 'clsx', 'twMerge', 'cx', 'classNames', 'classnames'])

function extractStaticClassHelper(
  text: string,
  tokens: ReturnType<typeof parse>['tokens'],
  startIdx: number,
  endIdx: number
): { classAttr: NonNullable<TemplateTarget['classAttr']>; hasDynamicArgs: boolean } | undefined {
  if (endIdx <= startIdx) return undefined

  // Case A: className={"..."} or className={'...'}
  if (endIdx - startIdx === 1 && tokens[startIdx]?.type === TokenType.string) {
    const tok = tokens[startIdx]
    const quote = text[tok.start]
    if (quote !== '"' && quote !== "'") return undefined
    const rawVal = text.slice(tok.start + 1, tok.end - 1)
    if (rawVal.includes('\\')) return undefined
    return {
      classAttr: {
        from: tok.start,
        to: tok.end,
        value: rawVal,
        attr: 'className',
        literalOnly: true,
        quote
      },
      hasDynamicArgs: false
    }
  }

  // Case B: className={cn("base", cond && "extra")}
  const nameTok = tokens[startIdx]
  const openTok = tokens[startIdx + 1]
  const closeTok = tokens[endIdx - 1]
  if (
    nameTok?.type !== TokenType.name ||
    openTok?.type !== TokenType.parenL ||
    closeTok?.type !== TokenType.parenR
  ) {
    return undefined
  }
  const helper = text.slice(nameTok.start, nameTok.end)
  if (!classHelperNames.has(helper)) return undefined

  // Split top-level arguments inside helper(...) while verifying parens match cleanly.
  const args: [number, number][] = []
  let depth = 0
  let argStart = startIdx + 2
  for (let i = startIdx + 2; i < endIdx - 1; i++) {
    const t = tokens[i].type
    if (t === TokenType.parenL || t === TokenType.braceL || t === TokenType.bracketL) {
      depth++
    } else if (t === TokenType.parenR || t === TokenType.braceR || t === TokenType.bracketR) {
      depth--
      if (depth < 0) return undefined
    } else if (t === TokenType.comma && depth === 0) {
      if (i > argStart) args.push([argStart, i])
      argStart = i + 1
    }
  }
  if (depth !== 0) return undefined
  if (endIdx - 1 > argStart) args.push([argStart, endIdx - 1])

  // Find the first standalone string-literal top-level argument (never cond && "foo" or ternary).
  const firstLiteral = args.find(
    ([a, b]) => b - a === 1 && tokens[a]?.type === TokenType.string
  )
  if (!firstLiteral) return undefined
  const strTok = tokens[firstLiteral[0]]
  const quote = text[strTok.start]
  if (quote !== '"' && quote !== "'") return undefined
  const rawVal = text.slice(strTok.start + 1, strTok.end - 1)
  if (rawVal.includes('\\')) return undefined

  return {
    classAttr: {
      from: strTok.start,
      to: strTok.end,
      value: rawVal,
      attr: 'className',
      literalOnly: true,
      quote,
      helper
    },
    hasDynamicArgs: args.length > 1
  }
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
              const extracted = extractStaticClassHelper(text, tokens, j + 3, k - 1)
              if (extracted) {
                classAttr = extracted.classAttr
                classBound = extracted.hasDynamicArgs
              } else {
                classBound = true
              }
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
