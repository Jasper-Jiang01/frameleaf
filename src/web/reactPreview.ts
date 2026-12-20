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

const builtins: Record<string, string> = {
  'fl/react-bundle': moduleUrl(reactBundle),
  react: moduleUrl(reactShim),
  'react/jsx-runtime': moduleUrl(jsxShim),
  'react/jsx-dev-runtime': moduleUrl(jsxShim),
  'react-dom/client': moduleUrl(domShim)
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
        if (!/^(\.\.?\/|[@~]?\/)/.test(ref))
          throw Error('预览环境未提供依赖「' + ref + '」，请加载本地预览依赖或选择单个组件')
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
  const srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
    ${sheet}<script nonce="${nonce}" type="importmap">${JSON.stringify({ imports }).replaceAll('<', '\\u003c')}</script>
    <body><div id="${mount}"></div><script nonce="${nonce}" type="module">
    ${previewLayers}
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
