import { type Editor } from '@open-pencil/core'
import { strToU8, zipSync } from 'fflate'
import { dataUrl, download } from '../files'
import { importTree, checkTree } from './importTree'

export interface Source {
  path: string
  text: string
  original: string
  created?: boolean
}
export interface Asset {
  path: string
  bytes: Uint8Array
}
export interface Project {
  vue?: { main: string; root: string; component: string }
  react?: { main: string; root: string; component: string }
  bridge?: { url: string; token: string; targetUrl: string }
  sources: Source[]
  assets: Asset[]
  entry: string
  active: string
  width: number
  height: number
}

export const isHtml = (path: string) => /\.html?$/i.test(path)
export const isVue = (path: string) => /\.vue$/i.test(path)
export const isReact = (path: string) => /\.[cm]?[jt]sx$/i.test(path)
export const isCode = (path: string) => isHtml(path) || /\.(css|vue|[cm]?[jt]sx|zip)$/i.test(path)
export const language = (path: string) => filename(path).split('.').pop()!.toUpperCase()
export const filename = (path: string) => path.split('/').at(-1)!
function safePath(path: string) {
  if (
    !path ||
    /[:\\\x00-\x1f]/.test(path) ||
    path.split('/').some((s) => !s || s === '.' || s === '..' || s === '__proto__')
  )
    throw Error('文件路径无效，请检查文件名')
  return path
}
export function source(path: string, text: string, created?: boolean): Source {
  return created
    ? { path: safePath(path), text, original: text, created: true }
    : { path: safePath(path), text, original: text }
}
const link = (path: string) =>
  '<link rel="stylesheet" href="' + path.split('/').map(encodeURIComponent).join('/') + '">'
function documentText(content: string, css: string[]) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${css.map(link).join('\n  ')}
</head>
<body>
${content}
</body>
</html>
`
}
function create(sources: Source[], assets: Asset[] = [], width = 1280, height = 800): Project {
  const entry =
    sources.find((f) => /(^|\/)index\.html?$/i.test(f.path)) ?? sources.find((f) => isHtml(f.path))!
  return { sources, assets, entry: entry.path, active: entry.path, width, height }
}
export function blankProject() {
  return create([
    source('index.html', documentText('', ['style.css'])),
    source('style.css', 'body {\n  margin: 0;\n}\n')
  ])
}
export async function fromDesign(ed: Editor) {
  const ids = ed.state.selectedIds.size
    ? [...ed.state.selectedIds]
    : ed.graph
        .getChildren(ed.state.currentPageId)
        .filter((n) => n.visible)
        .map((n) => n.id)
  if (!ids.length) return blankProject()
  const { layerCode } = await import('@open-pencil/core/io')
  const [entry, ...files] = await layerCode(ed.graph, ids, { framework: 'html', styling: 'css' })
  if (typeof entry?.content !== 'string' || !entry.content.trim())
    throw Error('选区无法生成 HTML，请尝试其他图层')
  const style = entry.content.match(/^<style>([\s\S]*?)<\/style>\s*/i)
  const html = documentText(entry.content.slice(style?.[0].length ?? 0).trim(), ['style.css'])
  const css =
    '* { box-sizing: border-box; }\nbody { margin: 0; }\n\n' + (style?.[1].trim() ?? '') + '\n'
  const assets = files.flatMap((f) =>
    typeof f.content === 'string' ? [] : [{ path: safePath(f.path), bytes: f.content }]
  )
  const node = ids.length === 1 ? ed.graph.getNode(ids[0]) : null
  return create(
    [source('index.html', html), source('style.css', css)],
    assets,
    node ? Math.min(3840, Math.max(100, Math.ceil(node.width))) : 1280,
    node ? Math.min(3840, Math.max(100, Math.ceil(node.height))) : 800
  )
}

export async function importProject(
  input: File[],
  options?: { synthesizeEntry?: boolean }
): Promise<Project> {
  const files = await importTree(input)
  const vue = files.some((i) => isVue(i.path))
  const react = !vue && files.some((i) => isReact(i.path))
  if (!files.some((f) => isCode(f.path))) throw Error('请选择 Vue、React 工程、HTML 或 CSS 文件')
  checkTree(files)
  const sources: Source[] = [],
    assets: Asset[] = []
  const names = new Set<string>()
  for (const { path, file } of files) {
    safePath(path)
    if (names.has(path)) throw Error('有同名文件，请使用「导入文件夹」保留目录')
    names.add(path)
    // Keep static scripts and other dependencies byte-for-byte, outside the editable sources.
    if (
      isHtml(path) ||
      /\.css$/i.test(path) ||
      ((vue || react) &&
        /\.(vue|[cm]?[jt]sx?|jsonc?|scss|sass|less|styl|md|txt|ya?ml|xml|graphql|gql|lock|toml|postcss)$/i.test(
          path
        ))
    )
      sources.push(source(path, await file.text()))
    else assets.push({ path, bytes: new Uint8Array(await file.arrayBuffer()) })
  }
  if (vue) {
    const components = sources
      .filter((f) => isVue(f.path))
      .sort((a, b) => a.path.length - b.path.length)
    const entry = (
      components.find((f) => /(^|\/)src\/App\.vue$/i.test(f.path)) ??
      components.find((f) => /(^|\/)App\.vue$/i.test(f.path)) ??
      components[0]
    ).path
    const root = entry.includes('src/') ? entry.slice(0, entry.lastIndexOf('src/')) : ''
    const index = sources.find((f) => f.path === root + 'index.html')?.text
    const script = index?.match(
      /<script\b(?=[^>]*type=["']module["'])[^>]*?src=["']([^"']+)["']/i
    )?.[1]
    const main =
      [
        ...(script ? [script.replace(/^\.?\//, '')] : []),
        'src/main.ts',
        'src/main.js',
        'src/main.mts',
        'src/main.mjs',
        'main.ts',
        'main.js'
      ]
        .map((p) => root + p)
        .find((p) => names.has(p)) ?? ''
    return {
      sources,
      assets,
      entry,
      active: entry,
      width: 1080,
      height: 640,
      vue: { main, root, component: '' }
    }
  }
  if (react) {
    const components = sources
      .filter((f) => isReact(f.path))
      .sort((a, b) => a.path.length - b.path.length)
    const entry = (
      components.find((f) => /(^|\/)src\/App\.[cm]?[jt]sx$/i.test(f.path)) ??
      components.find((f) => /(^|\/)App\.[cm]?[jt]sx$/i.test(f.path)) ??
      components.find((f) => /(^|\/)app\/page\.[jt]sx$/i.test(f.path)) ??
      components.find((f) => !/(^|\/)(main|index)\.[cm]?[jt]sx$/i.test(f.path)) ??
      components[0]
    ).path
    const root = entry.includes('src/') ? entry.slice(0, entry.lastIndexOf('src/')) : ''
    const index = sources.find((f) => f.path === root + 'index.html')?.text
    const script = index?.match(
      /<script\b(?=[^>]*type=["']module["'])[^>]*?src=["']([^"']+)["']/i
    )?.[1]
    const main =
      [
        ...(script ? [script.replace(/^\.?\//, '')] : []),
        'src/main.tsx',
        'src/main.jsx',
        'src/index.tsx',
        'src/index.jsx',
        'main.tsx',
        'main.jsx'
      ]
        .map((p) => root + p)
        .find((p) => names.has(p)) ?? ''
    return {
      sources,
      assets,
      entry,
      active: entry,
      width: 1080,
      height: 640,
      react: { main, root, component: '' }
    }
  }
  const onlyCSS = !sources.some((f) => isHtml(f.path))
  if (onlyCSS && options?.synthesizeEntry === false) {
    return {
      sources,
      assets,
      entry: sources[0].path,
      active: sources[0].path,
      width: 1280,
      height: 800
    }
  }
  if (onlyCSS)
    sources.unshift(
      source(
        'index.html',
        documentText(
          '  <button class="submit">提交</button>',
          sources.map((f) => f.path)
        )
      )
    )
  const project = create(sources, assets)
  if (onlyCSS) project.active = sources[1].path
  return project
}
// Avoid inlining large binaries into HTML. Sandbox and host need separate URLs.
const blobs = new WeakMap<Map<string, string>, Map<string, Blob>>()
export function previewBlobs(urls: Map<string, string>) {
  return blobs.get(urls)
}
export function releaseAssets(urls: Map<string, string>) {
  blobs.get(urls)?.forEach((_, url) => URL.revokeObjectURL(url))
  blobs.delete(urls)
}
export async function assetUrls(assets: Asset[], useBlobs = false) {
  const urls = new Map<string, string>()
  const large = new Map<string, Blob>()
  blobs.set(urls, large)
  try {
    for (const { path, bytes } of assets) {
      const ext = path.split('.').pop()!.toLowerCase()
      if (!/^(png|webp|gif|svg|jpe?g|avif|woff2?|ttf|otf|ico)$/.test(ext)) continue
      const type = /^(woff2?|ttf|otf)$/.test(ext)
        ? 'font/' + ext
        : 'image/' + (ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext)
      if (useBlobs && bytes.length >= 128 * 1024) {
        const blob = new Blob([bytes.slice()], { type })
        const url = URL.createObjectURL(blob)
        large.set(url, blob)
        urls.set(path, url)
      } else urls.set(path, await dataUrl(bytes, type))
    }
    return urls
  } catch (error) {
    releaseAssets(urls)
    throw error
  }
}
export function downloadProject(project: Project) {
  const files: Record<string, Uint8Array> = Object.create(null)
  for (const { path, text } of project.sources) files[safePath(path)] = strToU8(text)
  for (const { path, bytes } of project.assets) files[safePath(path)] = bytes
  download(
    project.vue ? 'frameleaf-vue.zip' : project.react ? 'frameleaf-react.zip' : 'frameleaf-web.zip',
    zipSync(files, { level: 1 })
  )
}
