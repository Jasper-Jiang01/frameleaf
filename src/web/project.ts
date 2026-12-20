import { type Editor } from '@open-pencil/core'
import { layerCode } from '@open-pencil/core/io'
import { strToU8, zipSync } from 'fflate'
import { download } from '../files'
import { dataUrl } from '../preview'

export interface Source {
  path: string
  text: string
  original: string
}
export interface Asset {
  path: string
  bytes: Uint8Array
}
export interface Project {
  sources: Source[]
  assets: Asset[]
  entry: string
  active: string
  width: number
  height: number
}

export const isHtml = (path: string) => /\.html?$/i.test(path)
export const isCode = (path: string) => isHtml(path) || /\.css$/i.test(path)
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
export function source(path: string, text: string): Source {
  return { path: safePath(path), text, original: text }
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
    source('index.html', documentText('  <button class="submit">提交</button>', ['style.css'])),
    source(
      'style.css',
      `body {
  margin: 0;
  display: grid;
  min-height: 100vh;
  place-items: center;
  background: #f5f5fa;
}

.submit {
  width: 120px;
  height: 40px;
  border: none;
  border-radius: 16px;
  background: #6849e8;
  color: white;
  font-size: 15px;
  cursor: pointer;
}

.submit:hover {
  background: #5135ce;
}
`
    )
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

export async function importProject(input: File[]) {
  const files = input.filter(
    (f) =>
      !/(^|\/)(\.|node_modules\/)/.test(f.webkitRelativePath || f.name) &&
      /\.(html?|css|png|webp|gif|svg|jpe?g|avif|woff2?)$/i.test(f.name)
  )
  if (!files.some((f) => isCode(f.name))) throw Error('请选择 HTML 或 CSS 文件')
  if (files.length > 300 || files.reduce((sum, f) => sum + f.size, 0) > 40 * 1024 * 1024)
    throw Error('单次导入上限为 300 个文件、40 MB')
  const sources: Source[] = [],
    assets: Asset[] = []
  const names = new Set<string>()
  for (const file of files) {
    const path = safePath(file.webkitRelativePath?.replace(/^[^/]+\//, '') || file.name)
    if (names.has(path)) throw Error('有同名文件，请使用「导入文件夹」保留目录')
    names.add(path)
    if (isCode(path)) sources.push(source(path, await file.text()))
    else assets.push({ path, bytes: new Uint8Array(await file.arrayBuffer()) })
  }
  const onlyCSS = !sources.some((f) => isHtml(f.path))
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
export async function assetUrls(assets: Asset[]) {
  const urls = new Map<string, string>()
  for (const { path, bytes } of assets) {
    const ext = path.split('.').pop()!.toLowerCase()
    const type = ext.startsWith('woff')
      ? 'font/' + ext
      : 'image/' + (ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext)
    urls.set(path, await dataUrl(bytes, type))
  }
  return urls
}
export function downloadProject(project: Project) {
  const files: Record<string, Uint8Array> = Object.create(null)
  for (const { path, text } of project.sources) files[safePath(path)] = strToU8(text)
  for (const { path, bytes } of project.assets) files[safePath(path)] = bytes
  download('frameleaf-web.zip', zipSync(files, { level: 1 }))
}
