<script setup lang="ts">
import {
  defineAsyncComponent,
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch
} from 'vue'
import { createDefaultEditorState, createEditor } from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { provideEditor } from '@open-pencil/vue'
import { CanvasRoot, CanvasSurface } from '@open-pencil/vue/canvas'
import {
  Play,
  Trash2,
  Rows2,
  ScanEye,
  Folder,
  Boxes,
  Undo2,
  Redo2,
  Download,
  FilePlus2,
  Folders,
  FolderOpen,
  MousePointer2,
  Frame,
  Square,
  Circle,
  Type,
  Hand,
  Image as Picture,
  Minus,
  Plus,
  Scan,
  Layers,
  ChevronRight,
  ChevronDown,
  EyeOff,
  Eye,
  Component,
  PanelsTopLeft,
  CodeXml,
  PenTool,
  Check,
  LockKeyhole,
  PanelLeft,
  PanelRight,
  Search,
  X,
  Keyboard
} from '@lucide/vue'
import { sample, rgb } from './sample'
import { download, localDraft, parse, serialize } from './files'
import Inspector from './Inspector.vue'
import Review from './Review.vue'
import { useProject } from './web/useProject'
import { isCode } from './web/project'
import CodePanel from './CodePanel.vue'

const Studio = defineAsyncComponent(() => import('./web/Studio.vue'))
const graph = new SceneGraph()
const state = reactive(createDefaultEditorState(graph.getPages()[0]!.id))
const ed = createEditor({ graph, state })
provideEditor(ed)
const tools = [
  ['SELECT', MousePointer2, '选择', 'V'],
  ['HAND', Hand, '抓手', 'H'],
  ['FRAME', Frame, '画框', 'F'],
  ['RECTANGLE', Square, '矩形', 'R'],
  ['ELLIPSE', Circle, '椭圆', 'O'],
  ['TEXT', Type, '文本', 'T']
] as const
const input = ref<HTMLInputElement>()
const projectDir = ref<HTMLInputElement>()
const assetInput = ref<HTMLInputElement>()

const {
  mode,
  web,
  open,
  project,
  saved,
  loading,
  changed,
  urls,
  version,
  exportWeb,
  refreshAssets,
  recent,
  current,
  remove
} = useProject(ed, notify)
const hub = ref<HTMLDialogElement>()
const hubOpen = ref(false)
function showHub() {
  hubOpen.value = true
  nextTick(() => hub.value?.showModal())
}
function pickProject(picker?: HTMLInputElement) {
  hub.value?.close()
  picker?.click()
}
function startVisual(action?: Parameters<typeof open>[1]) {
  hub.value?.close()
  void open('visual', action)
}
const studio = ref<InstanceType<typeof Studio>>()
const resourceTab = ref(false)
const reviewing = ref(false)
const reviewHtml = ref('')
const reviewSide = ref(false)
function review(html = '', side = true) {
  reviewHtml.value = html
  reviewSide.value = side
  reviewing.value = true
}
async function filesPanel() {
  await open('split')
  await nextTick()
  if (web.value) studio.value?.showFiles('files')
}
function importFiles(files?: FileList | null) {
  dragging.value = false
  if (!files?.length) return
  const list = Array.from(files)
  if (list.some((f) => isCode(f.name))) startVisual(list)
  else if (list.length > 1) notify('请一次导入一个设计文件，或同时选择 HTML、CSS 和图片')
  else {
    mode.value = 'design'
    void load(list[0])
  }
}
const code = ref(false)
const left = ref(window.innerWidth > 860)
const right = ref(window.innerWidth > 700)
const compact = matchMedia('(max-width: 700px)')
function compactChanged() {
  left.value = !compact.matches
  right.value = !compact.matches
}
compact.addEventListener('change', compactChanged)
const search = ref(false)
const query = ref('')
const folded = ref(new Set<string>())
const title = ref('音乐播放器')
const status = ref('准备中')
const busy = ref('正在加载画布…')
const fatal = ref('')
const notice = ref('')
const help = ref(false)
const dragging = ref(false)
const revision = ref(0)
const undo = computed(() => {
  void revision.value
  return { back: ed.undo.canUndo, forward: ed.undo.canRedo }
})
const pages = computed(() => {
  void state.sceneVersion
  return ed.graph.getPages()
})
const rows = computed(() => {
  void state.sceneVersion
  const result: { node: SceneNode; depth: number }[] = []
  const filter = query.value.trim().toLowerCase()
  function visit(parent: string, depth: number) {
    for (const node of ed.graph.getChildren(parent)) {
      if (!filter || node.name.toLowerCase().includes(filter))
        result.push({ node, depth: filter ? 0 : depth })
      if (node.childIds.length && (filter || !folded.value.has(node.id))) visit(node.id, depth + 1)
    }
  }
  visit(state.currentPageId, 0)
  return result
})
function icon(n: SceneNode) {
  if (n.fills.some((f) => f.type === 'IMAGE')) return Picture
  return (
    (
      {
        FRAME: Frame,
        TEXT: Type,
        ELLIPSE: Circle,
        GROUP: Layers,
        COMPONENT: Component,
        VECTOR: PenTool
      } as Record<string, typeof Frame>
    )[n.type] ?? Square
  )
}
function focusLayer(id: string) {
  ed.select([id])
  ed.zoomToSelection()
}
function toggleSearch() {
  search.value = !search.value
  query.value = ''
}
function toggle(id: string) {
  if (folded.value.has(id)) folded.value.delete(id)
  else folded.value.add(id)
}
function tree() {
  folded.value = new Set(ed.graph.getChildren(state.currentPageId).flatMap((n) => n.childIds))
  query.value = ''
}
watch(() => state.currentPageId, tree)
watch(
  () => [...state.selectedIds],
  (ids) => {
    for (const id of ids) {
      let n = ed.graph.getNode(id)
      while (n?.parentId) {
        folded.value.delete(n.parentId)
        n = ed.graph.getNode(n.parentId)
      }
    }
  }
)
let notifyTimer: number
function notify(message: string) {
  notice.value = message
  clearTimeout(notifyTimer)
  notifyTimer = window.setTimeout(() => (notice.value = ''), 3600)
}
let saveTimer: number
let active = false
let serial = Promise.resolve()
function schedule() {
  revision.value++
  if (!active) return
  status.value = '保存中…'
  const version = revision.value
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    serial = serial
      .then(async () => {
        if (version !== revision.value) return
        const draft = await serialize(ed.graph, title.value)
        if (version !== revision.value) return
        await localDraft(draft)
        if (version === revision.value) status.value = '已保存到本地'
      })
      .catch(() => {
        status.value = '未保存，请下载备份'
      })
  }, 500)
}
ed.onEditorEvent('history:changed', schedule)
watch(() => state.pageColor, schedule, { deep: true })
function rename(e: Event) {
  const el = e.target as HTMLInputElement
  title.value = el.value = el.value.trim() || title.value
  schedule()
}
function fit() {
  ed.setViewportChrome({ left: 0, right: 0, top: 30, bottom: 85 })
  if (ed.graph.getChildren(state.currentPageId).length) ed.zoomToFit()
  else ed.centerOn(0, 0, 1)
}
function fitSample() {
  const { width, height } = ed.getViewportSize()
  const zoom = Math.max(0.1, Math.min(1, (width - 70) / 336, (height - 166) / 568))
  ed.centerOn(168, 284 + 26 / zoom, zoom)
}
function replace(g: SceneGraph, name: string) {
  const prev = ed.graph
  ed.clearSelection()
  ed.setTool('SELECT')
  ed.replaceGraph(g)
  ed.releaseGraphResources(prev)
  title.value = name
  tree()
  revision.value++
}
async function ready() {
  try {
    const saved = await localDraft()
    if (saved) {
      replace(await parse('draft.fig', saved.bytes), saved.title)
      status.value = '已保存到本地'
      fit()
    } else {
      ed.setPageColor(rgb('F1F2F6'))
      sample(ed)
      tree()
      ed.requestRender()
      fitSample()
      status.value = '示例文件'
    }
  } catch (error) {
    console.error(error)
    status.value = '未恢复草稿'
    notify('读取本地草稿失败。请导入备份或新建文件。')
  } finally {
    await nextTick()
    active = true
    busy.value = ''
  }
}
function confirmReplace() {
  return (
    status.value === '示例文件' ||
    window.confirm('将替换当前画布和本地草稿。如需保留，请先取消并下载设计文件。')
  )
}
function blank() {
  if (!confirmReplace()) return
  replace(new SceneGraph(), '未命名设计')
  ed.setPageColor(rgb('F1F2F6'))
  fit()
  schedule()
}
async function load(file?: File) {
  dragging.value = false
  if (!file || busy.value) return
  busy.value = '正在导入…'
  try {
    if (/\.(png|jpe?g|webp|svg)$/i.test(file.name)) {
      const { width, height } = ed.getViewportSize()
      const x = (width / 2 - state.panX) / state.zoom,
        y = (height / 2 - state.panY) / state.zoom
      const done = /\.svg$/i.test(file.name)
        ? await ed.pasteSVG(await file.text(), x, y)
        : await ed.placeImageFiles([file], x, y)
      if (!done) throw Error('图片无法解码')
      fit()
    } else {
      if (!/\.(fig|pen|sketch)$/i.test(file.name)) throw Error('格式不支持')
      const next = await parse(file.name, new Uint8Array(await file.arrayBuffer()))
      if (!confirmReplace()) {
        ed.releaseGraphResources(next)
        return
      }
      replace(next, file.name.replace(/\.[^.]+$/, '') || '未命名设计')
      fit()
    }
    schedule()
    notify('已导入 ' + file.name)
  } catch (e) {
    console.warn(e)
    notify('导入失败，请检查文件格式和内容')
  } finally {
    busy.value = ''
  }
}
function choose(e: Event) {
  const el = e.target as HTMLInputElement
  importFiles(el.files)
  el.value = ''
}
async function save() {
  try {
    const draft = await serialize(ed.graph, title.value)
    download(draft.title + '.fig', draft.bytes)
  } catch {
    notify('无法导出，请检查当前文档')
  }
}
async function changePage(e: Event) {
  busy.value = '正在打开页面…'
  try {
    await ed.switchPage((e.target as HTMLSelectElement).value)
    fit()
  } catch {
    notify('无法打开此页面')
  } finally {
    busy.value = ''
  }
}
function key(e: KeyboardEvent) {
  if (
    web.value ||
    hub.value?.open ||
    reviewing.value ||
    busy.value ||
    state.editingTextId ||
    e.isComposing ||
    e.defaultPrevented ||
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement
  )
    return
  const k = e.key.toUpperCase()
  if (help.value) {
    if (k === 'ESCAPE') help.value = false
    return
  }
  if (e.metaKey || e.ctrlKey) {
    if (k === 'Z') e.shiftKey ? ed.redoAction() : ed.undoAction()
    else if (k === 'S') void save()
    else if (k === 'D') ed.duplicateSelected()
    else if (k === 'A') ed.selectAll()
    else return
  } else if (k === 'DELETE' || k === 'BACKSPACE') ed.deleteSelected()
  else if (k === 'ESCAPE') {
    ed.setTool('SELECT')
    ed.clearSelection()
  } else if (k === '1') fit()
  else {
    const tool = tools.find((t) => t[3] === k)
    if (!tool) return
    ed.setTool(tool[0])
  }
  e.preventDefault()
}
function beforeLeave(e: BeforeUnloadEvent) {
  if ([status.value, saved.value].some((t) => t.startsWith('保存中') || t.startsWith('未保存')))
    e.preventDefault()
}
onMounted(() => {
  window.addEventListener('keydown', key)
  window.addEventListener('beforeunload', beforeLeave)
})
onUnmounted(() => {
  window.removeEventListener('keydown', key)
  window.removeEventListener('beforeunload', beforeLeave)
  clearTimeout(saveTimer)
  clearTimeout(notifyTimer)
  compact.removeEventListener('change', compactChanged)
  ed.dispose()
})
</script>

<template>
  <main
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="importFiles($event.dataTransfer?.files)"
  >
    <input
      ref="input"
      hidden
      type="file"
      multiple
      accept=".fig,.pen,.sketch,.svg,.png,.jpg,.jpeg,.webp,.html,.htm,.css,.woff,.woff2,.avif,.gif,.vue,.zip,.js,.ts,.json"
      @change="choose"
    />
    <input
      ref="assetInput"
      hidden
      type="file"
      accept=".svg,.png,.jpg,.jpeg,.webp"
      @change="choose"
    />
    <header class="mainHead">
      <button class="brand" title="项目中心" aria-label="项目中心" @click="showHub()">
        <img src="/leaf.svg" alt="" /><strong>Frameleaf</strong><ChevronDown />
      </button>
      <div class="projectLabel">
        <input
          v-if="!web"
          aria-label="文件名"
          :value="title"
          @change="rename"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <span v-else>{{ current?.name }}</span>
      </div>
      <div class="modebar">
        <button :aria-pressed="mode === 'design'" @click="open('design')"><PenTool />设计</button>
        <button
          :aria-pressed="mode === 'visual'"
          @click="project || recent.length ? startVisual() : showHub()"
        >
          <MousePointer2 />可视化
        </button>
        <button :aria-pressed="mode === 'split'" @click="open('split')"><Rows2 />分屏</button>
        <button :aria-pressed="mode === 'code'" @click="open('code')"><CodeXml />代码</button>
        <button title="设计与网页对比" @click="web ? studio?.compare() : review()">
          <ScanEye />对比
        </button>
      </div>
      <div class="fileActions">
        <button class="outline" title="导入项目文件夹" @click="projectDir?.click()">
          <Folders /><span>导入项目</span>
        </button>
        <input type="file" hidden multiple webkitdirectory ref="projectDir" @change="choose" />
        <button
          class="outline"
          title="导入 Vue / React 项目 ZIP、组件、设计稿、HTML、CSS 或图片"
          @click="input?.click()"
        >
          <FolderOpen /><span>导入文件</span>
        </button>
        <button
          v-if="web"
          class="outline"
          :title="project?.vue ? '下载 Vue 工程 ZIP' : project?.react ? '下载 React 工程 ZIP' : '下载网页 ZIP'"
          @click="exportWeb"
        >
          <Download /><span>{{ project?.vue || project?.react ? '下载工程' : '下载网页' }}</span>
        </button>
        <button v-else class="outline" title="下载 .fig 设计文件" @click="save">
          <Download /><span>下载设计</span>
        </button>
        <button
          class="primary"
          :title="web ? '运行网页' : '预览与对比'"
          @click="web ? studio?.run() : review('', false)"
        >
          <Play /><span>运行</span>
        </button>
      </div>
    </header>
    <dialog
      v-if="hubOpen"
      @close="hubOpen = false"
      class="projectHub"
      aria-label="项目中心"
      ref="hub"
    >
      <div class="hubHead">
        <strong>可视化工作台</strong
        ><button title="关闭项目中心" @click="hub?.close()"><X /></button>
      </div>
      <p>打开 HTML、CSS、Vue 3 或 React 项目，直接在页面上调整样式和文字。</p>
      <div class="hubActions">
        <button class="primary" @click="pickProject(projectDir)"><Folders />打开项目文件夹</button>
        <button class="outline" @click="pickProject(input)"><FolderOpen />打开文件或 ZIP</button>
      </div>
      <h4>最近项目</h4>
      <p v-if="!recent.length">本地草稿会保存在当前浏览器，导出 ZIP 可保留完整项目。</p>
      <div v-for="item in recent" :key="item.key" class="recentItem">
        <button :disabled="loading" @click="startVisual(item)">
          <Folder /><strong>{{ item.name }}</strong>
          <small
            >{{ item.vue ? 'Vue 3' : item.react ? 'React' : 'HTML' }} · {{ item.changed }} 项变更 ·
            {{ new Date(item.updated).toLocaleString() }}</small
          >
        </button>
        <button :title="'删除本地草稿 ' + item.name" :disabled="loading" @click="remove(item)">
          <Trash2 />
        </button>
      </div>
      <h4>从示例或设计稿开始</h4>
      <div class="hubActions">
        <button class="outline" @click="startVisual('example')">Aurora · HTML</button>
        <button class="outline" @click="startVisual('vue')">Trails · Vue 3</button>
        <button class="outline" @click="startVisual('react')">Notes · React</button>
        <button class="outline" @click="startVisual('generate')">从当前设计生成</button>
      </div>
    </dialog>
    <div class="workspace" v-show="!web">
      <aside v-if="left" class="left">
        <button class="launchProject" @click="showHub()">
          <Folders />打开项目与最近草稿<ChevronRight />
        </button>
        <div class="tabs designNav">
          <button :class="{ on: !resourceTab }" @click="resourceTab = false"><Layers />图层</button>
          <button @click="filesPanel"><Folder />文件</button>
          <button :class="{ on: resourceTab }" @click="resourceTab = true"><Boxes />资源</button>
        </div>
        <div v-if="resourceTab" class="designResources">
          <button class="outline" @click="assetInput?.click()"><Picture />插入图片或 SVG</button>
          <button
            class="layerName"
            v-for="{ node: n } in rows.filter((r) => r.node.fills.some((f) => f.type === 'IMAGE'))"
            :key="n.id"
            @click="focusLayer(n.id)"
          >
            <Picture /><span>{{ n.name }}</span>
          </button>
        </div>
        <template v-else>
          <div class="page">
            <PanelsTopLeft /><select
              aria-label="页面"
              :value="state.currentPageId"
              @change="changePage"
            >
              <option v-for="p in pages" :key="p.id" :value="p.id">{{ p.name }}</option></select
            ><ChevronDown />
          </div>
          <div class="designHistory">
            <button title="新建设计" @click="blank"><FilePlus2 /></button>
            <button title="撤销 ⌘Z" :disabled="!undo.back" @click="ed.undoAction()">
              <Undo2 />
            </button>
            <button title="重做 ⇧⌘Z" :disabled="!undo.forward" @click="ed.redoAction()">
              <Redo2 />
            </button>
            <button title="搜索图层" @click="toggleSearch"><Search /></button>
          </div>
          <input v-if="search" class="search" v-model="query" placeholder="搜索图层" />
          <nav>
            <div
              class="layer"
              v-for="{ node: n, depth } in rows"
              :key="n.id"
              :class="{ selected: state.selectedIds.has(n.id), hiddenNode: !n.visible }"
              :style="{ paddingLeft: 5 + depth * 16 + 'px' }"
            >
              <button
                v-if="n.childIds.length"
                :title="folded.has(n.id) ? '展开' : '收起'"
                @click="toggle(n.id)"
              >
                <ChevronRight v-if="folded.has(n.id)" /><ChevronDown v-else /></button
              ><i v-else />
              <button
                class="layerName"
                @click="ed.select([n.id], $event.shiftKey)"
                @dblclick="ed.zoomToSelection()"
              >
                <component :is="icon(n)" /><span>{{ n.name }}</span>
              </button>
              <LockKeyhole v-if="n.locked" />
              <button
                class="toggleEye"
                title="显示或隐藏"
                @click="ed.updateNodeWithUndo(n.id, { visible: !n.visible })"
              >
                <Eye v-if="n.visible" /><EyeOff v-else />
              </button>
            </div>
            <p v-if="!rows.length" class="muted">
              {{ query ? '没有匹配的图层' : '当前页面还没有图层' }}
            </p>
          </nav>
        </template>
        <footer>
          <Check v-if="status === '已保存到本地'" />{{ status
          }}<button title="键盘快捷键" @click="help = true"><Keyboard /></button>
        </footer>
      </aside>
      <div class="stage">
        <CanvasRoot @ready="ready" @failed="fatal = '无法初始化画布，请启用 WebGL 后刷新'"
          ><CanvasSurface class="surface"
        /></CanvasRoot>
        <div class="float panels">
          <button title="切换图层面板" @click="left = !left"><PanelLeft /></button>
          <button title="切换右侧面板" @click="right = !right"><PanelRight /></button>
        </div>
        <div class="float zoom">
          <button title="缩小" @click="ed.zoomToLevel(state.zoom / 1.2)"><Minus /></button>
          <button title="实际大小" @click="ed.zoomToLevel(1)">
            {{ Math.round(state.zoom * 100) }}%
          </button>
          <button title="放大" @click="ed.zoomToLevel(state.zoom * 1.2)"><Plus /></button>
          <i /><button title="适应画布 1" @click="fit"><Scan /></button>
        </div>
        <div class="float toolbar">
          <template v-for="[id, Icon, label, shortcut] in tools" :key="id">
            <i v-if="id === 'FRAME'" />
            <button
              :class="{ active: state.activeTool === id }"
              :title="label + ' ' + shortcut"
              @click="ed.setTool(id)"
            >
              <component :is="Icon" />
            </button>
          </template>
          <i /><button title="插入图片或 SVG" @click="assetInput?.click()"><Picture /></button>
        </div>
      </div>
      <aside v-if="right" class="right" :class="{ coding: code }">
        <div class="tabs">
          <button :class="{ on: !code }" @click="code = false"><PenTool />设计属性</button>
          <button :class="{ on: code }" @click="code = true"><CodeXml />生成代码</button>
        </div>
        <CodePanel v-if="code" @edit="open('split', 'generate')" @notice="notify" /><Inspector
          v-else
        />
      </aside>
    </div>
    <Suspense v-if="project"
      ><Studio
        v-show="web"
        :key="version"
        ref="studio"
        :mode="mode"
        :project="project"
        :saved="saved"
        :changed="changed"
        :urls="urls"
        @open="open(mode === 'visual' ? 'visual' : 'split', $event)"
        @export="exportWeb"
        @refresh-assets="refreshAssets"
        @folder="projectDir?.click()"
        @mode="open($event)"
        @compare="review($event)"
        @notice="notify"
      /><template #fallback><div class="overlay">正在加载编辑器…</div></template></Suspense
    >
    <Review
      v-if="reviewing"
      :page-html="reviewHtml"
      :side-by-side="reviewSide"
      @close="reviewing = false"
    />
    <div class="toast" v-if="notice" role="status">{{ notice }}</div>
    <div class="overlay drop" v-if="dragging" @dragleave="dragging = false">
      松开以导入设计或网页文件
    </div>
    <div class="overlay" v-if="busy || fatal || loading">
      {{ fatal || busy || '正在准备网页…' }}
    </div>
    <div class="overlay" v-if="help" @click.self="help = false">
      <div class="help">
        <h4>
          键盘快捷键<button title="关闭" @click="help = false"><X /></button>
        </h4>
        <p v-for="[, , name, k] in tools" :key="k">
          {{ name }}<kbd>{{ k }}</kbd>
        </p>
        <p>适应画布<kbd>1</kbd></p>
        <p>创建副本<kbd>⌘ / Ctrl + D</kbd></p>
        <p>下载设计<kbd>⌘ / Ctrl + S</kbd></p>
        <p>撤销 / 重做<kbd>⌘ / Ctrl + (Shift) Z</kbd></p>
      </div>
    </div>
  </main>
</template>
