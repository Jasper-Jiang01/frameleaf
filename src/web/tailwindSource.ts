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

const shadeSteps = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']
const twPaletteRows: Record<string, string[]> = {
  slate: [
    '#f8fafc',
    '#f1f5f9',
    '#e2e8f0',
    '#cbd5e1',
    '#94a3b8',
    '#64748b',
    '#475569',
    '#334155',
    '#1e293b',
    '#0f172a',
    '#020617'
  ],
  gray: [
    '#f9fafb',
    '#f3f4f6',
    '#e5e7eb',
    '#d1d5db',
    '#9ca3af',
    '#6b7280',
    '#4b5563',
    '#374151',
    '#1f2937',
    '#111827',
    '#030712'
  ],
  zinc: [
    '#fafafa',
    '#f4f4f5',
    '#e4e4e7',
    '#d4d4d8',
    '#a1a1aa',
    '#71717a',
    '#52525b',
    '#3f3f46',
    '#27272a',
    '#18181b',
    '#09090b'
  ],
  neutral: [
    '#fafafa',
    '#f5f5f5',
    '#e5e5e5',
    '#d4d4d4',
    '#a3a3a3',
    '#737373',
    '#525252',
    '#404040',
    '#262626',
    '#171717',
    '#0a0a0a'
  ],
  stone: [
    '#fafaf9',
    '#f5f5f4',
    '#e7e5e4',
    '#d6d3d1',
    '#a8a29e',
    '#78716c',
    '#57534e',
    '#44403c',
    '#292524',
    '#1c1917',
    '#0c0a09'
  ],
  red: [
    '#fef2f2',
    '#fee2e2',
    '#fecaca',
    '#fca5a5',
    '#f87171',
    '#ef4444',
    '#dc2626',
    '#b91c1c',
    '#991b1b',
    '#7f1d1d',
    '#450a0a'
  ],
  orange: [
    '#fff7ed',
    '#ffedd5',
    '#fed7aa',
    '#fdba74',
    '#fb923c',
    '#f97316',
    '#ea580c',
    '#c2410c',
    '#9a3412',
    '#7c2d12',
    '#431407'
  ],
  amber: [
    '#fffbeb',
    '#fef3c7',
    '#fde68a',
    '#fcd34d',
    '#fbbf24',
    '#f59e0b',
    '#d97706',
    '#b45309',
    '#92400e',
    '#78350f',
    '#451a03'
  ],
  yellow: [
    '#fefce8',
    '#fef9c3',
    '#fef08a',
    '#fde047',
    '#facc15',
    '#eab308',
    '#ca8a04',
    '#a16207',
    '#854d0e',
    '#713f12',
    '#422006'
  ],
  lime: [
    '#f7fee7',
    '#ecfccb',
    '#d9f99d',
    '#bef264',
    '#a3e635',
    '#84cc16',
    '#65a30d',
    '#4d7c0f',
    '#3f6212',
    '#365314',
    '#1a2e05'
  ],
  green: [
    '#f0fdf4',
    '#dcfce7',
    '#bbf7d0',
    '#86efac',
    '#4ade80',
    '#22c55e',
    '#16a34a',
    '#15803d',
    '#166534',
    '#14532d',
    '#052e16'
  ],
  emerald: [
    '#ecfdf5',
    '#d1fae5',
    '#a7f3d0',
    '#6ee7b7',
    '#34d399',
    '#10b981',
    '#059669',
    '#047857',
    '#065f46',
    '#064e3b',
    '#022c22'
  ],
  teal: [
    '#f0fdfa',
    '#ccfbf1',
    '#99f6e4',
    '#5eead4',
    '#2dd4bf',
    '#14b8a6',
    '#0d9488',
    '#0f766e',
    '#115e59',
    '#134e4a',
    '#042f2e'
  ],
  cyan: [
    '#ecfeff',
    '#cffafe',
    '#a5f3fc',
    '#67e8f9',
    '#22d3ee',
    '#06b6d4',
    '#0891b2',
    '#0e7490',
    '#155e75',
    '#164e63',
    '#083344'
  ],
  sky: [
    '#f0f9ff',
    '#e0f2fe',
    '#bae6fd',
    '#7dd3fc',
    '#38bdf8',
    '#0ea5e9',
    '#0284c7',
    '#0369a1',
    '#075985',
    '#0c4a6e',
    '#082f49'
  ],
  blue: [
    '#eff6ff',
    '#dbeafe',
    '#bfdbfe',
    '#93c5fd',
    '#60a5fa',
    '#3b82f6',
    '#2563eb',
    '#1d4ed8',
    '#1e40af',
    '#1e3a8a',
    '#172554'
  ],
  indigo: [
    '#eef2ff',
    '#e0e7ff',
    '#c7d2fe',
    '#a5b4fc',
    '#818cf8',
    '#6366f1',
    '#4f46e5',
    '#4338ca',
    '#3730a3',
    '#312e81',
    '#1e1b4b'
  ],
  violet: [
    '#f5f3ff',
    '#ede9fe',
    '#ddd6fe',
    '#c4b5fd',
    '#a78bfa',
    '#8b5cf6',
    '#7c3aed',
    '#6d28d9',
    '#5b21b6',
    '#4c1d95',
    '#2e1065'
  ],
  purple: [
    '#faf5ff',
    '#f3e8ff',
    '#e9d5ff',
    '#d8b4fe',
    '#c084fc',
    '#a855f7',
    '#9333ea',
    '#7e22ce',
    '#6b21a8',
    '#581c87',
    '#3b0764'
  ],
  fuchsia: [
    '#fdf4ff',
    '#fae8ff',
    '#f5d0fe',
    '#f0abfc',
    '#e879f9',
    '#d946ef',
    '#c026d3',
    '#a21caf',
    '#86198f',
    '#701a75',
    '#4a044e'
  ],
  pink: [
    '#fdf2f8',
    '#fce7f3',
    '#fbcfe8',
    '#f9a8d4',
    '#f472b6',
    '#ec4899',
    '#db2777',
    '#be185d',
    '#9d174d',
    '#831843',
    '#500724'
  ],
  rose: [
    '#fff1f2',
    '#ffe4e6',
    '#fecdd3',
    '#fda4af',
    '#fb7185',
    '#f43f5e',
    '#e11d48',
    '#be123c',
    '#9f1239',
    '#881337',
    '#4c0519'
  ]
}
const colorPalette: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
  transparent: 'transparent',
  current: 'currentColor',
  ...Object.fromEntries(
    Object.entries(twPaletteRows).flatMap(([family, hexes]) =>
      shadeSteps.map((step, idx) => [`${family}-${step}`, hexes[idx]])
    )
  )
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

const arbFontSizeInnerRe =
  /^(?:length:|(?:\d|\.\d)|(?:clamp|calc|min|max)\(|var\(--[^)]*(?:size|font|text|fs)[^)]*\)|(?:xx?-small|small|medium|large|x{1,3}-large|smaller|larger)$)/i
const arbColorInnerRe =
  /^(?:color:|#[0-9a-f]{3,8}$|(?:rgba?|hsla?|oklch|oklab|lch|lab|hwb|color|color-mix)\(|transparent$|currentcolor$|inherit$)/i

function isArbFontSize(bracketed: string): boolean {
  const m = bracketed.match(/^\[([^\]]+)\]$/)
  if (!m) return false
  return arbFontSizeInnerRe.test(m[1]) && !arbColorInnerRe.test(m[1])
}

function resolveColor(raw: string, strictText = false): string | undefined {
  const slashIdx = raw.indexOf('/')
  const baseName = slashIdx > 0 && !raw.startsWith('[') ? raw.slice(0, slashIdx) : raw
  const alphaPart = slashIdx > 0 && !raw.startsWith('[') ? raw.slice(slashIdx + 1) : ''
  if (Object.hasOwn(colorPalette, baseName)) {
    const hex = colorPalette[baseName]
    if (alphaPart && /^\d+$/.test(alphaPart) && /^#[0-9a-f]{6}$/i.test(hex)) {
      const r = parseInt(hex.slice(1, 3), 16)
      const g = parseInt(hex.slice(3, 5), 16)
      const b = parseInt(hex.slice(5, 7), 16)
      return `rgb(${r} ${g} ${b} / ${Number(alphaPart) / 100})`
    }
    return hex
  }
  const arb = raw.match(/^\[([^\]]+)\]$/)
  if (arb) {
    if (strictText && isArbFontSize(raw)) return undefined
    const inner = arb[1].replace(/^color:/i, '')
    return inner.replaceAll('_', ' ')
  }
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
      return (
        Object.hasOwn(textSizeScale, token) ||
        (token.startsWith('text-[') && isArbFontSize(token.slice(5)))
      )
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
      if (
        !token.startsWith('text-') ||
        Object.hasOwn(textSizeScale, token) ||
        Object.hasOwn(textAlignMap, token)
      )
        return false
      const rest = token.slice(5)
      if (isArbFontSize(rest)) return false
      return (
        Object.hasOwn(colorPalette, rest) ||
        twColorFamily.test(rest) ||
        arbColorInnerRe.test(rest.replace(/^\[|\]$/g, ''))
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

const twLengthProps = new Set<Property>([
  'border-radius',
  'padding',
  'margin',
  'gap',
  'width',
  'height',
  'font-size'
])

export function toTailwindToken(prop: Property, value: string): string | undefined {
  let v = value.trim()
  if (twLengthProps.has(prop) && !v.includes('(')) {
    v = v.replace(/(^|\s)(-?(?:\d+\.?\d*|\.\d+))(?=\s|$)/g, '$1$2px')
  }
  if (!v || /[;{}<>"]/.test(v) || v.includes('/*')) return undefined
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

export function extractClassAttrValue(insert: string): string | undefined {
  const m = insert.match(/^(?:(?:className|class)=)?(["'])([\s\S]*)\1$/)
  return m?.[2]
}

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
  const nextClass = updated.join(' ')
  if (layer.classAttr.literalOnly) {
    let quote: '"' | "'" = layer.classAttr.quote ?? '"'
    if (nextClass.includes(quote)) {
      const alt: '"' | "'" = quote === '"' ? "'" : '"'
      if (nextClass.includes(alt)) return undefined
      quote = alt
    }
    return {
      path,
      from: layer.classAttr.from,
      to: layer.classAttr.to,
      insert: `${quote}${nextClass}${quote}`
    }
  }
  const attrName = layer.classAttr.attr
  return {
    path,
    from: layer.classAttr.from,
    to: layer.classAttr.to,
    insert: `${attrName}="${nextClass}"`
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
  if (base.startsWith('text-[') && isArbFontSize(base.slice(5))) {
    const rawFs = base
      .slice(6, -1)
      .replace(/^length:/i, '')
      .replaceAll('_', ' ')
    return `font-size: ${rawFs}`
  }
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
  if (maxW) return `max-width: ${maxW[1].replaceAll('_', ' ')}`
  if (base === 'max-w-4xl') return 'max-width: 56rem'
  if (base === 'max-w-5xl') return 'max-width: 64rem'
  const op = base.match(/^opacity-(\d+)$/)
  if (op) return `opacity: ${Number(op[1]) / 100}`
  const opArb = base.match(/^opacity-\[([^\]]+)\]$/)
  if (opArb) return `opacity: ${opArb[1].replaceAll('_', ' ')}`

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
    const color = resolveColor(base.slice(5), true)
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
  const staticRe = /(?:class|className)\s*=\s*["']([^"']+)["']/g
  const dynamicRe =
    /(?::class|v-bind:class)\s*=\s*["']([^"']+)["']|className\s*=\s*\{([^{}]+(?:\{[^{}]*\}[^{}]*)*)\}/g
  const stringLitRe = /["'`]([^"'`]+)["'`]/g
  const collectTokens = (chunk: string) => {
    for (const raw of chunk.trim().split(/\s+/)) {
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
  for (const file of project.sources) {
    if (!/\.(html?|vue|[cm]?[jt]sx)$/i.test(file.path)) continue
    for (const match of file.text.matchAll(staticRe)) collectTokens(match[1])
    for (const match of file.text.matchAll(dynamicRe)) {
      const expr = match[1] ?? match[2] ?? ''
      for (const lit of expr.matchAll(stringLitRe)) collectTokens(lit[1])
    }
  }
  for (const [query, list] of Object.entries(mediaRules)) {
    baseRules.push(`@media ${query}{${list.join('')}}`)
  }
  return baseRules.join('\n')
}
