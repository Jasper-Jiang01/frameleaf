<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  CodeXml,
  FileCode2,
  FilePlus2,
  FileType2,
  FolderOpen,
  Search,
  Folder,
  Image as Picture,
  Layers,
  Boxes,
  Monitor,
  Tablet,
  Smartphone,
  Columns2,
  Rows2,
  Undo2,
  Redo2,
  PanelLeft,
  PanelRight,
  Scan,
  ScanLine,
  Check,
  ChevronRight,
  ChevronDown,
  MousePointer2,
  Download,
  FileDiff,
  RotateCcw,
  ArrowLeft,
  SquareArrowOutUpRight,
  TriangleAlert,
  Plus,
  Copy,
  ArrowUpRight
} from '@lucide/vue'
import { diffLines } from 'diff'
import { strToU8 } from 'fflate'
import SourceEditor from './SourceEditor.vue'
import StyleInspector from './StyleInspector.vue'
import {
  readStyles,
  stylePatch,
  type Fields,
  type Property,
  type Scope,
  type Patch
} from './styleSource'
import { filename, isHtml, isVue, language, source, type Project } from './project'
import { buildPage, type Layer, type VueSnapshot } from './render'
import { download } from '../files'
import type { Mode } from './useProject'

const props = defineProps<{
  project: Project
  mode: Mode
  urls: Map<string, string>
  saved: string
  changed: number
}>()
const emit = defineEmits<{
  notice: [message: string]
  folder: []
  open: [action: File[] | 'generate' | 'blank' | 'example' | 'vue']
  mode: [mode: Mode]
  compare: [html: string]
}>()
const project = props.project
const vue = project.vue
const active = computed(() => project.sources.find((f) => f.path === project.active)!)
const editor = ref<InstanceType<typeof SourceEditor>>()

const position = ref('行 1 · 列 1')
const left = ref(innerWidth > 800)
const right = ref(innerWidth > 1080)
const side = ref<'files' | 'layers' | 'assets'>('files')
const vertical = ref(true)
const fraction = ref(0.56)
const narrow = matchMedia('(max-width: 800px)')
function narrowChanged() {
  left.value = !narrow.matches
  if (narrow.matches) {
    right.value = false
    vertical.value = true
    fraction.value = 0.56
  }
}
narrow.addEventListener('change', narrowChanged)
function togglePane(which: 'left' | 'right') {
  if (which === 'left') {
    left.value = !left.value
    if (narrow.matches && left.value) right.value = false
  } else {
    right.value = !right.value
    if (narrow.matches && right.value) left.value = false
  }
}
const center = ref<HTMLElement>()
const viewport = ref<HTMLElement>()
const iframe = ref<HTMLIFrameElement>()
const modal = ref<HTMLDialogElement>()
const running = ref(false)
const inspecting = ref(true)
const autoFit = ref(true)
const dragging = ref(false)
const split = computed(() => props.mode === 'split')
const frame = shallowRef(buildPage(project, props.urls))
const ready = ref(false)
const size = ref({ width: 0, height: 0 })
const devices = [
  ['Desktop', Monitor, 1440, 900],
  ['Tablet', Tablet, 768, 1024],
  ['Mobile', Smartphone, 390, 844]
] as const
const zoom = computed(() =>
  autoFit.value
    ? Math.min(
        1,
        Math.max(0.01, (size.value.width - 40) / project.width),
        Math.max(0.01, (size.value.height - 32) / project.height)
      )
    : 1
)
const scaleBox = computed(() => ({
  width: project.width * zoom.value + 'px',
  height: project.height * zoom.value + 'px'
}))
const webStyle = computed(() => ({
  width: project.width + 'px',
  height: project.height + 'px',
  transform: `scale(${zoom.value})`
}))
const selection = ref('0')
const layer = computed(() => frame.value.layers.find((n) => n.id === selection.value))
const fields = shallowRef<Fields>()
const bounds = ref<{ left: number; top: number; width: number; height: number }>()
const changesOpen = ref(false)
const changesDialog = ref<HTMLDialogElement>()
const layerList = ref<HTMLElement>()
const fileTabs = ref<HTMLElement>()
const opened = ref(new Set([project.active]))
const tabs = computed(() =>
  vue
    ? Array.from(opened.value).map((path) => project.sources.find((f) => f.path === path)!)
    : project.sources
)
function closeTab(path: string) {
  if (opened.value.size === 1) return
  opened.value.delete(path)
  if (path === project.active) openFile([...opened.value].at(-1)!)
}
watch(
  () => project.active,
  async () => {
    await nextTick()
    fileTabs.value
      ?.querySelector('.current')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
)
function showChanges() {
  changesOpen.value = true
  nextTick(() => changesDialog.value?.showModal())
}
const changes = computed(() =>
  project.sources
    .filter((f) => f.text !== f.original)
    .map((f) => ({ path: f.path, parts: diffLines(f.original, f.text, { timeout: 100 }) }))
)
const filter = ref('')
const fileList = ref<HTMLElement>()
const folders = ref(new Set<string>())
const fileRows = computed(() => {
  const rows: { path: string; folder: boolean; depth: number }[] = []
  const seen = new Set<string>()
  for (const file of [...project.sources].sort((a, b) => a.path.localeCompare(b.path))) {
    if (!file.path.toLowerCase().includes(filter.value.trim().toLowerCase())) continue
    const parts = file.path.split('/')
    for (let depth = 0; depth < parts.length; depth++) {
      const path = parts.slice(0, depth + 1).join('/')
      if (!seen.has(path)) {
        rows.push({ path, folder: depth < parts.length - 1, depth })
        seen.add(path)
      }
      if (!filter.value && folders.value.has(path)) break
    }
  }
  return rows
})
function showFile(path: string) {
  openFile(path)
  changesDialog.value?.close()
}
function openFile(path: string) {
  if (vue) {
    if (!path.toLowerCase().includes(filter.value.trim().toLowerCase())) filter.value = ''
    for (const dir of folders.value) if (path.startsWith(dir + '/')) folders.value.delete(dir)
    nextTick(() => fileList.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }))
  }
  opened.value.add(path)
  project.active = path
  if (!project.vue && isHtml(path) && path !== project.entry) {
    project.entry = path
    selection.value = '0'
    refresh()
  }
}
function createFile() {
  const name = window
    .prompt(
      project.vue
        ? '新建 Vue、JS、TS、JSON 或 CSS 文件'
        : '新建 HTML 或 CSS 文件，如 styles/theme.css',
      project.vue ? 'src/components/NewCard.vue' : 'new.css'
    )
    ?.trim()
  if (!name) return
  if (
    !/^[\p{L}\d_. -]+(?:\/[\p{L}\d_. -]+)*$/iu.test(name) ||
    !(project.vue ? /\.(vue|js|ts|json|css|html?)$/i : /\.(css|html?)$/i).test(name) ||
    name.split('/').some((n) => ['.', '..', '__proto__'].includes(n)) ||
    project.sources.some((f) => f.path === name)
  )
    return emit(
      'notice',
      vue ? '请填写有效且不重复的源码文件名' : '请填写不重复的 HTML 或 CSS 文件名'
    )
  const file = source(name, '')
  file.text = isVue(name)
    ? '<template>\n  <section>New component</section>\n</template>\n\n<style scoped>\nsection { padding: 16px; }\n</style>\n'
    : /\.json$/.test(name)
      ? '{}'
      : isHtml(name)
        ? '<!doctype html>\n<html>\n<body>\n  <h1>Hello</h1>\n</body>\n</html>\n'
        : '/* ' + name + ' */\n'
  folders.value.clear()
  project.sources.push(file)
  openFile(name)
  refresh()
}
function addLink() {
  const page = project.sources.find((f) => f.path === project.entry)!
  const path =
    '../'.repeat(project.entry.split('/').length - 1) +
    active.value.path.split('/').map(encodeURIComponent).join('/')
  const link = '<link rel="stylesheet" href="' + path + '">'
  page.text = /<\/head\s*>/i.test(page.text)
    ? page.text.replace(/<\/head\s*>/i, (m) => '  ' + link + '\n' + m)
    : link + '\n' + page.text
  editor.value?.invalidate(project.entry)
  refresh()
}

const trusted = ref(false)
const building = ref(false)
const problem = ref('')
const runtime = ref<HTMLIFrameElement>()
type VueBuild = Awaited<ReturnType<typeof import('./vuePreview').buildVue>>
const compiled = shallowRef<VueBuild>()
const depInput = ref<HTMLInputElement>()
const deps = shallowRef<import('./vuePreview').PreviewDeps>(new Map())
async function loadDependencies(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    if (file.size > 20 * 1024 * 1024) throw Error()
    const data = JSON.parse(await file.text())
    if (data.format !== 'frameleaf-deps-v1') throw Error()
    const packages = new Map<string, { js: string; css: string }>(Object.entries(data.modules))
    if (
      !packages.size ||
      [...packages.values()].some((d) => typeof d.js !== 'string' || typeof d.css !== 'string')
    )
      throw Error()
    if (
      !window.confirm(
        '预览将运行以下依赖的代码。请仅加载可信的本地打包结果。\n' + [...packages.keys()].join('、')
      )
    )
      return
    deps.value = packages
    refresh()
  } catch {
    emit('notice', '请选择由 npm run vue:deps 生成的依赖文件，最大 20 MB')
  }
}
const route = ref('/')
let generation = 0
let timeout: number
const components = computed(() => project.sources.filter((f) => isVue(f.path)))
async function compile() {
  if (!vue || !trusted.value) return
  const previous = problem.value || building.value ? undefined : compiled.value
  const current = ++generation
  clearTimeout(timeout)
  building.value = true
  problem.value = ''
  try {
    const { buildVue } = await import('./vuePreview')
    if (current !== generation) return
    const result = await buildVue(project, props.urls, route.value, deps.value)
    if (current !== generation) return
    // Updating only the stylesheet keeps router navigation and Pinia state alive.
    const win = runtime.value?.contentWindow
    if (
      previous &&
      win &&
      result.start === previous.start &&
      Object.keys(previous.imports).length === Object.keys(result.imports).length &&
      Object.entries(result.imports).every(
        ([key, code]) => key === 'vue-router' || previous.imports[key] === code
      )
    ) {
      compiled.value = { ...result, nonce: previous.nonce, srcdoc: previous.srcdoc }
      win.postMessage({ css: result.cssText, token: previous.nonce }, '*')
    } else compiled.value = result
    timeout = window.setTimeout(() => {
      building.value = false
      problem.value = 'Vue 应用未能在 12 秒内启动，请检查入口或切换组件'
    }, 12000)
  } catch (err) {
    if (current !== generation) return
    building.value = false
    problem.value = String(err instanceof Error ? err.message : err).slice(0, 650)
  }
}
function previewVue() {
  trusted.value = true
  if (vue) openFile(vue.component || project.entry)
  selection.value = '0'
  route.value = '/'
  inspecting.value = true
  refresh()
}
function receive(event: MessageEvent) {
  const bundle = compiled.value
  if (
    problem.value ||
    !bundle ||
    !runtime.value ||
    event.source !== runtime.value.contentWindow ||
    event.origin !== 'null' ||
    event.data?.token !== bundle.nonce
  )
    return
  const { body, error, route: path } = event.data
  clearTimeout(timeout)
  building.value = false
  if (typeof error === 'string') {
    problem.value = error.slice(0, 500)
    return
  }
  if (typeof body !== 'string' || body.length > 16000000) {
    problem.value = '预览内容过大'
    return
  }
  if (typeof path === 'string' && path.startsWith('/') && path.length <= 2048) route.value = path
  try {
    updateFrame({ ...bundle, html: bundle.sheet + '<body>' + body + '</body>' })
  } catch {
    problem.value = '无法解析渲染结果'
  }
}
if (vue) window.addEventListener('message', receive)
onUnmounted(() => {
  generation++
  clearTimeout(timeout)
  window.removeEventListener('message', receive)
})
let debounce: number
function edit(text: string) {
  active.value.text = text
  clearTimeout(debounce)
  debounce = window.setTimeout(refresh, 160)
}
function refresh() {
  clearTimeout(debounce)
  if (vue) {
    void compile()
    return
  }
  try {
    updateFrame()
  } catch {
    emit('notice', '预览暂时无法更新，请检查 HTML 或 CSS')
  }
}
function updateFrame(snapshot?: VueSnapshot) {
  const page = buildPage(project, props.urls, snapshot)
  if (page.srcdoc !== frame.value.srcdoc) {
    cancelPreview()
    const win = iframe.value?.contentWindow
    if (win && ready.value) scrollPosition = { x: win.scrollX, y: win.scrollY }
    ready.value = false
  }
  // Preserve selection when a conditional sibling is inserted or removed.
  const previous = layer.value
  frame.value = page
  if (
    previous?.path &&
    (layer.value?.path !== previous.path || layer.value?.tag !== previous.tag)
  ) {
    const match = page.layers.find(
      (l) => l.path === previous.path && l.tag === previous.tag && l.name === previous.name
    )
    selection.value = match?.id ?? page.layers[0]?.id ?? ''
  }
  if (!layer.value) selection.value = page.layers[0]?.id ?? ''
  if (!layer.value) {
    fields.value = undefined
    bounds.value = undefined
  }
  if (ready.value) measure()
}
function compare() {
  if (vue && (!compiled.value || building.value || problem.value))
    return emit('notice', '请先启用 Vue 预览')
  if (!vue) refresh()
  emit('compare', frame.value.srcdoc)
}
function run() {
  if (vue && (!compiled.value || problem.value || building.value))
    return emit('notice', '请先在分屏中完成 Vue 预览')
  if (!vue) refresh()
  running.value = true
  nextTick(() => modal.value?.showModal())
}
function showFiles(tab: 'files' | 'assets' | 'layers') {
  side.value = tab
  left.value = true
}
defineExpose({ run, compare, showFiles })
function preset(w: number, h: number) {
  project.width = w
  project.height = h
  autoFit.value = true
}
function dimension(e: Event, key: 'width' | 'height') {
  const input = e.target as HTMLInputElement
  project[key] = Math.max(100, Math.min(3840, Math.round(input.valueAsNumber || project[key])))
  input.value = String(project[key])
}
const observer = new ResizeObserver(([entry]) => {
  size.value = entry.contentRect
})
watch(viewport, (el) => {
  observer.disconnect()
  if (el) observer.observe(el)
})
watch(
  () => [project.width, project.height, props.mode, inspecting.value],
  () => {
    requestAnimationFrame(measure)
  }
)
onUnmounted(() => {
  clearTimeout(debounce)
  narrow.removeEventListener('change', narrowChanged)
  observer.disconnect()
})
function adjust(value: number) {
  fraction.value = Math.min(0.8, Math.max(0.2, value))
}
function drag(e: PointerEvent) {
  if (!dragging.value || !center.value) return
  const r = center.value.getBoundingClientRect()
  adjust(vertical.value ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width)
}
function grab(e: PointerEvent) {
  dragging.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function currentNode() {
  return iframe.value?.contentDocument?.querySelector<HTMLElement>(
    '[data-fl-node="' + selection.value + '"]'
  )
}
let restore: undefined | (() => void)
let scrollPosition = { x: 0, y: 0 }
function cancelPreview() {
  if (!restore) return
  restore()
  restore = undefined
  measure()
}
function previewStyle(name: Property, value: string) {
  const el = currentNode()
  if (!ready.value || !el || building.value || problem.value) return
  if (!restore) {
    const previous = el.getAttribute('style')
    restore = () => {
      if (previous === null) el.removeAttribute('style')
      else el.setAttribute('style', previous)
    }
  }
  el.style.setProperty(name, value, 'important')
  measure()
}
function measure() {
  const target = currentNode()
  if (!ready.value || !target || (vue && !inspecting.value)) return
  const rect = target.getBoundingClientRect()
  bounds.value = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  if (!restore) fields.value = readStyles(target, frame.value.styles, project)
}
async function locate(name?: Property) {
  const item = layer.value
  if (!item) return
  const field = name ? fields.value?.[name] : undefined
  const rule = field?.block
  if (!rule || rule.inline !== undefined) {
    await select(item)
    return
  }
  openFile(rule.path)
  await nextTick()
  editor.value?.locate(
    field.entry?.start ?? rule.start,
    field.entry?.end ?? rule.start + rule.selector.length
  )
}
async function applyPatch(patch: Patch) {
  const { path, from, to, insert } = patch
  const file = project.sources.find((f) => f.path === path)
  if (
    !ready.value ||
    building.value ||
    problem.value ||
    !file ||
    project.sources.some((f) => f.text !== frame.value.sources.get(f.path))
  ) {
    emit('notice', '正在刷新预览，请稍后再试')
    return
  }
  const before = file.text
  openFile(path)
  await nextTick()
  if (active.value !== file || file.text !== before) return
  editor.value?.apply(from, to, insert)
  refresh()
}
function changeStyle(name: Property, value: string, scope: Scope) {
  if (!layer.value || !fields.value) return
  const field = fields.value[name]
  if (layer.value.bound && currentNode()?.style.getPropertyValue(name)) {
    emit('notice', '此属性由动态样式控制，请在模板或脚本中修改绑定')
    return
  }
  try {
    void applyPatch(stylePatch(project, layer.value, name, value, field, scope))
  } catch (e) {
    emit('notice', (e as Error).message)
  }
}
function changeText(value: string) {
  const text = layer.value?.text
  if (!text || value === text.value) return
  void applyPatch({
    path: layer.value?.path ?? project.entry,
    from: text.from,
    to: text.to,
    insert: value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('{{', vue ? '&#123;&#123;' : '{{')
  })
}
function loaded() {
  const doc = iframe.value?.contentDocument
  if (!doc || doc.URL !== 'about:srcdoc') return
  ready.value = true
  doc.defaultView?.scrollTo(scrollPosition.x, scrollPosition.y)
  doc.addEventListener('scroll', measure, true)
  doc.addEventListener('pointerout', () => requestAnimationFrame(measure))
  doc.addEventListener('pointerover', () => requestAnimationFrame(measure))
  doc.addEventListener(
    'click',
    (e) => {
      if (!inspecting.value) return
      e.preventDefault()
      const node = (e.target as Element)?.closest?.('[data-fl-node]')
      const item = frame.value.layers.find((i) => i.id === node?.getAttribute('data-fl-node'))
      if (item) select(item, false)
    },
    true
  )
  measure()
  void doc.fonts.ready.then(measure)
}
async function select(item: Layer, scroll = true) {
  cancelPreview()
  selection.value = item.id
  if (scroll) currentNode()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  measure()
  if (split.value) {
    inspecting.value = true
    right.value = true
    if (narrow.matches) left.value = false
  }
  openFile(item.path ?? project.entry)
  await nextTick()
  layerList.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  editor.value?.locate(item.from, item.to)
}
function shortcut(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    saveFile()
  }
}
function saveFile() {
  download(filename(project.active), strToU8(active.value.text))
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    emit('notice', '已复制')
  } catch {
    emit('notice', '剪贴板不可用')
  }
}
function reset() {
  if (confirm('恢复当前文件到打开时的内容？此操作可撤销。')) editor.value?.reset()
}
function toggleFolder(path: string) {
  if (folders.value.has(path)) folders.value.delete(path)
  else folders.value.add(path)
}
const outline = computed(() => {
  const b = bounds.value
  if (!b) return {}
  return {
    left: b.left * zoom.value + 'px',
    top: b.top * zoom.value + 'px',
    width: b.width * zoom.value + 'px',
    height: b.height * zoom.value + 'px'
  }
})
</script>
<template>
  <div class="studio" @keydown.capture="shortcut">
    <div class="workbody">
      <aside class="navigator" v-if="left">
        <div class="railTabs">
          <button :class="{ chosen: side === 'layers' }" @click="side = 'layers'">
            <Layers />图层
          </button>
          <button :class="{ chosen: side === 'files' }" @click="side = 'files'">
            <Folder />文件
          </button>
          <button :class="{ chosen: side === 'assets' }" @click="side = 'assets'">
            <Boxes />资源
          </button>
        </div>
        <div class="fileTools" v-if="side === 'files'">
          <strong>{{ vue ? 'Vue 工程' : '网页文件' }}</strong>
          <button title="新建源码文件" @click="createFile"><Plus /></button>
          <button title="导入文件夹" @click="emit('folder')"><FolderOpen /></button>
        </div>
        <label class="findFile" v-if="side === 'files' && vue"
          ><Search /><input
            type="search"
            aria-label="搜索工程文件"
            placeholder="搜索工程文件"
            v-model="filter"
            @keydown.esc="filter = ''"
        /></label>
        <div class="treeList" ref="fileList" v-if="side === 'files'">
          <p class="muted" v-if="!fileRows.length">没有匹配的文件</p>
          <button
            v-for="row in fileRows"
            :key="row.path"
            :title="row.path"
            class="treeRow"
            :class="{ selected: project.active === row.path }"
            :style="{ paddingLeft: 10 + row.depth * 15 + 'px' }"
            @click="row.folder ? toggleFolder(row.path) : openFile(row.path)"
          >
            <template v-if="row.folder"
              ><ChevronRight v-if="!filter && folders.has(row.path)" /><ChevronDown
                v-else /><Folder
            /></template>
            <CodeXml v-else-if="isVue(row.path)" class="vueIcon" /><FileCode2
              v-else-if="isHtml(row.path)"
              class="htmlIcon"
            /><FileType2 class="cssIcon" v-else /> <span>{{ filename(row.path) }}</span><i
              v-if="project.sources.find((f) => f.path === row.path && f.text !== f.original)"
              class="dot"
            />
          </button>
        </div>
        <div class="treeList resources" v-else-if="side === 'assets'">
          <p v-if="!project.assets.length">暂无本地资源。导入文件夹可保留图片和字体的相对路径。</p>
          <button
            class="treeRow"
            v-for="asset in project.assets"
            :key="asset.path"
            :title="'复制路径 ' + asset.path"
            @click="copy(asset.path)"
          >
            <img
              v-if="urls.has(asset.path) && !asset.path.match(/\.(woff2?|ttf|otf)$/i)"
              :src="urls.get(asset.path)"
              alt=""
            /><Picture v-else /><span>{{ filename(asset.path) }}</span
            ><Copy />
          </button>
        </div>
        <div class="fileTools">
          <strong>页面图层</strong><small>{{ frame.layers.length }}</small>
        </div>
        <div class="treeList outlineList" ref="layerList">
          <button
            class="treeRow"
            v-for="item in frame.layers"
            :key="item.id"
            :style="{ paddingLeft: 10 + Math.min(7, item.depth) * 14 + 'px' }"
            :class="{ selected: item.id === selection }"
            @click="select(item)"
            :title="item.tag + ' · ' + item.name"
          >
            <CodeXml /><span>{{ item.name }}</span
            ><small v-if="item.path">{{ filename(item.path) }}</small>
          </button>
        </div>
        <div class="quick">
          <button @click="emit('open', 'example')"><SquareArrowOutUpRight />响应式示例</button>
          <button class="vueExample" @click="emit('open', 'vue')"><CodeXml />Vue 示例</button>
          <button title="新建网页" @click="emit('open', 'blank')"><FilePlus2 /></button>
        </div>
      </aside>
      <div
        class="center"
        ref="center"
        :class="{ horizontal: !vertical && split, dragging }"
        :style="{ '--fraction': fraction * 100 + '%' }"
      >
        <div class="browserPane" v-show="split">
          <div class="devices">
            <button title="切换文件栏" @click="togglePane('left')"><PanelLeft /></button>
            <div class="deviceSet">
              <button
                v-for="[label, Icon, w, h] in devices"
                :key="label"
                :title="label"
                :aria-pressed="project.width === w && project.height === h"
                @click="preset(w, h)"
              >
                <component :is="Icon" /><span>{{ label }}</span>
              </button>
            </div>
            <div class="dimensions">
              <input
                aria-label="视口宽度"
                type="number"
                :value="project.width"
                @change="dimension($event, 'width')"
              />×<input
                aria-label="视口高度"
                type="number"
                :value="project.height"
                @change="dimension($event, 'height')"
              />
            </div>
            <button title="适应窗口 / 原始尺寸" @click="autoFit = !autoFit">
              <Scan />{{ Math.round(zoom * 100) }}%
            </button>
            <button
              title="选取网页元素"
              :aria-pressed="inspecting"
              @click="inspecting = !inspecting"
            >
              <MousePointer2 />
            </button>
            <button title="切换属性栏" @click="togglePane('right')"><PanelRight /></button>
          </div>
          <div class="vueBar" v-if="vue">
            <strong><CodeXml /> Vue 3</strong>
            <select
              aria-label="Vue 预览入口"
              v-model="vue.component"
              @change="trusted && previewVue()"
            >
              <option value="">应用 · {{ vue.main || project.entry }}</option>
              <option v-for="file in components" :key="file.path" :value="file.path">
                {{ file.path }}
              </option>
            </select>
            <span v-if="trusted" :title="route">{{
              building ? '编译中…' : problem ? '预览异常' : route
            }}</span>
            <input ref="depInput" type="file" accept=".json" hidden @change="loadDependencies" />
            <button class="deps" title="加载本地预览依赖" @click="depInput?.click()">
              <Boxes />依赖{{ deps.size || '' }}
            </button>
            <button
              v-if="trusted"
              :disabled="!!problem || building"
              :aria-pressed="!inspecting"
              @click="inspecting = !inspecting"
            >
              <MousePointer2 />{{ inspecting ? '交互预览' : '返回选取' }}
            </button>
          </div>
          <div class="viewArea" ref="viewport">
            <div v-if="vue && !trusted" class="vueTrust">
              <CodeXml /><strong>已载入 {{ project.sources.length }} 个源码文件</strong>
              <p>可以直接编辑源码。预览会在隔离窗口运行项目脚本，请仅运行可信项目。</p>
              <button class="primary" @click="previewVue">信任并预览</button>
            </div>
            <div class="vueProblem" role="alert" v-else-if="vue && problem">
              <strong>Vue 预览失败</strong>
              <p>{{ problem }}</p>
              <p v-if="problem.includes('未提供依赖')">
                在 Frameleaf 目录运行 npm run vue:deps -- 项目路径 包名，通过上方「依赖」加载生成的
                JSON。
              </p>
              <button @click="refresh">重新编译</button>
            </div>
            <div
              v-if="vue && compiled"
              :class="['runtimeBox', { interactive: !inspecting && !problem }]"
              :style="scaleBox"
            >
              <iframe
                class="vueRuntime"
                :key="compiled.nonce"
                title="Vue 交互预览"
                ref="runtime"
                sandbox="allow-scripts"
                referrerpolicy="no-referrer"
                :srcdoc="compiled.srcdoc"
                :style="webStyle"
              />
            </div>

            <div
              class="livePaper"
              v-show="!vue || (trusted && inspecting && !problem)"
              :style="scaleBox"
            >
              <iframe
                :class="{ waiting: vue && !ready }"
                ref="iframe"
                title="实时网页画布"
                sandbox="allow-same-origin"
                referrerpolicy="no-referrer"
                :srcdoc="frame.srcdoc"
                :style="webStyle"
                @load="loaded"
              />
              <div class="mark" v-if="bounds && inspecting && ready" :style="outline" />
            </div>
          </div>
        </div>
        <div
          class="handle"
          v-if="split"
          role="separator"
          tabindex="0"
          aria-label="调整分屏"
          :aria-orientation="vertical ? 'horizontal' : 'vertical'"
          :aria-valuenow="Math.round(fraction * 100)"
          aria-valuemin="20"
          aria-valuemax="80"
          @pointerdown="grab"
          @pointermove="drag"
          @lostpointercapture="dragging = false"
          @dblclick="fraction = 0.56"
          @keydown.up.left.prevent="adjust(fraction - 0.05)"
          @keydown.down.right.prevent="adjust(fraction + 0.05)"
        >
          <i />
        </div>
        <div class="codePane">
          <div class="editBar">
            <button v-if="!split" title="切换文件栏" @click="togglePane('left')">
              <PanelLeft />
            </button>
            <div class="fileTabs" ref="fileTabs">
              <button
                v-for="f in tabs"
                :key="f.path"
                :title="f.path"
                :class="{ current: f.path === project.active }"
                @click="openFile(f.path)"
                @auxclick.middle="closeTab(f.path)"
              >
                <CodeXml v-if="isVue(f.path)" class="vueIcon" /><FileCode2
                  v-else-if="isHtml(f.path)"
                  class="htmlIcon"
                /><FileType2 v-else class="cssIcon" />{{ filename(f.path)
                }}<i class="dot" v-if="f.text !== f.original" /><span
                  v-if="vue && tabs.length > 1"
                  class="closeTab"
                  title="关闭标签"
                  @click.stop="closeTab(f.path)"
                ></span>
              </button>
            </div>
            <button title="撤销代码修改" @click="editor?.back()"><Undo2 /></button>
            <button title="重做代码修改" @click="editor?.forward()"><Redo2 /></button>
            <button title="下载当前文件" @click="saveFile"><Download /></button>
            <button
              v-if="split"
              class="direction"
              :title="vertical ? '左右分屏' : '上下分屏'"
              @click="vertical = !vertical"
            >
              <Columns2 v-if="vertical" /><Rows2 v-else />
            </button>
            <button v-else title="打开分屏" @click="emit('mode', 'split')"><Rows2 /></button>
          </div>
          <div v-if="!vue && !isHtml(active.path) && !frame.used.has(active.path)" class="unused">
            当前页面未引用此样式表<button @click="addLink">
              关联到 {{ filename(project.entry) }}
            </button>
          </div>
          <SourceEditor ref="editor" :file="active" @edit="edit" @position="position = $event" />
        </div>
      </div>
      <aside v-if="right && split" class="property">
        <div class="railTabs">
          <span class="chosen"><ScanLine />设计属性</span
          ><button @click="emit('mode', 'code')"><CodeXml />代码</button>
        </div>
        <div class="vueMessage" v-if="vue && !inspecting && !problem">
          <MousePointer2 /><strong>交互预览中</strong>
          <p>可以操作页面、跳转路由。返回选取后，点击页面图层即可编辑。</p>
          <button class="outline" @click="inspecting = true">继续编辑图层</button>
        </div>
        <div class="propertyScroll" v-else-if="layer && fields && bounds && !problem">
          <StyleInspector
            :layer="layer"
            :fields="fields"
            :entry="layer.path ?? project.entry"
            :size="bounds"
            :ready="ready"
            @history="(redo) => (redo ? editor?.forward() : editor?.back())"
            @change="changeStyle"
            @text="changeText"
            @locate="locate"
            @preview="previewStyle"
            @cancel="cancelPreview"
          />
        </div>
        <p v-else class="muted">
          {{
            vue && !trusted
              ? '项目源码已就绪。启用预览后，即可选中组件中的元素编辑属性。'
              : '在网页画布中选择元素查看尺寸与样式。'
          }}
        </p>
        <div class="bottomControl">
          <button class="outline" @click="showChanges">
            <FileDiff />查看代码变更 ({{ changed }})
          </button>
        </div>
      </aside>
    </div>
    <div class="statusbar">
      <button
        v-if="frame.missing.length"
        class="warning"
        :title="frame.missing.join('\n')"
        @click="emit('notice', frame.missing.slice(0, 3).join('、') + ' 未加载')"
      >
        <TriangleAlert />{{ frame.missing.length }} 个资源未加载
      </button>
      <span v-if="!frame.missing.length || saved.startsWith('未保存')"
        ><Check v-if="saved.startsWith('网页')" />{{ saved }}</span
      >
      <span class="entry">{{ vue ? project.active : project.entry }}</span>
      <span>{{ position }}</span><span>{{ language(active.path) }}</span>
      <button @click="showChanges"><FileDiff />{{ changed }} 项变更</button>
    </div>
    <dialog v-if="running" class="runner" ref="modal" @close="running = false">
      <div>
        <button @click="modal?.close()"><ArrowLeft />返回工作台</button
        ><strong>{{ project.entry }}</strong
        ><small>{{ vue ? 'Vue 3' : 'HTML + CSS' }}</small>
      </div>
      <iframe
        v-if="vue && compiled"
        title="运行 Vue 工程"
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        :srcdoc="compiled.run"
      />
      <iframe
        v-else
        title="运行网页"
        sandbox=""
        referrerpolicy="no-referrer"
        :srcdoc="frame.srcdoc"
      />
    </dialog>
    <dialog
      v-if="changesOpen"
      ref="changesDialog"
      aria-label="查看代码变更"
      class="changeDialog"
      @close="changesOpen = false"
    >
      <div class="changes">
        <div class="changeTitle">
          <strong>代码变更 · {{ changed }} 个文件</strong
          ><button v-if="active.original !== active.text" @click="reset">
            <RotateCcw />恢复当前文件</button
          ><button class="outline" @click="changesDialog?.close()">关闭</button>
        </div>
        <p v-if="!changed">与打开时的源码一致。</p>
        <div v-for="file in changes" :key="file.path">
          <button class="jump" @click="showFile(file.path)">
            {{ file.path }} <ArrowUpRight />
          </button>
          <pre
            v-if="file.parts"
          ><span v-for="(part,i) in file.parts" :key="i" :class="{added:part.added,removed:part.removed}">{{part.value}}</span></pre>
          <p v-else>文件变化较大，请下载源码后查看。</p>
        </div>
      </div>
    </dialog>
  </div>
</template>
<style scoped src="./studio.css"></style>
