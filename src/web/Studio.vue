<script setup lang="ts">
import { defineAsyncComponent, computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  CodeXml,
  Component,
  Focus,
  ChevronLeft,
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
  ArrowUpRight,
  Sparkles
} from '@lucide/vue'
import { diffLines } from 'diff'
import { strToU8 } from 'fflate'
import { projectHistory, type EditNote } from './history'
import { propertyLabel } from './inspectorGroups'
import LayerTree from './LayerTree.vue'
import {
  ancestors,
  indexLayers,
  layerTitle,
  restoreSelection,
  templateKey,
  type Row
} from './layers'
import { useCanvasPick } from './useCanvasPick'
import StyleInspector from './StyleInspector.vue'
import {
  applyStylePair,
  readStyles,
  stylePatch,
  type Fields,
  type Property,
  type Scope,
  type Patch
} from './styleSource'
import {
  filename,
  importProject,
  isHtml,
  isReact,
  isVue,
  language,
  source,
  type Project
} from './project'
import { hasTailwind } from './tailwindSource'
import { diagnoseProject } from './diagnose'
import { buildSelectiveTexts, createDeliverySummary, createUnifiedPatch } from './deliver'
import { buildAiPrompt, type CheckItem } from './aiHandoff'
import { applyProjectSync, planProjectSync, type ProjectSyncPlan } from './mergeProject'
import { buildPage, type Layer, type VueSnapshot } from './render'
import { download } from '../files'
import type { Mode } from './useProject'

const SourceEditor = defineAsyncComponent(() => import('./SourceEditor.vue'))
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
  export: []
  refreshAssets: []
  open: [action: File[] | 'generate' | 'blank' | 'example' | 'vue' | 'react']
  mode: [mode: Mode]
  compare: [html: string]
}>()
const project = props.project
const app = project.vue ?? project.react
const framework = project.vue ? 'Vue 3' : project.react ? 'React' : ''
const tailwind = computed(() => hasTailwind(project))
const report = computed(() => diagnoseProject(project, new Set(deps.value.keys())))
const visual = computed(() => props.mode === 'visual')
const { past, future, write, step } = projectHistory(project)
const active = computed(() => project.sources.find((f) => f.path === project.active)!)
const editor = ref<InstanceType<typeof SourceEditor>>()

// An explicit jump to source can precede the first lazy mount of CodeMirror.
let pendingRange: { path: string; from: number; to: number } | undefined
function highlight(from: number, to: number) {
  if (editor.value) editor.value.locate(from, to)
  else pendingRange = { path: project.active, from, to }
}
watch(
  editor,
  (view) => {
    if (!view) return
    const range = pendingRange
    pendingRange = undefined
    if (range?.path === project.active) view.locate(range.from, range.to)
  },
  { flush: 'post' }
)
const position = ref('行 1 · 列 1')
const left = ref(innerWidth > 800)
const right = ref(innerWidth > 1080)
const side = ref<'files' | 'layers' | 'assets'>(visual.value ? 'layers' : 'files')
watch(visual, (value) => {
  side.value = value ? 'layers' : 'files'
})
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
const canvas = computed(() => visual.value || split.value)
const frame = shallowRef(buildPage(project, props.urls))
const ready = ref(false)
const problem = ref('')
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
const index = computed(() => indexLayers(frame.value.layers))
const layer = computed(() => index.value.elements.get(selection.value)?.layer)
const trailEl = ref<HTMLElement>()
const trail = computed(() =>
  ancestors(index.value.elements.get(selection.value)).map((row) => row.layer)
)
const ownerFocus = ref('')
const componentTrail = computed(() =>
  ancestors(index.value.components.get(layer.value?.owners?.at(-1)?.id ?? ''))
)
const owner = computed(
  () =>
    componentTrail.value.find((row) => row.id === ownerFocus.value) ?? componentTrail.value.at(-1)
)
const instances = computed(() =>
  layer.value ? (index.value.repeats.get(templateKey(layer.value)) ?? []) : []
)
const instance = computed(() => (layer.value ? instances.value.indexOf(layer.value) : -1))
function stepInstance(by: number) {
  const count = instances.value.length
  if (count) void select(instances.value[(instance.value + by + count) % count])
}
async function focusComponent() {
  const row = owner.value
  if (!row) return
  showFiles('layers')
  if (narrow.matches) right.value = false
  await nextTick()
  layerList.value?.focusComponent(row)
}
function pickRow(row: Row) {
  void select(row.layer, true, row.path ? row.id : '', false)
}
const layerList = ref<InstanceType<typeof LayerTree>>()
const {
  attach,
  hover,
  hovered,
  measureHover,
  hoverStyle,
  hoverBounds,
  panel,
  menu,
  menuKey,
  choose,
  rectStyle,
  dismiss,
  node
} = useCanvasPick(
  iframe,
  index,
  selection,
  computed(() => canvas.value && ready.value && inspecting.value && !problem.value),
  zoom,
  select
)
const fields = shallowRef<Fields>()
const bounds = ref<{ left: number; top: number; width: number; height: number }>()
const peerBounds = ref<{ left: number; top: number; width: number; height: number }[]>([])
const activeScope = ref<Scope>('auto')
const changesOpen = ref(false)
const changesDialog = ref<HTMLDialogElement>()
const aiOpen = ref(false)
const aiDialog = ref<HTMLDialogElement>()
const aiGoal = ref('')
const newCheckText = ref('')
const checks = ref<CheckItem[]>([
  { id: 'empty', label: '空状态 / 初始状态显示正常', done: false },
  { id: 'interact', label: '交互操作后状态与文案更新正确', done: false },
  { id: 'mobile', label: '手机端（390px）布局无溢出', done: false }
])
function openAiDialog() {
  aiOpen.value = true
  nextTick(() => aiDialog.value?.showModal())
}
function addCheck() {
  const label = newCheckText.value.trim()
  if (!label) return
  checks.value.push({ id: 'c-' + Date.now(), label, done: false })
  newCheckText.value = ''
}
const aiPrompt = computed(() =>
  buildAiPrompt({
    project,
    layer: layer.value,
    componentPath: componentTrail.value.map((r) => r.title),
    fields: fields.value,
    route: route.value,
    goal: aiGoal.value,
    checks: checks.value
  })
)
async function copyAiPrompt() {
  await copy(aiPrompt.value)
  emit('notice', '已复制结构化上下文，可粘贴给 Codex 或编程助手')
}

const syncInput = ref<HTMLInputElement>()
const syncDialog = ref<HTMLDialogElement>()
const syncState = ref<{
  incoming: Project
  plan: ProjectSyncPlan
  choices: Record<string, 'incoming' | 'draft'>
}>()
async function loadSyncFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (!files.length) return
  try {
    const incoming = await importProject(files)
    const plan = planProjectSync(project, incoming)
    const choices: Record<string, 'incoming' | 'draft'> = {}
    for (const c of plan.conflicts) choices[c.id] = 'incoming'
    syncState.value = { incoming, plan, choices }
    await nextTick()
    syncDialog.value?.showModal()
  } catch (err) {
    emit('notice', err instanceof Error ? err.message : '无法读取新版工程文件')
  }
}
async function confirmSync() {
  if (!syncState.value) return
  const { incoming, plan, choices } = syncState.value
  applyProjectSync(project, incoming, choices)
  const validPaths = new Set(project.sources.map((f) => f.path))
  for (const path of [...opened.value]) {
    if (!validPaths.has(path)) opened.value.delete(path)
  }
  if (!validPaths.has(project.entry) && project.sources.length) {
    project.entry = project.sources[0].path
  }
  if (!validPaths.has(project.active) && project.sources.length) {
    project.active = validPaths.has(project.entry) ? project.entry : project.sources[0].path
  }
  if (project.active) opened.value.add(project.active)
  past.length = 0
  future.length = 0
  excludedEdits.value = new Set()
  syncDialog.value?.close()
  syncState.value = undefined
  emit('refreshAssets')
  await nextTick()
  refresh()
  emit(
    'notice',
    `已同步新版基线（自动合并 ${plan.autoMergedCount} 个文件，删除 ${plan.deletedCount} 个，处理 ${plan.conflicts.length} 处冲突）`
  )
}
const fileTabs = ref<HTMLElement>()
const opened = ref(new Set([project.active]))
const tabs = computed(() =>
  app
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
const summary = ref(false)
const excludedEdits = ref(new Set<number>())
function toggleEdit(index: number) {
  const next = new Set(excludedEdits.value)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  excludedEdits.value = next
}
const selective = computed(() => buildSelectiveTexts(project, past, excludedEdits.value))
function exportPatch() {
  if (selective.value.conflicts.length) {
    emit('notice', selective.value.conflicts[0])
    return
  }
  const patch = createUnifiedPatch(project, selective.value.texts)
  if (!patch.trim()) {
    emit('notice', '请至少保留一项有效修改后再导出补丁')
    return
  }
  download('frameleaf-changes.patch', strToU8(patch))
}
function copySummary() {
  void copy(createDeliverySummary(project, past, excludedEdits.value))
}
function showChanges() {
  excludedEdits.value = new Set()
  summary.value = visual.value
  changesOpen.value = true
  nextTick(() => changesDialog.value?.showModal())
}
const changes = computed(() =>
  project.sources
    .filter((f) => f.text !== f.original)
    .map((f) => ({
      path: f.path,
      parts: summary.value ? undefined : diffLines(f.original, f.text, { timeout: 100 }),
      steps: summary.value
        ? past
            .map((edit, index) => ({ edit, index }))
            .filter(({ edit }) => edit.path === f.path)
        : []
    }))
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
  if (visual.value) emit('mode', 'split')
  openFile(path)
  changesDialog.value?.close()
}
function openFile(path: string) {
  if (app) {
    if (!path.toLowerCase().includes(filter.value.trim().toLowerCase())) filter.value = ''
    for (const dir of folders.value) if (path.startsWith(dir + '/')) folders.value.delete(dir)
    nextTick(() => fileList.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }))
  }
  opened.value.add(path)
  project.active = path
  if (!app && isHtml(path) && path !== project.entry) {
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
        : project.react
          ? '新建 React TSX/JSX、JS、TS、JSON 或 CSS 文件'
          : '新建 HTML 或 CSS 文件，如 styles/theme.css',
      project.vue
        ? 'src/components/NewCard.vue'
        : project.react
          ? 'src/components/NewCard.tsx'
          : 'new.css'
    )
    ?.trim()
  if (!name) return
  if (
    !/^[\p{L}\d_. -]+(?:\/[\p{L}\d_. -]+)*$/iu.test(name) ||
    !(app ? /\.(vue|[cm]?[jt]sx?|json|css|html?)$/i : /\.(css|html?)$/i).test(name) ||
    name.split('/').some((n) => ['.', '..', '__proto__'].includes(n)) ||
    project.sources.some((f) => f.path === name)
  )
    return emit(
      'notice',
      app ? '请填写有效且不重复的源码文件名' : '请填写不重复的 HTML 或 CSS 文件名'
    )
  const file = source(name, '', true)
  file.text = isVue(name)
    ? '<template>\n  <section>New component</section>\n</template>\n\n<style scoped>\nsection { padding: 16px; }\n</style>\n'
    : isReact(name)
      ? 'export default function NewCard() {\n  return <section>New component</section>\n}\n'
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
  write(
    page,
    /<\/head\s*>/i.test(page.text)
      ? page.text.replace(/<\/head\s*>/i, (m) => '  ' + link + '\n' + m)
      : link + '\n' + page.text
  )
  refresh()
}

const trusted = ref(false)
const building = ref(false)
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
const components = computed(() =>
  project.sources.filter((f) => (project.vue ? isVue(f.path) : project.react ? isReact(f.path) : false))
)
async function compile() {
  if (!app || !trusted.value) return
  const previous = problem.value || building.value ? undefined : compiled.value
  const current = ++generation
  clearTimeout(timeout)
  building.value = true
  problem.value = ''
  try {
    const result = project.vue
      ? await (await import('./vuePreview')).buildVue(project, props.urls, route.value, deps.value)
      : await (await import('./reactPreview')).buildReact(project, props.urls, deps.value)
    if (current !== generation) return
    // Updating only the stylesheet keeps router navigation and component state alive.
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
      problem.value = framework + ' 应用未能在 12 秒内启动，请检查入口或切换组件'
    }, 12000)
  } catch (err) {
    if (current !== generation) return
    building.value = false
    problem.value = String(err instanceof Error ? err.message : err).slice(0, 650)
  }
}
let previousRuntime = ''
function previewApp() {
  previousRuntime = ''
  ownerFocus.value = ''
  trusted.value = true
  if (app) openFile(app.component || project.entry)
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
if (app) window.addEventListener('message', receive)
onUnmounted(() => {
  generation++
  clearTimeout(timeout)
  window.removeEventListener('message', receive)
})
let debounce: number
function edit(text: string) {
  write(active.value, text)
  clearTimeout(debounce)
  debounce = window.setTimeout(refresh, 160)
}
watch(
  () => props.urls,
  () => {
    if (!app || trusted.value) refresh()
  }
)
function refresh() {
  clearTimeout(debounce)
  if (app) {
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
    if (win && ready.value) {
      scrollPosition = { x: win.scrollX, y: win.scrollY }
      nestedScroll = []
      for (let el = currentNode()?.parentElement; el; el = el.parentElement) {
        const id = el.getAttribute('data-fl-node')
        if (id && (el.scrollLeft || el.scrollTop))
          nestedScroll.push({ id, x: el.scrollLeft, y: el.scrollTop })
      }
    }
    ready.value = false
  }
  const previous = layer.value
  const runtimeKey = snapshot ? (compiled.value?.nonce ?? '') : ''
  const sameRuntime = !!runtimeKey && runtimeKey === previousRuntime
  const restored =
    previous && restoreSelection(previous, frame.value.layers, page.layers, sameRuntime)
  const clearSelection = sameRuntime && !restored && (!selection.value || !!previous?.runtimeId)
  if (!restored || restored.id !== previous?.id) nestedScroll = []
  if (runtimeKey !== previousRuntime) ownerFocus.value = ''
  previousRuntime = runtimeKey
  frame.value = page
  selection.value = restored?.id ?? (clearSelection ? '' : (page.layers[0]?.id ?? ''))
  if (!layer.value) {
    fields.value = undefined
    bounds.value = undefined
  }
  if (ready.value) measure()
}
function compare() {
  if (app && (!compiled.value || building.value || problem.value))
    return emit('notice', '请先启用 ' + framework + ' 预览')
  if (!app) refresh()
  emit('compare', frame.value.srcdoc)
}
function run() {
  if (app && (!compiled.value || problem.value || building.value))
    return emit('notice', '请先启用 ' + framework + ' 预览')
  if (!app) refresh()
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
  return node(selection.value)
}
let restore: undefined | (() => void)
let scrollPosition = { x: 0, y: 0 }
let nestedScroll: { id: string; x: number; y: number }[] = []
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
  measureHover()
  const target = currentNode()
  if (!ready.value || !target || (app && !inspecting.value)) return
  const rect = target.getBoundingClientRect()
  bounds.value = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  if (!restore) fields.value = readStyles(target, frame.value.styles, project)
  // Highlight sibling elements sharing the same component template or active shared rule.
  const peers: { left: number; top: number; width: number; height: number }[] = []
  const seen = new Set<Element>([target])
  for (const inst of instances.value) {
    if (inst.id === selection.value) continue
    const el = node(inst.id)
    if (el && !seen.has(el)) {
      seen.add(el)
      const r = el.getBoundingClientRect()
      if (r.width && r.height) peers.push({ left: r.left, top: r.top, width: r.width, height: r.height })
    }
  }
  if (activeScope.value === 'rule' && fields.value) {
    const doc = target.ownerDocument
    const rule = fields.value.width.block ?? fields.value['border-radius'].block
    if (rule && rule.inline === undefined) {
      const sel = rule.scopeId ? rule.selector + '[' + rule.scopeId + ']' : rule.selector
      try {
        for (const el of doc.querySelectorAll(sel)) {
          if (seen.has(el)) continue
          seen.add(el)
          const r = el.getBoundingClientRect()
          if (r.width && r.height)
            peers.push({ left: r.left, top: r.top, width: r.width, height: r.height })
        }
      } catch {
        /* ignore complex selector */
      }
    }
  }
  peerBounds.value = peers
}
// Direct canvas resize handles: live preview while dragging, commit once on pointerup.
let resizeState:
  | {
      axis: 'e' | 's' | 'se'
      startX: number
      startY: number
      startW: number
      startH: number
      nextW?: number
      nextH?: number
    }
  | undefined
function startResize(axis: 'e' | 's' | 'se', e: PointerEvent) {
  if (!bounds.value || !ready.value || building.value || problem.value) return
  if (activeScope.value === 'isolate' && (layer.value?.instances ?? 1) > 1) {
    emit('notice', '无法单独隔离共享模板中的单个实例，已停止写入。')
    return
  }
  e.preventDefault()
  e.stopPropagation()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  resizeState = {
    axis,
    startX: e.clientX,
    startY: e.clientY,
    startW: bounds.value.width,
    startH: bounds.value.height
  }
}
function moveResize(e: PointerEvent) {
  if (!resizeState) return
  const el = currentNode()
  if (!el) return
  const dx = (e.clientX - resizeState.startX) / zoom.value
  const dy = (e.clientY - resizeState.startY) / zoom.value
  if (resizeState.axis === 'e' || resizeState.axis === 'se') {
    const w = Math.max(8, Math.round(resizeState.startW + dx))
    resizeState.nextW = w
    previewStyle('width', w + 'px')
  }
  if (resizeState.axis === 's' || resizeState.axis === 'se') {
    const h = Math.max(8, Math.round(resizeState.startH + dy))
    resizeState.nextH = h
    previewStyle('height', h + 'px')
  }
}
function endResize() {
  if (!resizeState) return
  const { nextW, nextH } = resizeState
  resizeState = undefined
  cancelPreview()
  if (!layer.value || !fields.value) return
  const edits: [Property, string][] = []
  if (nextW !== undefined && nextW !== Math.round(bounds.value?.width ?? 0))
    edits.push(['width', nextW + 'px'])
  if (nextH !== undefined && nextH !== Math.round(bounds.value?.height ?? 0))
    edits.push(['height', nextH + 'px'])
  if (!edits.length) return
  if (edits.length === 1) {
    changeStyle(edits[0][0], edits[0][1], activeScope.value)
    return
  }
  // Batch width + height from corner drag (same-file OR cross-file) into one undoable step.
  try {
    const updates = applyStylePair(
      project,
      layer.value,
      edits[0],
      edits[1],
      fields.value,
      activeScope.value
    )
    if (!updates.length) {
      emit('notice', '无法同时修改宽和高，已取消本次拖拽')
      return
    }
    const batchId = updates.length > 1 ? Date.now() : undefined
    for (let i = 0; i < updates.length; i++) {
      const u = updates[i]
      const file = project.sources.find((f) => f.path === u.path)
      if (!file) continue
      write(
        file,
        u.text,
        {
          target: layerTitle(layer.value),
          label: updates.length === 1 ? '尺寸' : propertyLabel(edits[i][0]),
          before:
            updates.length === 1
              ? Math.round(bounds.value?.width ?? 0) + '×' + Math.round(bounds.value?.height ?? 0)
              : fields.value[edits[i][0]].css || fields.value[edits[i][0]].computed,
          after: updates.length === 1 ? edits[0][1] + ' × ' + edits[1][1] : edits[i][1]
        },
        batchId
      )
    }
    openFile(updates[0].path)
    refresh()
  } catch (err) {
    emit('notice', (err as Error).message)
  }
}
async function locate(name?: Property) {
  if (visual.value) {
    emit('mode', 'split')
    await nextTick()
  }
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
  highlight(field.entry?.start ?? rule.start, field.entry?.end ?? rule.start + rule.selector.length)
}
async function applyPatch(patch: Patch, note: EditNote) {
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
  if (from < 0 || to < from || to > file.text.length)
    return emit('notice', '源码位置已变化，请重新选中元素')
  write(file, file.text.slice(0, from) + insert + file.text.slice(to), note)
  openFile(path)
  refresh()
  await nextTick()
  highlight(from, from + insert.length)
}
async function history(redo = false) {
  cancelPreview()
  try {
    const range = step(redo)
    if (!range) return
    openFile(range.path)
    refresh()
    await nextTick()
    highlight(range.start, range.end)
  } catch (err) {
    emit('notice', (err as Error).message)
  }
}
function changeStyle(name: Property, value: string, scope: Scope) {
  if (!layer.value || !fields.value) return
  if (scope === 'isolate' && (layer.value.instances ?? 1) > 1) {
    emit('notice', '无法单独隔离共享模板中的单个实例，已停止写入。请通过 props 或独立样式区分。')
    return
  }
  const field = fields.value[name]
  if (layer.value.bound && currentNode()?.style.getPropertyValue(name)) {
    emit('notice', '此属性由动态样式控制，请在模板或脚本中修改绑定')
    return
  }
  try {
    void applyPatch(stylePatch(project, layer.value, name, value, field, scope), {
      target: layerTitle(layer.value),
      label: propertyLabel(name),
      before: field.css || field.computed,
      after: value
    })
  } catch (e) {
    emit('notice', (e as Error).message)
  }
}
function changeText(value: string) {
  const item = layer.value
  const text = item?.text
  if (!item || !text || value === text.value) return
  if (activeScope.value === 'isolate' && (item.instances ?? 1) > 1) {
    emit('notice', '无法单独隔离共享模板中的单个实例，已停止写入。请通过 props 或条件逻辑区分。')
    return
  }
  void applyPatch(
    {
      path: item.path ?? project.entry,
      from: text.from,
      to: text.to,
      insert: value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('{{', project.vue ? '&#123;&#123;' : '{{')
        .replaceAll('{', project.react ? '&#123;' : '{')
        .replaceAll('}', project.react ? '&#125;' : '}')
    },
    { target: layerTitle(item), label: '文本', before: text.value, after: value }
  )
}
function loaded() {
  const doc = iframe.value?.contentDocument
  if (!doc || doc.URL !== 'about:srcdoc') return
  ready.value = true
  doc.defaultView?.scrollTo(scrollPosition.x, scrollPosition.y)
  for (const { id, x, y } of nestedScroll) node(id)?.scrollTo(x, y)
  nestedScroll = []
  doc.addEventListener('keydown', shortcut, true)
  doc.addEventListener('scroll', measure, true)
  doc.addEventListener('load', measure, true)
  doc.addEventListener('transitionend', measure, true)
  doc.addEventListener('pointerout', () => requestAnimationFrame(measure))
  doc.addEventListener('pointerover', () => requestAnimationFrame(measure))
  attach(doc)
  measure()
  void doc.fonts.ready.then(measure)
}
async function select(item: Layer, scroll = true, componentId = '', reveal = true) {
  cancelPreview()
  ownerFocus.value = componentId
  selection.value = item.id
  const returning = canvas.value && !inspecting.value
  if (canvas.value) {
    inspecting.value = true
    right.value = true
    if (narrow.matches) left.value = false
  }
  openFile(item.path ?? project.entry)
  if (returning) await nextTick()
  if (scroll) currentNode()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  measure()
  await nextTick()
  if (reveal) layerList.value?.reveal(true)
  highlight(item.from, item.to)
}
watch([left, inspecting], () => dismiss())
watch([selection, canvas], () =>
  nextTick(() => {
    if (trailEl.value) trailEl.value.scrollLeft = trailEl.value.scrollWidth
  })
)
function shortcut(e: KeyboardEvent) {
  if (
    props.mode === 'design' ||
    !(e.metaKey || e.ctrlKey) ||
    e.altKey ||
    e.isComposing ||
    document.querySelector('dialog[open]')
  )
    return
  const key = e.key.toLowerCase()
  if (
    key === 'f' &&
    e.shiftKey &&
    canvas.value &&
    !(e.target as HTMLElement)?.closest?.('.cm-editor')
  ) {
    e.preventDefault()
    showFiles('layers')
    if (narrow.matches) right.value = false
    nextTick(() => layerList.value?.find())
  } else if (key === 's') {
    e.preventDefault()
    if (visual.value) {
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
      emit('export')
    } else saveFile()
  } else if (
    (key === 'z' || key === 'y') &&
    !(e.target as HTMLElement)?.closest?.('input,textarea,select')
  ) {
    e.preventDefault()
    e.stopPropagation()
    void history(e.shiftKey || key === 'y')
  }
}
window.addEventListener('keydown', shortcut, true)
onUnmounted(() => window.removeEventListener('keydown', shortcut, true))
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
  if (confirm('恢复当前文件到打开时的内容？此操作可撤销。')) {
    write(active.value, active.value.original)
    refresh()
  }
}
function toggleFolder(path: string) {
  if (folders.value.has(path)) folders.value.delete(path)
  else folders.value.add(path)
}
const outline = computed(() => (bounds.value ? rectStyle(bounds.value) : undefined))
</script>
<template>
  <div class="studio" :class="{ visual }">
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
          <strong>{{ project.vue ? 'Vue 工程' : project.react ? 'React 工程' : '网页文件' }}</strong>
          <button v-if="!visual" title="新建源码文件" @click="createFile"><Plus /></button>
          <button title="导入文件夹" @click="emit('folder')"><FolderOpen /></button>
        </div>
        <label class="findFile" v-if="side === 'files' && app"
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
            :title="
              visual && !row.folder && (app || !isHtml(row.path))
                ? '在分屏中查看 ' + row.path
                : row.path
            "
            class="treeRow"
            :class="{ selected: project.active === row.path }"
            :style="{ paddingLeft: 10 + row.depth * 15 + 'px' }"
            @click="
              row.folder
                ? toggleFolder(row.path)
                : visual && (app || !isHtml(row.path))
                  ? showFile(row.path)
                  : openFile(row.path)
            "
          >
            <template v-if="row.folder"
              ><ChevronRight v-if="!filter && folders.has(row.path)" /><ChevronDown
                v-else /><Folder
            /></template>
            <CodeXml v-else-if="isVue(row.path) || isReact(row.path)" class="vueIcon" /><FileCode2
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
        <LayerTree
          ref="layerList"
          :index="index"
          :visual="visual"
          :vue-project="!!app"
          :ready="ready && (!app || trusted)"
          :selected="selection"
          :owner="owner?.id"
          :hovered="hovered?.id"
          @pick="pickRow"
          @hover="hover"
        />
        <div class="quick">
          <button @click="emit('open', 'example')"><SquareArrowOutUpRight />响应式示例</button>
          <button class="vueExample" @click="emit('open', 'vue')"><CodeXml />Vue 示例</button>
          <button class="vueExample" @click="emit('open', 'react')"><CodeXml />React</button>
          <button title="新建网页" @click="emit('open', 'blank')"><FilePlus2 />新建网页</button>
        </div>
      </aside>
      <div
        class="center"
        ref="center"
        :class="{ horizontal: !vertical && split, dragging }"
        :style="{ '--fraction': fraction * 100 + '%' }"
      >
        <div class="browserPane" v-show="canvas">
          <div class="devices">
            <button title="切换文件栏" @click="togglePane('left')"><PanelLeft /></button>
            <div v-if="visual" class="visualHistory">
              <button title="撤销修改" :disabled="!past.length" @click="history()">
                <Undo2 />
              </button>
              <button title="重做修改" :disabled="!future.length" @click="history(true)">
                <Redo2 />
              </button>
            </div>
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
              <button
                title="在桌面与手机断点间快速切换复核"
                @click="project.width <= 760 ? preset(1440, 900) : preset(390, 844)"
              >
                {{ project.width <= 760 ? '⇄ 桌面' : '⇄ 手机' }}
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
          <div class="vueBar" v-if="app">
            <strong><CodeXml /> {{ framework }}</strong>
            <select
              :aria-label="(project.vue ? 'Vue' : 'React') + ' 预览入口'"
              v-model="app.component"
              @change="trusted && previewApp()"
            >
              <option value="">应用 · {{ app.main || project.entry }}</option>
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
            <div v-if="app && !trusted" class="vueTrust">
              <CodeXml /><strong>已载入 {{ project.sources.length }} 个源码文件</strong>
              <p>
                {{ report.framework }} · {{ report.styling.join(' / ') }} ·
                预览会在隔离窗口运行项目脚本，请仅运行可信项目。
              </p>
              <ul class="diagList" aria-label="项目导入诊断">
                <li v-for="(item, idx) in report.items" :key="idx" :class="'diag-' + item.level">
                  <b>{{ item.title }}</b>
                  <span>{{ item.detail }}</span>
                </li>
              </ul>
              <button class="primary" @click="previewApp">信任并预览</button>
            </div>
            <div class="vueProblem" role="alert" v-else-if="app && problem">
              <strong>{{ framework }} 预览失败</strong>
              <p>{{ problem }}</p>
              <p v-if="problem.includes('未提供依赖')">
                在 Frameleaf 目录运行 npm run vue:deps -- 项目路径 包名，通过上方「依赖」加载生成的
                JSON。
              </p>
              <button @click="refresh">重新编译</button>
            </div>
            <div
              v-if="app && compiled"
              v-show="!problem"
              :class="['runtimeBox', { interactive: !inspecting && !problem }]"
              :style="scaleBox"
            >
              <iframe
                class="vueRuntime"
                :key="compiled.nonce"
                :title="framework + ' 交互预览'"
                ref="runtime"
                sandbox="allow-scripts"
                referrerpolicy="no-referrer"
                :srcdoc="compiled.srcdoc"
                :style="webStyle"
              />
            </div>

            <div
              class="livePaper"
              v-show="!app || (trusted && inspecting && !problem)"
              :style="scaleBox"
            >
              <iframe
                :class="{ waiting: app && !ready }"
                ref="iframe"
                title="实时网页画布"
                sandbox="allow-same-origin"
                referrerpolicy="no-referrer"
                :srcdoc="frame.srcdoc"
                :style="webStyle"
                @load="loaded"
              />
              <div
                class="peerMark"
                v-for="(peer, idx) in inspecting && ready ? peerBounds : []"
                :key="idx"
                :style="rectStyle(peer)"
              />
              <div
                class="mark"
                v-if="bounds && inspecting && ready && bounds.width && bounds.height"
                :style="outline"
              >
                <span
                  class="resizeHandle e"
                  data-handle="e"
                  title="拖动调整宽度"
                  @pointerdown="startResize('e', $event)"
                  @pointermove="moveResize"
                  @pointerup="endResize"
                  @lostpointercapture="endResize"
                />
                <span
                  class="resizeHandle s"
                  data-handle="s"
                  title="拖动调整高度"
                  @pointerdown="startResize('s', $event)"
                  @pointermove="moveResize"
                  @pointerup="endResize"
                  @lostpointercapture="endResize"
                />
                <span
                  class="resizeHandle se"
                  data-handle="se"
                  title="拖动调整宽高"
                  @pointerdown="startResize('se', $event)"
                  @pointermove="moveResize"
                  @pointerup="endResize"
                  @lostpointercapture="endResize"
                />
                <span
                  class="sizeBadge"
                  v-if="visual && bounds.width * zoom > 68"
                  :class="{
                    inside: (bounds.top + bounds.height) * zoom + 23 > project.height * zoom
                  }"
                >
                  {{ Math.round(bounds.width) }} × {{ Math.round(bounds.height) }}
                </span>
              </div>
              <div
                class="hoverMark"
                v-if="
                  hovered &&
                  hoverBounds &&
                  hoverBounds.width &&
                  hoverBounds.height &&
                  inspecting &&
                  ready
                "
                :style="hoverStyle"
              >
                <span :class="{ below: hoverBounds.top * zoom < 22 }">{{
                  layerTitle(hovered)
                }}</span>
              </div>
            </div>
          </div>
          <nav ref="trailEl" class="trail" v-if="canvas" aria-label="图层路径">
            <Layers />
            <template v-if="inspecting && trail.length && (!app || trusted)">
              <template v-for="item in trail" :key="item.id">
                <ChevronRight />
                <button
                  :title="item.name"
                  :aria-current="item.id === selection"
                  @pointerenter="hover(item)"
                  @pointerleave="hover()"
                  @click="select(item)"
                >
                  {{ layerTitle(item) }}
                </button>
              </template>
            </template>
            <span v-else>{{ inspecting ? '选择图层以编辑属性' : '返回选取模式以编辑图层' }}</span>
          </nav>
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
        <div class="codePane" v-if="!visual && mode !== 'design'">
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
                <CodeXml v-if="isVue(f.path) || isReact(f.path)" class="vueIcon" /><FileCode2
                  v-else-if="isHtml(f.path)"
                  class="htmlIcon"
                /><FileType2 v-else class="cssIcon" />{{ filename(f.path)
                }}<i class="dot" v-if="f.text !== f.original" /><span
                  v-if="app && tabs.length > 1"
                  class="closeTab"
                  title="关闭标签"
                  @click.stop="closeTab(f.path)"
                ></span>
              </button>
            </div>
            <button title="撤销代码修改" @click="history()"><Undo2 /></button>
            <button title="重做代码修改" @click="history(true)"><Redo2 /></button>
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
          <div v-if="!app && !isHtml(active.path) && !frame.used.has(active.path)" class="unused">
            当前页面未引用此样式表<button @click="addLink">
              关联到 {{ filename(project.entry) }}
            </button>
          </div>
          <SourceEditor ref="editor" :file="active" @edit="edit" @position="position = $event" />
        </div>
      </div>
      <aside v-if="right && canvas" class="property">
        <div class="railTabs">
          <span class="chosen"><ScanLine />设计属性</span
          ><button @click="emit('mode', 'code')"><CodeXml />代码</button>
        </div>
        <div class="vueMessage" v-if="app && !inspecting && !problem">
          <MousePointer2 /><strong>交互预览中</strong>
          <p>可以操作页面、跳转路由。返回选取后，点击页面图层即可编辑。</p>
          <button class="outline" @click="inspecting = true">继续编辑图层</button>
        </div>
        <div class="propertyScroll" v-else-if="layer && fields && bounds && !problem">
          <div v-if="componentTrail.length" class="ownerNav">
            <nav aria-label="组件路径">
              <template v-for="(row, i) of componentTrail" :key="row.id">
                <ChevronRight v-if="i" /><Component v-else />
                <button
                  :title="row.path"
                  :aria-current="owner?.id === row.id"
                  @click="select(row.layer, true, row.id)"
                  @pointerenter="hover(row.layer)"
                  @pointerleave="hover()"
                >
                  {{ row.title }}<small v-if="row.number"> #{{ row.number }}</small>
                </button>
              </template>
              <button
                v-if="owner"
                class="focusComponent"
                title="聚焦组件图层"
                @click="focusComponent"
              >
                <Focus />
              </button>
            </nav>
            <div v-if="instances.length > 1" class="instanceNav">
              同模板实例
              <button title="上一个实例" @click="stepInstance(-1)"><ChevronLeft /></button>
              <span>{{ instance + 1 }} / {{ instances.length }}</span>
              <button title="下一个实例" @click="stepInstance(1)"><ChevronRight /></button>
            </div>
          </div>
          <StyleInspector
            :layer="layer"
            :visual="visual"
            :tailwind="tailwind"
            :fields="fields"
            :entry="layer.path ?? project.entry"
            :size="bounds"
            :ready="ready && !building"
            @history="history"
            @change="changeStyle"
            @scope-change="(s) => { activeScope = s; measure() }"
            @text="changeText"
            @locate="locate"
            @preview="previewStyle"
            @cancel="cancelPreview"
          />
        </div>
        <p v-else class="muted">
          {{
            app && !trusted
              ? '项目源码已就绪。启用预览后，即可选中组件中的元素编辑属性。'
              : '在网页画布中选择元素查看尺寸与样式。'
          }}
        </p>
        <div class="bottomControl">
          <input
            ref="syncInput"
            type="file"
            accept=".zip"
            hidden
            @change="loadSyncFiles"
          />
          <button class="outline" title="导入同事或 AI 更新后的新版工程 ZIP 并合并冲突" @click="syncInput?.click()">
            <RotateCcw />同步新版
          </button>
          <button class="outline" @click="openAiDialog">
            <Sparkles />AI 协同
          </button>
          <button class="outline" @click="showChanges">
            <FileDiff />{{ visual ? '查看修改' : '查看代码变更' }} ({{ changed }})
          </button>
        </div>
      </aside>
    </div>
    <div
      v-if="menu"
      class="pickMenu"
      role="menu"
      aria-label="选择图层"
      ref="panel"
      @keydown="menuKey"
      :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
    >
      <strong>选择图层</strong>
      <button
        v-for="item in menu.items"
        :key="item.id"
        role="menuitem"
        @click="choose(item)"
        @focus="hover(item)"
        @pointerenter="hover(item)"
      >
        <Check v-if="item.id === selection" /><Layers v-else /><span>{{ layerTitle(item) }}</span
        ><small>{{ item.tag }}</small>
      </button>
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
      <span class="entry">{{ app ? project.active : project.entry }}</span>
      <template v-if="!visual"
        ><span>{{ position }}</span
        ><span>{{ language(active.path) }}</span></template
      >
      <button @click="showChanges"><FileDiff />{{ changed }} 项变更</button>
    </div>
    <dialog v-if="running" class="runner" ref="modal" @close="running = false">
      <div>
        <button @click="modal?.close()"><ArrowLeft />返回工作台</button
        ><strong>{{ project.entry }}</strong
        ><small>{{ framework || 'HTML + CSS' }}</small>
      </div>
      <iframe
        v-if="app && compiled"
        :title="'运行 ' + framework + ' 工程'"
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
      :aria-label="summary ? '修改摘要' : '查看代码变更'"
      class="changeDialog"
      @close="changesOpen = false"
    >
      <div class="changes">
        <div class="changeTitle">
          <strong>{{ summary ? '按项交付摘要' : '代码变更' }} · {{ changed }} 个文件</strong>
          <button v-if="changed" @click="summary = !summary">
            {{ summary ? '查看源码差异' : '按项筛选' }}
          </button>
          <button v-if="!summary && active.original !== active.text" @click="reset">
            <RotateCcw />恢复当前文件</button
          ><button class="outline" @click="changesDialog?.close()">关闭</button>
        </div>
        <p v-if="!changed">与打开时的源码一致。</p>
        <div v-if="summary && selective.conflicts.length" class="patchConflict" role="alert">
          {{ selective.conflicts.join('；') }}
        </div>
        <div v-for="file in changes" :key="file.path">
          <section class="fileSummary" v-if="summary">
            <strong>{{ file.path }}</strong>
            <p v-if="!file.steps.length">已保存的草稿包含修改</p>
            <label v-for="{ edit, index } in file.steps" :key="index" class="stepCheck">
              <input
                type="checkbox"
                :checked="!excludedEdits.has(index)"
                @change="toggleEdit(index)"
              />
              <div>
                <template v-if="edit.note">
                  <b>{{ edit.note.target }} · {{ edit.note.label }}</b>
                  <span
                    >{{ edit.note.before || '空' }} → <em>{{ edit.note.after || '空' }}</em></span
                  >
                </template>
                <span v-else>手动编辑了文件</span>
              </div>
            </label>
          </section>
          <template v-else>
            <button class="jump" @click="showFile(file.path)">
              {{ file.path }} <ArrowUpRight />
            </button>
            <pre
              v-if="file.parts"
            ><span v-for="(part,i) in file.parts" :key="i" :class="{added:part.added,removed:part.removed}">{{part.value}}</span></pre>
            <p v-else>文件变化较大，请下载源码后查看。</p>
          </template>
        </div>
        <footer v-if="changed">
          <span>勾选要交付的修改项，导出标准 Unified Diff 补丁可直接 git apply。</span>
          <div class="deliverActions">
            <button class="outline" @click="copySummary"><Copy />复制摘要</button>
            <button
              class="outline"
              :disabled="!!selective.conflicts.length"
              @click="exportPatch"
            >
              <FileDiff />导出补丁 (.patch)
            </button>
            <button class="primary" @click="emit('export')"><Download />导出 ZIP</button>
          </div>
        </footer>
      </div>
    </dialog>
    <dialog
      v-if="aiOpen"
      ref="aiDialog"
      aria-label="AI 协同与验收"
      class="changeDialog aiDialog"
      @close="aiOpen = false"
    >
      <div class="changes">
        <div class="changeTitle">
          <strong><Sparkles /> AI 协同与状态验收</strong>
          <button class="outline" @click="aiDialog?.close()">关闭</button>
        </div>
        <p class="aiMeta">
          目标：<b>{{ layer ? (layer.path ?? project.entry) + ' · L' + layer.line : project.entry }}</b>
          <span v-if="componentTrail.length"> · {{ componentTrail.map((r) => r.title).join(' → ') }}</span>
          · 视口 {{ project.width }}×{{ project.height }}
        </p>
        <label class="aiField">
          <span>要交给 Codex / 编程助手的新需求或交互逻辑</span>
          <textarea
            aria-label="新需求描述"
            rows="3"
            v-model="aiGoal"
            placeholder="例如：尚未收藏任何路线时，在 Saved 页显示返回探索页的按钮，收藏后隐藏。"
          />
        </label>
        <div class="aiChecklist">
          <strong>多状态验收清单（{{ checks.filter((c) => c.done).length }} / {{ checks.length }}）</strong>
          <label v-for="item in checks" :key="item.id" class="stepCheck">
            <input type="checkbox" v-model="item.done" />
            <span>{{ item.label }}</span>
          </label>
          <div class="addCheckRow">
            <input
              type="text"
              aria-label="添加验收项"
              v-model="newCheckText"
              placeholder="补充验收场景，如：取消收藏后入口恢复"
              @keydown.enter.prevent="addCheck"
            />
            <button class="outline" type="button" @click="addCheck"><Plus />添加</button>
          </div>
        </div>
        <div class="aiPreview">
          <strong>生成的结构化上下文预览</strong>
          <pre class="promptBox" aria-label="AI 上下文预览">{{ aiPrompt }}</pre>
        </div>
        <footer>
          <span>复制后交给 Codex 补齐逻辑，改完回到 Frameleaf 做视觉精修与验收。</span>
          <button class="primary" @click="copyAiPrompt"><Copy />复制给 Codex / AI</button>
        </footer>
      </div>
    </dialog>
    <dialog
      v-if="syncState"
      ref="syncDialog"
      aria-label="同步新版工程"
      class="changeDialog syncDialog"
      @close="syncState = undefined"
    >
      <div class="changes">
        <div class="changeTitle">
          <strong><RotateCcw /> 同步新版工程（三方合并）</strong>
          <button class="outline" @click="syncDialog?.close()">取消</button>
        </div>
        <p class="aiMeta">
          新增 {{ syncState.plan.addedCount }} 个文件 · 更新 {{ syncState.plan.updatedCount }} 个 ·
          删除 {{ syncState.plan.deletedCount }} 个 · 自动保留非冲突修改
          {{ syncState.plan.autoMergedCount }} 个 ·
          <b>{{ syncState.plan.conflicts.length }} 处冲突</b>
        </p>
        <p v-if="!syncState.plan.conflicts.length" class="syncClean">
          所有同事/AI 新增逻辑与你的视觉修改均无冲突，可直接安全合并到最新基线。
        </p>
        <div v-for="c in syncState.plan.conflicts" :key="c.id" class="conflictCard">
          <div class="conflictHead">
            <b>{{ c.path }} · 第 {{ c.line }} 行</b>
            <div class="conflictToggle">
              <button
                type="button"
                :aria-pressed="syncState.choices[c.id] === 'incoming'"
                @click="syncState.choices[c.id] = 'incoming'"
              >
                保留新版
              </button>
              <button
                type="button"
                :aria-pressed="syncState.choices[c.id] === 'draft'"
                @click="syncState.choices[c.id] = 'draft'"
              >
                使用我的改动
              </button>
            </div>
          </div>
          <div class="conflictCompare">
            <div>
              <small>新版（同事 / AI）</small>
              <pre>{{ c.incomingText || '（已删除）' }}</pre>
            </div>
            <div>
              <small>我的视觉草稿</small>
              <pre>{{ c.draftText || '（已删除）' }}</pre>
            </div>
          </div>
        </div>
        <footer>
          <span>合并后将以新版文件作为新基线，下一轮导出的补丁仅包含相对新版的改动。</span>
          <button class="primary" @click="confirmSync"><Check />确认合并到最新基线</button>
        </footer>
      </div>
    </dialog>
  </div>
</template>
<style scoped src="./studio.css"></style>
