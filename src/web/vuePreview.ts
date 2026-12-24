import { transform } from 'sucrase'
import { parse, init } from 'es-module-lexer/js'
import previewLayers from './previewLayers.js?raw'
import runtime from 'vue/dist/vue.runtime.esm-browser.prod.js?raw'
import router from 'vue-router/dist/vue-router.esm-browser.prod.js?raw'
import pinia from '../../node_modules/pinia/dist/pinia.esm-browser.js?raw'
import { component, type TemplateTarget } from './vueComponent'
import { styleIndex } from './styleSource'
import { tailwindPreviewCss } from './tailwindSource'
import type { Project } from './project'
import { isVue } from './project'

// Import maps keep circular ESM graphs and lazy imports native. Only the
// opaque-origin runtime iframe receives the compiled application.
const moduleUrl = (code: string) => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)
const builtins: Record<string, string> = {
  vue: moduleUrl(runtime),
  'fl/router': moduleUrl(router),
  pinia: moduleUrl(pinia),
  '@vue/devtools-api': moduleUrl('export function setupDevtoolsPlugin(){}')
}
function memoryRouter(route: string) {
  return moduleUrl(`import {createRouter as router,createMemoryHistory} from 'fl/router'
  export * from 'fl/router'
  export { createMemoryHistory as createWebHistory, createMemoryHistory as createWebHashHistory }
  export function createRouter(options){
    const r=router(options)
    options.history.push(${JSON.stringify(route)})
    r.afterEach(to=>window.__flRoute=to.fullPath)
    return r
  }`)
}

export type PreviewDeps = Map<string, { js: string; css: string }>
export async function buildVue(
  project: Project,
  urls: Map<string, string>,
  route: string,
  deps: PreviewDeps
) {
  await init
  const { root, main, component: single } = project.vue!
  const files = new Map(project.sources.map((f) => [f.path, f.text]))
  const targets = new Map<string, TemplateTarget>()
  const style = styleIndex()
  const twCss = tailwindPreviewCss(project)
  const styles: string[] = twCss ? [twCss] : []
  const modules = new Set<string>()
  const imports: Record<string, string> = { ...builtins, 'vue-router': memoryRouter(route) }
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
      '.ts',
      '.js',
      '.vue',
      '.mjs',
      '.json',
      '/index.ts',
      '/index.js',
      '/index.vue'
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
    let ts = /\.[cm]?ts$/.test(path)
    let localStyles: string[] = []
    try {
      if (isVue(path)) {
        const id = 'data-v-fl' + (componentPaths.size + 1)
        componentPaths.set(id, path)
        const compiled = component({
          path,
          text,
          id,
          targets,
          style,
          css,
          asset,
          resolve,
          files
        })
        code = compiled.code + '\n__fl_component.__flSource=' + JSON.stringify(id)
        ts = compiled.ts
        localStyles = compiled.styles
      } else if (/\.css$/i.test(path)) {
        localStyles = [css(style.annotate(text, path, 0), path)]
        code = 'export default {}'
      } else if (urls.has(path)) code = 'export default ' + JSON.stringify(urls.get(path))
      else if (/\.json$/.test(path))
        code = 'export default JSON.parse(' + JSON.stringify(text) + ')'
      else if (!/\.[mc]?[jt]s$/.test(path)) throw Error('当前预览不支持此模块类型')
      if (ts) code = transform(code, { transforms: ['typescript'], disableESTransforms: true }).code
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
  const entry = visit(single || main || project.entry)
  const mount =
    single || !main
      ? 'app'
      : (files.get(main)?.match(/\.mount\(\s*['"]#([\w-]+)['"]/)?.[1] ?? 'app')
  const start =
    single || !main
      ? `const {createApp}=await import("vue"); const {createPinia}=await import("pinia");createApp((await import("${entry}")).default).use(createPinia()).mount("#app")`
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
