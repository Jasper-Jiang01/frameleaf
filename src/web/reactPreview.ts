import { transform } from 'sucrase'
import { parse, init } from 'es-module-lexer/js'
import { reactBundle } from 'virtual:react-runtime'
import previewLayers from './previewLayers.js?raw'
import { instrumentJsx } from './reactComponent'
import type { TemplateTarget } from './vueComponent'
import type { PreviewDeps } from './vuePreview'
import { styleIndex } from './styleSource'
import { tailwindPreviewCss } from './tailwindSource'
import { isReact, type Project } from './project'

const moduleUrl = (code: string) => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)

const reactShim = `import { React } from 'fl/react-bundle'
export default React
export const { Children, Component, Fragment, Profiler, PureComponent, StrictMode, Suspense, act, cache, cloneElement, createContext, createElement, createRef, forwardRef, isValidElement, lazy, memo, startTransition, use, useActionState, useCallback, useContext, useDebugValue, useDeferredValue, useEffect, useId, useImperativeHandle, useInsertionEffect, useLayoutEffect, useMemo, useOptimistic, useReducer, useRef, useState, useSyncExternalStore, useTransition, version } = React`
const jsxShim = `import { jsxRuntime } from 'fl/react-bundle'
export default jsxRuntime
export const { Fragment, jsx, jsxs } = jsxRuntime`
const domShim = `import { ReactDOMClient } from 'fl/react-bundle'
export default ReactDOMClient
export const { createRoot, hydrateRoot } = ReactDOMClient`
const reactDomShim = `import { ReactDOM } from 'fl/react-bundle'
export default ReactDOM
export const { createPortal, flushSync, preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule, requestFormReset, useFormState, useFormStatus, version } = ReactDOM`
const clsxShim = `function toVal(mix) {
  if (typeof mix === 'string' || typeof mix === 'number') return String(mix)
  if (Array.isArray(mix)) return mix.map(toVal).filter(Boolean).join(' ')
  if (mix && typeof mix === 'object') return Object.keys(mix).filter((k) => mix[k]).join(' ')
  return ''
}
export function clsx(...inputs) { return inputs.map(toVal).filter(Boolean).join(' ') }
export default clsx`
const twMergeShim = `import { clsx } from 'clsx'
export function twMerge(...inputs) { return clsx(...inputs) }
export function twJoin(...inputs) { return clsx(...inputs) }
export function extendTailwindMerge() { return twMerge }
export default twMerge`
const cvaShim = `import { clsx } from 'clsx'
export const cx = clsx
export function cva(base, config) {
  return (props = {}) => {
    const out = [base]
    const variants = config?.variants || {}
    const defaults = config?.defaultVariants || {}
    for (const key of Object.keys(variants)) {
      const val = props[key] !== undefined ? props[key] : defaults[key]
      if (val != null) out.push(variants[key][String(val)])
    }
    for (const cv of config?.compoundVariants || []) {
      const { class: cls, className, ...conds } = cv
      const match = Object.keys(conds).every((k) => {
        const expected = conds[k]
        const actual = props[k] !== undefined ? props[k] : defaults[k]
        return Array.isArray(expected) ? expected.includes(actual) : actual === expected
      })
      if (match) out.push(cls, className)
    }
    out.push(props.class, props.className)
    return clsx(out)
  }
}`

function lucideFallbackModule(project: Project): string {
  const names = new Set<string>()
  const re = /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"]lucide-react['"]/g
  for (const f of project.sources) {
    if (!/\.[cm]?[jt]sx?$/i.test(f.path)) continue
    for (const m of f.text.matchAll(re)) {
      for (const raw of m[1].split(',')) {
        const cleaned = raw.trim().replace(/^type\s+/, '')
        if (!cleaned) continue
        const exported = cleaned.split(/\s+as\s+/)[0].trim()
        if (/^[A-Za-z_$][\w$]*$/.test(exported)) names.add(exported)
      }
    }
  }
  const base = `import React from 'react'
function mk(name) {
  const Icon = React.forwardRef(({ size = 20, color = 'currentColor', strokeWidth = 2, className = '', style, ...rest }, ref) =>
    React.createElement('svg', {
      ref, xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24',
      fill: 'none', stroke: color, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round',
      className: ('lucide lucide-' + name.toLowerCase() + ' ' + className).trim(),
      'data-fl-icon': name, style, ...rest
    }, React.createElement('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }))
  )
  Icon.displayName = name
  return Icon
}
export const createLucideIcon = (name) => mk(name)
export default new Proxy({}, { get: (_, p) => typeof p === 'string' ? mk(p) : undefined })`
  const exports = [...names]
    .filter((n) => n !== 'createLucideIcon' && n !== 'default')
    .map((n) => `export const ${n} = mk(${JSON.stringify(n)})`)
    .join('\n')
  return base + (exports ? '\n' + exports : '')
}

function barePackageFallback(project: Project, pkg: string): string {
  const names = new Set<string>()
  const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const namedRe = new RegExp(
    `import\\s+(?:type\\s+)?(?:[A-Za-z_$][\\w$]*\\s*,\\s*)?\\{([^}]+)\\}\\s+from\\s+['"]${escaped}['"]`,
    'g'
  )
  const nsRe = new RegExp(
    `import\\s+\\*\\s+as\\s+([A-Za-z_$][\\w$]*)\\s+from\\s+['"]${escaped}['"]`,
    'g'
  )
  for (const f of project.sources) {
    if (!/\.[cm]?[jt]sx?$/i.test(f.path)) continue
    for (const m of f.text.matchAll(namedRe)) {
      for (const raw of m[1].split(',')) {
        const cleaned = raw.trim().replace(/^type\s+/, '')
        if (!cleaned) continue
        const exported = cleaned.split(/\s+as\s+/)[0].trim()
        if (/^[A-Za-z_$][\w$]*$/.test(exported)) names.add(exported)
      }
    }
    for (const m of f.text.matchAll(nsRe)) {
      const alias = m[1]
      const propRe = new RegExp(`\\b${alias}\\.([A-Za-z_$][\\w$]*)`, 'g')
      for (const pm of f.text.matchAll(propRe)) names.add(pm[1])
    }
  }
  const base = `import React from 'react'
const SAFE_PROPS = new Set(['id','className','style','role','title','tabIndex','href','target','rel','src','alt','type','name','value','defaultValue','placeholder','disabled','readOnly','checked','defaultChecked','autoFocus','onClick','onChange','onInput','onFocus','onBlur','onKeyDown','onKeyUp','onSubmit','onPointerDown','onPointerUp','onMouseEnter','onMouseLeave'])
function pickDom(props) {
  const out = {}
  for (const k of Object.keys(props)) {
    if (k === 'children') continue
    if (SAFE_PROPS.has(k) || k.startsWith('data-') || k.startsWith('aria-')) out[k] = props[k]
  }
  return out
}
function inferTag(name) {
  const low = name.toLowerCase()
  if (low.includes('button') || low === 'btn') return 'button'
  if (low.includes('textarea')) return 'textarea'
  if (low.includes('input') || low.includes('field')) return 'input'
  if (low.includes('label')) return 'label'
  if (low.includes('link')) return 'a'
  if (low.includes('image') || low === 'img') return 'img'
  if (low.includes('form')) return 'form'
  if (low.includes('header')) return 'header'
  if (low.includes('footer')) return 'footer'
  if (low.includes('nav')) return 'nav'
  if (low.includes('main')) return 'main'
  if (low.includes('section')) return 'section'
  if (low.includes('span') || low.includes('badge') || low.includes('tag') || low.includes('text')) return 'span'
  return 'div'
}
function mkComp(name, fixedTag) {
  const tag = fixedTag || inferTag(name)
  const Comp = React.forwardRef((props, ref) => {
    const dom = pickDom(props || {})
    if (tag === 'input' || tag === 'img') return React.createElement(tag, { ref, ...dom })
    return React.createElement(tag, { ref, ...dom }, props?.children)
  })
  Comp.displayName = name
  return new Proxy(Comp, {
    get(target, prop, receiver) {
      if (prop in target || typeof prop === 'symbol') return Reflect.get(target, prop, receiver)
      if (typeof prop === 'string' && /^[A-Z]/.test(prop)) return mkComp(name + '.' + prop)
      return undefined
    }
  })
}
function mkProxy(name) {
  const fn = function(...args) {
    if (args.length === 1 && args[0] && typeof args[0] === 'object' && ('children' in args[0] || 'className' in args[0])) {
      return React.createElement(inferTag(name), pickDom(args[0]), args[0].children)
    }
    return proxy
  }
  const proxy = new Proxy(fn, {
    get(target, prop) {
      if (prop === '$$typeof' || prop === 'prototype' || prop === 'then' || typeof prop === 'symbol') return target[prop]
      if (prop === 'displayName') return name
      if (typeof prop === 'string' && /^[a-z][a-z0-9-]*$/.test(prop) && name === 'motion') return mkComp('motion.' + prop, prop)
      if (typeof prop === 'string' && /^[A-Z]/.test(prop)) return mkComp(name + '.' + prop)
      return mkProxy(String(prop))
    }
  })
  return proxy
}
export default mkProxy(${JSON.stringify(pkg)})`
  const exports = [...names]
    .filter((n) => n !== 'default')
    .map((n) =>
      /^[A-Z]/.test(n)
        ? `export const ${n} = mkComp(${JSON.stringify(n)})`
        : `export const ${n} = mkProxy(${JSON.stringify(n)})`
    )
    .join('\n')
  return base + (exports ? '\n' + exports : '')
}

function workspaceAliases(files: Map<string, string>, root: string): Map<string, string> {
  const aliases = new Map<string, string>()
  for (const [p, text] of files) {
    if (!/(^|\/)package\.json$/i.test(p) || p === root + 'package.json') continue
    try {
      const pkg = JSON.parse(text)
      if (typeof pkg.name !== 'string' || !pkg.name) continue
      const dir = p.slice(0, p.length - 'package.json'.length)
      const entry =
        (typeof pkg.module === 'string' && pkg.module) ||
        (typeof pkg.main === 'string' && pkg.main) ||
        'src/index.ts'
      aliases.set(pkg.name, dir + entry.replace(/^\.?\//, ''))
    } catch {
      /* ignore invalid package.json */
    }
  }
  const tsconfigText = files.get(root + 'tsconfig.json') ?? files.get(root + 'tsconfig.app.json')
  if (tsconfigText) {
    try {
      const stripped = tsconfigText
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/,\s*([}\]])/g, '$1')
      const cfg = JSON.parse(stripped)
      const paths = cfg?.compilerOptions?.paths
      if (paths && typeof paths === 'object') {
        for (const [pattern, targets] of Object.entries(paths)) {
          if (!Array.isArray(targets) || typeof targets[0] !== 'string') continue
          const target = root + targets[0].replace(/^\.?\//, '')
          aliases.set(pattern, target)
        }
      }
    } catch {
      /* ignore non-standard tsconfig */
    }
  }
  return aliases
}

const builtins: Record<string, string> = {
  'fl/react-bundle': moduleUrl(reactBundle),
  react: moduleUrl(reactShim),
  'react/jsx-runtime': moduleUrl(jsxShim),
  'react/jsx-dev-runtime': moduleUrl(jsxShim),
  'react-dom': moduleUrl(reactDomShim),
  'react-dom/client': moduleUrl(domShim),
  clsx: moduleUrl(clsxShim),
  'tailwind-merge': moduleUrl(twMergeShim),
  'class-variance-authority': moduleUrl(cvaShim)
}

export async function buildReact(project: Project, urls: Map<string, string>, deps: PreviewDeps) {
  await init
  const { root, main, component: single } = project.react!
  const files = new Map(project.sources.map((f) => [f.path, f.text]))
  const targets = new Map<string, TemplateTarget>()
  const style = styleIndex()
  const twCss = tailwindPreviewCss(project)
  const styles: string[] = twCss ? [twCss] : []
  const modules = new Set<string>()
  const imports: Record<string, string> = { ...builtins }
  const componentPaths = new Map<string, string>()
  const exists = (p: string) => files.has(p) || urls.has(p)
  const aliases = workspaceAliases(files, root)

  function resolveAlias(ref: string): string | undefined {
    const exact = aliases.get(ref)
    if (exact) return exact
    for (const [pattern, target] of aliases) {
      if (!pattern.endsWith('/*')) continue
      const prefix = pattern.slice(0, -1)
      if (ref.startsWith(prefix)) {
        const rest = ref.slice(prefix.length)
        return target.endsWith('/*') ? target.slice(0, -1) + rest : target + rest
      }
    }
    return undefined
  }

  function resolve(ref: string, from: string) {
    const raw = ref.split('?')[0]
    const path =
      raw.startsWith('@/') || raw.startsWith('~/')
        ? root + 'src/' + raw.slice(2)
        : raw.startsWith('/')
          ? root + raw.slice(1)
          : decodeURIComponent(new URL(raw, 'https://local.invalid/' + from).pathname.slice(1))
    const found = [
      '',
      '.tsx',
      '.jsx',
      '.ts',
      '.js',
      '.mjs',
      '.json',
      '/index.tsx',
      '/index.jsx',
      '/index.ts',
      '/index.js'
    ]
      .map((ext) => path + ext)
      .find(exists)
    if (found) return found
    if (urls.has(root + 'public/' + raw.slice(1)) && raw.startsWith('/'))
      return root + 'public/' + raw.slice(1)
    throw Error('找不到 ' + ref)
  }

  function asset(ref: string, path: string) {
    if (/^(data:|#)/.test(ref)) return ref
    try {
      return urls.get(resolve(ref, path)) ?? ''
    } catch {
      return ''
    }
  }

  let cssImports = 0
  function css(text: string, path: string, parents: string[] = []): string {
    return text
      .replace(/@tailwind\s+[^;]+;/gi, '')
      .replace(/@import\s+["']tailwindcss(?:\/[^"']*)?["']\s*;/gi, '')
      .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (original, _, ref: string) => {
        if (/\.css$/.test(ref)) return original
        const url = asset(ref, path)
        return url ? 'url("' + url.replaceAll('"', '%22') + '")' : 'none'
      })
      .replace(/@import\s+(?:url\(\s*)?["']?([^"'\s;)]+)["']?\s*\)?\s*;/gi, (_, ref: string) => {
        if (/^https?:\/\//i.test(ref)) return ''
        const isLocal = /^(\.{1,2}\/|\/|@\/|~\/)/.test(ref)
        if (!isLocal) {
          const depCss = deps.get(ref)?.css
          if (depCss) return depCss
          try {
            const file = resolve(ref, path)
            if (parents.includes(file) || ++cssImports > 300)
              throw Error('样式表循环引用或导入过多')
            return css(style.annotate(files.get(file)!, file, 0), file, [...parents, file])
          } catch {
            // Bare npm CSS packages (e.g. tw-animate-css, @fontsource/*) live in node_modules
            // which is excluded on import; skip gracefully instead of blocking preview.
            return ''
          }
        }
        const file = resolve(ref, path)
        if (parents.includes(file) || ++cssImports > 300) throw Error('样式表循环引用或导入过多')
        return css(style.annotate(files.get(file)!, file, 0), file, [...parents, file])
      })
  }

  function visit(path: string): string {
    const spec = 'fl/file/' + encodeURIComponent(path)
    if (modules.has(path)) return spec
    modules.add(path)
    const text = files.get(path) ?? ''
    let code = text
    let localStyles: string[] = []
    try {
      if (isReact(path)) {
        const id = 'data-r-fl' + (componentPaths.size + 1)
        componentPaths.set(id, path)
        const instrumented = instrumentJsx({ path, text, id, targets, asset })
        const transforms: ('typescript' | 'jsx')[] = /\.[cm]?tsx$/i.test(path)
          ? ['typescript', 'jsx']
          : ['jsx']
        code = transform(instrumented, {
          transforms,
          jsxRuntime: 'automatic',
          production: true,
          disableESTransforms: true
        }).code
      } else if (/\.module\.css$/i.test(path) || /\.(scss|sass|less|styl)$/i.test(path)) {
        throw Error('当前预览暂不支持 CSS Modules 或预处理器，请在本地工程运行')
      } else if (/\.css$/i.test(path)) {
        localStyles = [css(style.annotate(text, path, 0), path)]
        code = 'export default {}'
      } else if (urls.has(path)) {
        code = 'export default ' + JSON.stringify(urls.get(path))
      } else if (/\.json$/.test(path)) {
        code = 'export default JSON.parse(' + JSON.stringify(text) + ')'
      } else if (/\.[cm]?ts$/i.test(path)) {
        code = transform(text, { transforms: ['typescript'], disableESTransforms: true }).code
      } else if (!/\.[mc]?js$/i.test(path)) {
        throw Error('当前预览不支持此模块类型')
      }

      const [links] = parse(code)
      let offset = 0,
        output = ''
      for (const link of links) {
        if (link.start < offset) continue
        if (link.type === 'import-meta') {
          if (code.slice(link.end, link.end + 4) === '.env') {
            output +=
              code.slice(offset, link.start) +
              '({BASE_URL:"/",MODE:"development",DEV:true,PROD:false,SSR:false})'
            offset = link.end + 4
          }
          continue
        }
        const ref = link.specifier
        if (!ref) throw Error('动态导入需要固定路径')
        if (Object.hasOwn(imports, ref)) continue
        const dep = deps.get(ref)
        if (dep) {
          imports[ref] = moduleUrl(dep.js)
          styles.push(dep.css)
          continue
        }
        if (ref === 'lucide-react') {
          imports[ref] = moduleUrl(lucideFallbackModule(project))
          continue
        }
        const aliased = resolveAlias(ref)
        if (aliased) {
          try {
            const next = visit(
              resolve(
                '/' +
                  aliased.replace(
                    new RegExp('^' + root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
                    ''
                  ),
                path
              )
            )
            output +=
              code.slice(offset, link.start) +
              (link.type !== 'dynamic' ? next : JSON.stringify(next))
            offset = link.end
            continue
          } catch {
            /* fall through to fallback */
          }
        }
        if (!/^(\.\.?\/|[@~]?\/)/.test(ref)) {
          if (/\.css$/i.test(ref)) {
            imports[ref] = moduleUrl('export default {}')
          } else {
            imports[ref] = moduleUrl(barePackageFallback(project, ref))
          }
          continue
        }
        const next = visit(resolve(ref, path))
        output +=
          code.slice(offset, link.start) + (link.type !== 'dynamic' ? next : JSON.stringify(next))
        offset = link.end
      }
      code = output + code.slice(offset)
      styles.push(...localStyles)
      imports[spec] = moduleUrl(code)
      return spec
    } catch (error) {
      throw Error(path + ' · ' + (error instanceof Error ? error.message : String(error)))
    }
  }

  const index = files.get(root + 'index.html') ?? ''
  if (!single) {
    for (const match of index.matchAll(/<link\b[^>]*?href=["']([^"']+\.css)["']/gi))
      visit(resolve(match[1], root + 'index.html'))
  }
  // When previewing a single component, still load global CSS imported by main if present.
  if (single && main) {
    const mainText = files.get(main) ?? ''
    for (const match of mainText.matchAll(/import\s+["']([^"']+\.css)["']/g)) {
      try {
        visit(resolve(match[1], main))
      } catch {
        /* ignore optional css */
      }
    }
  }
  const entry = visit(single || main || project.entry)
  const mount =
    single || !main
      ? 'root'
      : (files.get(main)?.match(/getElementById\(\s*['"]([\w-]+)['"]\s*\)/)?.[1] ??
        files.get(main)?.match(/querySelector\(\s*['"]#([\w-]+)['"]\s*\)/)?.[1] ??
        'root')
  const start =
    single || !main
      ? `const {createRoot}=await import("react-dom/client");const {createElement}=await import("react");const mod=await import("${entry}");const Comp=mod.default||Object.values(mod).find(v=>typeof v==="function");if(!Comp)throw Error("未找到可渲染的 React 组件导出");createRoot(document.getElementById("${mount}")).render(createElement(Comp))`
      : `await import("${entry}")`
  const nonce = crypto.randomUUID()
  const policy =
    "default-src 'none'; script-src 'nonce-" +
    nonce +
    "' data:; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'"
  const cssText = styles.join('\n').replace(/<\/style/gi, '<\\/style')
  const sheet = '<style>' + cssText + '</style>'
  const runtimeAssets: Record<string, string> = {}
  for (const [p, url] of urls) {
    const rel = root && p.startsWith(root) ? p.slice(root.length) : p
    const keys = [p, rel, '/' + rel]
    if (rel.startsWith('public/')) {
      const pub = rel.slice('public/'.length)
      keys.push(pub, '/' + pub)
    }
    for (const k of keys) runtimeAssets[k] = url
  }
  const srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
    ${sheet}<script nonce="${nonce}" type="importmap">${JSON.stringify({ imports }).replaceAll('<', '\\u003c')}</script>
    <body><div id="${mount}"></div><script nonce="${nonce}" type="module">
    window.process = window.process || { env: { NODE_ENV: 'development' } }
    ${previewLayers}
    const __flAssets=${JSON.stringify(runtimeAssets).replaceAll('<', '\\u003c')}
    const resolveRuntimeAsset=raw=>{
      if(!raw||raw.startsWith('data:')||raw.startsWith('blob:')||raw.startsWith('#'))return ''
      const clean=raw.split(/[?#]/)[0]
      let dec=clean
      try{dec=decodeURIComponent(clean)}catch{}
      for(const c of [clean,dec,clean.replace(/^\\.\\//,''),dec.replace(/^\\.\\//,''),clean.replace(/^\\/+/,''),dec.replace(/^\\/+/,'')]){
        if(__flAssets[c])return __flAssets[c]
        if(__flAssets['/'+c])return __flAssets['/'+c]
      }
      return ''
    }
    const fixAssets=()=>{
      for(const img of document.querySelectorAll('img[src],source[src]')){
        const mapped=resolveRuntimeAsset(img.getAttribute('src')||'')
        if(mapped&&img.getAttribute('src')!==mapped)img.setAttribute('src',mapped)
      }
      for(const el of document.querySelectorAll('[style*="url("]')){
        const bg=el.style.backgroundImage
        if(!bg||bg.includes('data:'))continue
        const next=bg.replace(/url\\(\\s*(['"]?)([^'")]+)\\1\\s*\\)/gi,(orig,_,ref)=>{
          const mapped=resolveRuntimeAsset(ref)
          return mapped?'url("'+mapped.replaceAll('"','%22')+'")':orig
        })
        if(next!==bg)el.style.backgroundImage=next
      }
    }
    const send=data=>parent.postMessage({...data,token:"${nonce}"},"*")
    const fail=err=>send({error:String(err?.message||err).slice(0,500)})
    addEventListener("error",e=>fail(e.error||e.message))
    addEventListener("unhandledrejection",e=>fail(e.reason))

    try {
      ${start}
      for(const script of [...document.scripts])script.remove()
      let pending=false
      const snapshot=()=>{
        if(pending)return
        pending=true
        setTimeout(()=>{
          pending=false
          fixAssets()
          send({body:snapshotLayers(),route:window.__flRoute})
        },32)
      }
      addEventListener('message',event=>{
        if(event.source!==parent||event.data?.token!=="${nonce}"||typeof event.data.css!=='string')return
        document.querySelector('head style').textContent=event.data.css
        snapshot()
      })
      new MutationObserver(snapshot).observe(document.body,{attributes:true,childList:true,characterData:true,subtree:true})
      snapshot()
    }catch(error){fail(error)}
    </script></body>`
  return {
    srcdoc,
    run: srcdoc,
    nonce,
    sheet,
    cssText,
    styles: style,
    sources: files,
    targets,
    componentPaths,
    imports,
    start
  }
}
