import type { Project } from './project'
import type { Property } from './styleSource'

export interface DesignToken {
  name: string
  value: string
  ref: string
  isColor?: boolean
}

export interface DesignTokens {
  colors: DesignToken[]
  radius: DesignToken[]
  spacing: DesignToken[]
  fontSize: DesignToken[]
}

const colorValueRe = /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|oklch\(|oklab\(|lch\(|lab\(|color-mix\()/i
const colorNameRe =
  /(color|bg|background|fg|foreground|surface|primary|secondary|accent|muted|border|ring|brand|danger|destructive|success|warning|text)/i
const radiusNameRe = /radius/i
const spacingNameRe = /(space|spacing|gap|pad|gutter)/i
const fontSizeNameRe = /(font-size|text-size|text-(xs|sm|base|md|lg|xl|\d))/i

export function extractDesignTokens(project: Project): DesignTokens {
  const seen = new Set<string>()
  const colors: DesignToken[] = []
  const radius: DesignToken[] = []
  const spacing: DesignToken[] = []
  const fontSize: DesignToken[] = []

  const varRe = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}\n]+);/g

  for (const file of project.sources) {
    if (!/\.(css|vue|html?)$/i.test(file.path)) continue
    for (const match of file.text.matchAll(varRe)) {
      const name = match[1].trim()
      const value = match[2].trim()
      if (!name || !value || name.startsWith('--fl-') || seen.has(name)) continue
      seen.add(name)
      const ref = `var(${name})`
      if (radiusNameRe.test(name)) {
        if (radius.length < 10) radius.push({ name, value, ref })
      } else if (fontSizeNameRe.test(name)) {
        if (fontSize.length < 10) fontSize.push({ name, value, ref })
      } else if (spacingNameRe.test(name)) {
        if (spacing.length < 10) spacing.push({ name, value, ref })
      } else if (colorValueRe.test(value) || colorNameRe.test(name)) {
        if (colors.length < 16) colors.push({ name, value, ref, isColor: true })
      }
    }
  }

  return { colors, radius, spacing, fontSize }
}

export function tokensForProperty(tokens: DesignTokens | undefined, prop: Property): DesignToken[] {
  if (!tokens) return []
  if (prop === 'background-color' || prop === 'color') return tokens.colors
  if (prop === 'border-radius') return tokens.radius
  if (prop === 'padding' || prop === 'margin' || prop === 'gap') return tokens.spacing
  if (prop === 'font-size') return tokens.fontSize
  return []
}
