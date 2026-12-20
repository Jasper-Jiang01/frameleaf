import type { Project } from './project'
import type { Layer } from './render'
import type { Patch, Property } from './styleSource'

const breakpoints: Record<string, string> = {
  sm: '(min-width: 640px)',
  md: '(min-width: 768px)',
  lg: '(min-width: 1024px)',
  xl: '(min-width: 1280px)',
  '2xl': '(min-width: 1536px)'
}

const radiusScale: Record<string, string> = {
  'rounded-none': '0px',
  'rounded-xs': '2px',
  'rounded-sm': '4px',
  rounded: '4px',
  'rounded-md': '6px',
  'rounded-lg': '8px',
  'rounded-xl': '12px',
  'rounded-2xl': '16px',
  'rounded-3xl': '24px',
  'rounded-full': '9999px'
}
const radiusToToken: Record<string, string> = {
  '0px': 'rounded-none',
  '0': 'rounded-none',
  '2px': 'rounded-xs',
  '4px': 'rounded-sm',
  '6px': 'rounded-md',
  '8px': 'rounded-lg',
  '12px': 'rounded-xl',
  '16px': 'rounded-2xl',
  '24px': 'rounded-3xl',
  '9999px': 'rounded-full'
}

const textSizeScale: Record<string, [string, string]> = {
  'text-xs': ['12px', '16px'],
  'text-sm': ['14px', '20px'],
  'text-base': ['16px', '24px'],
  'text-lg': ['18px', '28px'],
  'text-xl': ['20px', '28px'],
  'text-2xl': ['24px', '32px'],
  'text-3xl': ['30px', '36px'],
  'text-4xl': ['36px', '40px']
}
const textSizeToToken: Record<string, string> = {
  '12px': 'text-xs',
  '14px': 'text-sm',
  '16px': 'text-base',
  '18px': 'text-lg',
  '20px': 'text-xl',
  '24px': 'text-2xl',
  '30px': 'text-3xl',
  '36px': 'text-4xl'
}

const weightScale: Record<string, string> = {
  'font-thin': '100',
  'font-extralight': '200',
  'font-light': '300',
  'font-normal': '400',
  'font-medium': '500',
  'font-semibold': '600',
  'font-bold': '700',
  'font-extrabold': '800',
  'font-black': '900'
}
const weightToToken: Record<string, string> = Object.fromEntries(
  Object.entries(weightScale).map(([k, v]) => [v, k])
)

const displayMap: Record<string, string> = {
  block: 'block',
  'inline-block': 'inline-block',
  inline: 'inline',
  flex: 'flex',
  'inline-flex': 'inline-flex',
  grid: 'grid',
  'inline-grid': 'inline-grid',
  hidden: 'none'
}
const displayToToken: Record<string, string> = Object.fromEntries(
  Object.entries(displayMap).map(([k, v]) => [v, k])
)

const flexDirMap: Record<string, string> = {
  'flex-row': 'row',
  'flex-row-reverse': 'row-reverse',
  'flex-col': 'column',
  'flex-col-reverse': 'column-reverse'
}
const flexDirToToken: Record<string, string> = Object.fromEntries(
  Object.entries(flexDirMap).map(([k, v]) => [v, k])
)

const justifyMap: Record<string, string> = {
  'justify-start': 'flex-start',
  'justify-end': 'flex-end',
  'justify-center': 'center',
  'justify-between': 'space-between',
  'justify-around': 'space-around',
  'justify-evenly': 'space-evenly'
}
const justifyToToken: Record<string, string> = Object.fromEntries(
  Object.entries(justifyMap).map(([k, v]) => [v, k])
)

const alignMap: Record<string, string> = {
  'items-start': 'flex-start',
  'items-end': 'flex-end',
  'items-center': 'center',
  'items-baseline': 'baseline',
  'items-stretch': 'stretch'
}
const alignToToken: Record<string, string> = Object.fromEntries(
  Object.entries(alignMap).map(([k, v]) => [v, k])
)

const textAlignMap: Record<string, string> = {
  'text-left': 'left',
  'text-center': 'center',
  'text-right': 'right',
  'text-justify': 'justify'
}
const textAlignToToken: Record<string, string> = Object.fromEntries(
  Object.entries(textAlignMap).map(([k, v]) => [v, k])
)

const positionMap: Record<string, string> = {
  static: 'static',
  relative: 'relative',
  absolute: 'absolute',
  fixed: 'fixed',
  sticky: 'sticky'
}

const colorPalette: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
  transparent: 'transparent',
  'slate-50': '#f8fafc',
  'slate-100': '#f1f5f9',
  'slate-200': '#e2e8f0',
  'slate-500': '#64748b',
  'slate-600': '#475569',
  'slate-700': '#334155',
  'slate-800': '#1e293b',
  'slate-900': '#0f172a',
  'gray-50': '#f9fafb',
  'gray-100': '#f3f4f6',
  'gray-200': '#e5e7eb',
  'gray-500': '#6b7280',
  'gray-600': '#4b5563',
  'gray-700': '#374151',
  'gray-900': '#111827',
  'emerald-50': '#ecfdf5',
  'emerald-600': '#059669',
  'emerald-700': '#047857',
  'emerald-800': '#065f46',
  'teal-600': '#0d9488',
  'teal-700': '#0f766e',
  'indigo-500': '#6366f1',
  'indigo-600': '#4f46e5',
  'blue-600': '#2563eb',
  'rose-600': '#e11d48'
}

const shadowMap: Record<string, string> = {
  'shadow-sm': '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  shadow: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  'shadow-md': '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  'shadow-lg': '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  'shadow-xl': '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
  'shadow-none': 'none'
}

function spacingToPx(token: string): string | undefined {
  if (token === 'px') return '1px'
  if (token === 'auto') return 'auto'
  if (token === 'full') return '100%'
  if (token === 'screen') return '100vh'
  if (token === 'fit') return 'fit-content'
  if (/^\d+(?:\.5)?$/.test(token)) return Number(token) * 4 + 'px'
  const arb = token.match(/^\[([^\]]+)\]$/)
  if (arb) return arb[1].replaceAll('_', ' ')
  return undefined
}

function pxToSpacing(prefix: string, value: string): string {
  const v = value.trim()
  if (v === 'auto') return prefix + '-auto'
  if (v === '100%') return prefix + '-full'
  if (v === '1px') return prefix + '-px'
  const px = v.match(/^(\d+(?:\.\d+)?)px$/)
  if (px) {
    const n = Number(px[1])
    if (n === 0) return prefix + '-0'
    if (n % 4 === 0 && n <= 384) return prefix + '-' + n / 4
    if (n % 2 === 0 && n <= 14) return prefix + '-' + n / 4
  }
  return prefix + '-[' + v.replaceAll(' ', '_') + ']'
}

function colorToken(prefix: 'bg' | 'text', value: string): string {
  const v = value.trim().toLowerCase()
  if (v === '#ffffff' || v === '#fff' || v === 'white') return prefix + '-white'
  if (v === '#000000' || v === '#000' || v === 'black') return prefix + '-black'
  if (v === 'transparent') return prefix + '-transparent'
  for (const [name, hex] of Object.entries(colorPalette)) {
    if (hex === v) return prefix + '-' + name
  }
  return prefix + '-[' + value.trim().replaceAll(' ', '_') + ']'
}

function resolveColor(raw: string): string | undefined {
  if (Object.hasOwn(colorPalette, raw)) return colorPalette[raw]
  const arb = raw.match(/^\[([^\]]+)\]$/)
  if (arb) return arb[1].replaceAll('_', ' ')
  return undefined
}

// Detect whether a project uses Tailwind CSS.
export function hasTailwind(project: Project): boolean {
  for (const file of project.sources) {
    if (file.path.endsWith('package.json') && /"tailwindcss"/.test(file.text)) return true
    if (
      /\.css$/i.test(file.path) &&
      /@import\s+["']tailwindcss["']|@tailwind\s+utilities/i.test(file.text)
    )
      return true
  }
  return false
}

const twColorFamily =
  /^(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\/\d+)?$/

// Match whether a base (non-variant) Tailwind token controls a given CSS property.
function matchesProperty(token: string, prop: Property): boolean {
  if (token.includes(':')) return false
  switch (prop) {
    case 'border-radius':
      return Object.hasOwn(radiusScale, token) || /^rounded-\[.+\]$/.test(token)
    case 'padding':
      return /^p[xytrbl]?-(?:\d+(?:\.5)?|px|\[.+\])$/.test(token)
    case 'margin':
      return /^m[xytrbl]?-(?:\d+(?:\.5)?|px|auto|\[.+\])$/.test(token)
    case 'gap':
      return /^gap-(?:\d+(?:\.5)?|px|\[.+\])$/.test(token)
    case 'width':
      return /^w-(?:\d+(?:\.5)?|px|full|auto|fit|screen|\d+\/\d+|\[.+\])$/.test(token)
    case 'height':
      return /^h-(?:\d+(?:\.5)?|px|full|auto|fit|screen|\d+\/\d+|\[.+\])$/.test(token)
    case 'font-size':
      return Object.hasOwn(textSizeScale, token) || /^text-\[(?:\d|\.).+\]$/.test(token)
    case 'font-weight':
      return Object.hasOwn(weightScale, token) || /^font-\[\d+\]$/.test(token)
    case 'text-align':
      return Object.hasOwn(textAlignMap, token)
    case 'background-color': {
      if (!token.startsWith('bg-')) return false
      const rest = token.slice(3)
      return (
        Object.hasOwn(colorPalette, rest) ||
        twColorFamily.test(rest) ||
        /^\[(?:#|rgb|hsl|oklch)/.test(rest)
      )
    }
    case 'color': {
      if (!token.startsWith('text-') || Object.hasOwn(textSizeScale, token) || Object.hasOwn(textAlignMap, token))
        return false
      const rest = token.slice(5)
      return (
        Object.hasOwn(colorPalette, rest) ||
        twColorFamily.test(rest) ||
        /^\[(?:#|rgb|hsl|oklch)/.test(rest)
      )
    }
    case 'opacity':
      return /^opacity-(?:\d+|\[.+\])$/.test(token)
    case 'display':
      return Object.hasOwn(displayMap, token)
    case 'flex-direction':
      return Object.hasOwn(flexDirMap, token)
    case 'justify-content':
      return Object.hasOwn(justifyMap, token)
    case 'align-items':
      return Object.hasOwn(alignMap, token)
    case 'position':
      return Object.hasOwn(positionMap, token)
    default:
      return false
  }
}

export function toTailwindToken(prop: Property, value: string): string | undefined {
  const v = value.trim()
  switch (prop) {
    case 'border-radius':
      return radiusToToken[v] ?? 'rounded-[' + v.replaceAll(' ', '_') + ']'
    case 'padding':
      return pxToSpacing('p', v)
    case 'margin':
      return pxToSpacing('m', v)
    case 'gap':
      return pxToSpacing('gap', v)
    case 'width':
      return pxToSpacing('w', v)
    case 'height':
      return pxToSpacing('h', v)
    case 'font-size':
      return textSizeToToken[v] ?? 'text-[' + v.replaceAll(' ', '_') + ']'
    case 'font-weight':
      return weightToToken[v] ?? 'font-[' + v + ']'
    case 'text-align':
      return textAlignToToken[v]
    case 'background-color':
      return colorToken('bg', v)
    case 'color':
      return colorToken('text', v)
    case 'opacity': {
      const n = v.endsWith('%') ? parseFloat(v) : Math.round(parseFloat(v) * 100)
      if (!Number.isNaN(n) && n % 5 === 0 && n >= 0 && n <= 100) return 'opacity-' + n
      return 'opacity-[' + v + ']'
    }
    case 'display':
      return displayToToken[v]
    case 'flex-direction':
      return flexDirToToken[v]
    case 'justify-content':
      return justifyToToken[v]
    case 'align-items':
      return alignToToken[v]
    case 'position':
      return Object.hasOwn(positionMap, v) ? v : undefined
    default:
      return undefined
  }
}

export const tailwindProperties = new Set<Property>([
  'border-radius',
  'padding',
  'margin',
  'gap',
  'width',
  'height',
  'font-size',
  'font-weight',
  'text-align',
  'background-color',
  'color',
  'opacity',
  'display',
  'flex-direction',
  'justify-content',
  'align-items',
  'position'
])

// Replace only the conflicting Tailwind utility class in-place, preserving all other
// classes, order, and surrounding attributes verbatim.
export function tailwindPatch(
  project: Project,
  layer: Layer,
  prop: Property,
  value: string
): Patch | undefined {
  if (!layer.classAttr) return undefined
  const nextToken = toTailwindToken(prop, value)
  if (!nextToken) return undefined
  const path = layer.path ?? project.entry
  const tokens = layer.classAttr.value.trim() ? layer.classAttr.value.trim().split(/\s+/) : []
  let replaced = false
  const updated: string[] = []
  for (const tok of tokens) {
    if (matchesProperty(tok, prop)) {
      if (!replaced) {
        updated.push(nextToken)
        replaced = true
      }
    } else {
      updated.push(tok)
    }
  }
  if (!replaced) updated.push(nextToken)
  const attrName = layer.classAttr.attr
  return {
    path,
    from: layer.classAttr.from,
    to: layer.classAttr.to,
    insert: `${attrName}="${updated.join(' ')}"`
  }
}

function escapeClass(name: string) {
  return name.replace(/([^a-zA-Z0-9_-])/g, '\\$1')
}

function utilityDecls(base: string): string | undefined {
  if (Object.hasOwn(radiusScale, base)) return `border-radius: ${radiusScale[base]}`
  if (/^rounded-\[([^\]]+)\]$/.test(base))
    return `border-radius: ${base.slice(9, -1).replaceAll('_', ' ')}`
  if (Object.hasOwn(textSizeScale, base)) {
    const [fs, lh] = textSizeScale[base]
    return `font-size: ${fs}; line-height: ${lh}`
  }
  if (/^text-\[(\d[^\]]*)\]$/.test(base)) return `font-size: ${base.slice(6, -1)}`
  if (Object.hasOwn(weightScale, base)) return `font-weight: ${weightScale[base]}`
  if (/^font-\[(\d+)\]$/.test(base)) return `font-weight: ${base.slice(6, -1)}`
  if (Object.hasOwn(displayMap, base)) return `display: ${displayMap[base]}`
  if (Object.hasOwn(flexDirMap, base)) return `flex-direction: ${flexDirMap[base]}`
  if (Object.hasOwn(justifyMap, base)) return `justify-content: ${justifyMap[base]}`
  if (Object.hasOwn(alignMap, base)) return `align-items: ${alignMap[base]}`
  if (Object.hasOwn(textAlignMap, base)) return `text-align: ${textAlignMap[base]}`
  if (Object.hasOwn(positionMap, base)) return `position: ${positionMap[base]}`
  if (Object.hasOwn(shadowMap, base)) return `box-shadow: ${shadowMap[base]}`
  if (base === 'cursor-pointer') return 'cursor: pointer'
  if (base === 'border-0') return 'border-width: 0px'
  if (base === 'border') return 'border-width: 1px; border-style: solid'
  if (base === 'mx-auto') return 'margin-left: auto; margin-right: auto'
  if (base === 'tracking-wider') return 'letter-spacing: 0.05em'
  if (base === 'tracking-widest') return 'letter-spacing: 0.1em'
  if (base === 'leading-tight') return 'line-height: 1.25'
  if (base === 'leading-snug') return 'line-height: 1.375'
  if (base === 'leading-normal') return 'line-height: 1.5'
  const gridCols = base.match(/^grid-cols-(\d+)$/)
  if (gridCols) return `grid-template-columns: repeat(${gridCols[1]}, minmax(0, 1fr))`
  const maxW = base.match(/^max-w-\[([^\]]+)\]$/)
  if (maxW) return `max-width: ${maxW[1]}`
  if (base === 'max-w-4xl') return 'max-width: 56rem'
  if (base === 'max-w-5xl') return 'max-width: 64rem'
  const op = base.match(/^opacity-(\d+)$/)
  if (op) return `opacity: ${Number(op[1]) / 100}`
  const opArb = base.match(/^opacity-\[([^\]]+)\]$/)
  if (opArb) return `opacity: ${opArb[1]}`

  const spacing = base.match(/^(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|w|h)-(.+)$/)
  if (spacing) {
    const [, kind, rest] = spacing
    const val = spacingToPx(rest)
    if (val) {
      if (kind === 'p') return `padding: ${val}`
      if (kind === 'px') return `padding-left: ${val}; padding-right: ${val}`
      if (kind === 'py') return `padding-top: ${val}; padding-bottom: ${val}`
      if (kind === 'pt') return `padding-top: ${val}`
      if (kind === 'pr') return `padding-right: ${val}`
      if (kind === 'pb') return `padding-bottom: ${val}`
      if (kind === 'pl') return `padding-left: ${val}`
      if (kind === 'm') return `margin: ${val}`
      if (kind === 'mx') return `margin-left: ${val}; margin-right: ${val}`
      if (kind === 'my') return `margin-top: ${val}; margin-bottom: ${val}`
      if (kind === 'mt') return `margin-top: ${val}`
      if (kind === 'mr') return `margin-right: ${val}`
      if (kind === 'mb') return `margin-bottom: ${val}`
      if (kind === 'ml') return `margin-left: ${val}`
      if (kind === 'gap') return `gap: ${val}`
      if (kind === 'w') return `width: ${val}`
      if (kind === 'h') return `height: ${val}`
    }
  }
  if (base.startsWith('bg-')) {
    const color = resolveColor(base.slice(3))
    if (color) return `background-color: ${color}`
  }
  if (base.startsWith('text-')) {
    const color = resolveColor(base.slice(5))
    if (color) return `color: ${color}`
  }
  if (base.startsWith('border-')) {
    const color = resolveColor(base.slice(7))
    if (color) return `border-color: ${color}`
  }
  return undefined
}

// Synthesize zero-network preview CSS for Tailwind utility classes found in project files.
export function tailwindPreviewCss(project: Project): string {
  if (!hasTailwind(project)) return ''
  const seen = new Set<string>()
  const baseRules: string[] = [
    '*,::before,::after{box-sizing:border-box}',
    'body{margin:0;font-family:system-ui,-apple-system,sans-serif}'
  ]
  const mediaRules: Record<string, string[]> = {}
  const tokenRe = /(?:class|className)\s*=\s*["']([^"']+)["']/g
  for (const file of project.sources) {
    if (!/\.(html?|vue|[cm]?[jt]sx)$/i.test(file.path)) continue
    for (const match of file.text.matchAll(tokenRe)) {
      for (const raw of match[1].trim().split(/\s+/)) {
        if (!raw || seen.has(raw)) continue
        seen.add(raw)
        const parts = raw.split(':')
        const base = parts.pop()!
        const decls = utilityDecls(base)
        if (!decls) continue
        let pseudo = ''
        let media = ''
        for (const variant of parts) {
          if (Object.hasOwn(breakpoints, variant)) media = breakpoints[variant]
          else if (variant === 'hover' || variant === 'focus' || variant === 'active')
            pseudo += ':' + variant
        }
        const rule = `.${escapeClass(raw)}${pseudo}{${decls}}`
        if (media) (mediaRules[media] ??= []).push(rule)
        else baseRules.push(rule)
      }
    }
  }
  for (const [query, list] of Object.entries(mediaRules)) {
    baseRules.push(`@media ${query}{${list.join('')}}`)
  }
  return baseRules.join('\n')
}
