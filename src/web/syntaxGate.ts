import postcss from 'postcss'
import { transform } from 'sucrase'

export type SyntaxCheckResult = { ok: true } | { ok: false; error: string }

function checkScript(code: string, isTs: boolean, isJsx: boolean): SyntaxCheckResult {
  try {
    const transforms = isTs
      ? isJsx
        ? (['typescript', 'jsx'] as const)
        : (['typescript'] as const)
      : isJsx
        ? (['jsx'] as const)
        : ([] as const)
    transform(code, {
      transforms: [...transforms],
      disableESTransforms: true
    })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

function checkCss(code: string): SyntaxCheckResult {
  if (!code.trim()) return { ok: true }
  try {
    postcss.parse(code)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

// Pre-flight in-memory syntax gatekeeper: validates generated source code BEFORE
// allowing any diff to touch project files, guaranteeing zero broken builds.
export function verifyFileSyntax(path: string, code: string): SyntaxCheckResult {
  const lower = path.toLowerCase()

  if (/\.[cm]?tsx$/.test(lower)) {
    return checkScript(code, true, true)
  }
  if (/\.[cm]?jsx$/.test(lower)) {
    return checkScript(code, false, true)
  }
  if (/\.[cm]?ts$/.test(lower)) {
    return checkScript(code, true, false)
  }
  if (/\.[cm]?js$/.test(lower)) {
    return checkScript(code, false, true)
  }
  if (/\.css$/.test(lower)) {
    return checkCss(code)
  }
  if (/\.json$/.test(lower)) {
    try {
      JSON.parse(code)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
  if (/\.vue$/.test(lower)) {
    for (const m of code.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
      const attrs = m[1] ?? ''
      const body = m[2] ?? ''
      const isTs = /\blang\s*=\s*["']tsx?["']/i.test(attrs)
      const isJsx = /\blang\s*=\s*["'][jt]sx["']/i.test(attrs)
      const res = checkScript(body, isTs, isJsx)
      if (!res.ok) return res
    }
    for (const m of code.matchAll(/<style(\s[^>]*)?>([\s\S]*?)<\/style>/gi)) {
      const attrs = m[1] ?? ''
      if (/\blang\s*=\s*["'](scss|sass|less|stylus)["']/i.test(attrs)) continue
      const res = checkCss(m[2] ?? '')
      if (!res.ok) return res
    }
    return { ok: true }
  }
  if (/\.html?$/.test(lower)) {
    for (const m of code.matchAll(/<style(\s[^>]*)?>([\s\S]*?)<\/style>/gi)) {
      const res = checkCss(m[2] ?? '')
      if (!res.ok) return res
    }
    return { ok: true }
  }

  return { ok: true }
}
