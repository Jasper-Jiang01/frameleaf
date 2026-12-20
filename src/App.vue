<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { createDefaultEditorState, createEditor } from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { provideEditor } from '@open-pencil/vue'
import { CanvasRoot, CanvasSurface } from '@open-pencil/vue/canvas'
import {
  Play,
  Undo2,
  Redo2,
  Download,
  FilePlus2,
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
import CodePanel from './CodePanel.vue'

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
const assetInput = ref<HTMLInputElement>()

const reviewing = ref(false)
const code = ref(false)
const left = ref(window.innerWidth > 860)
const right = ref(window.innerWidth > 700)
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
  void load(el.files?.[0])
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
  if (status.value.startsWith('保存中') || status.value.startsWith('未保存')) e.preventDefault()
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
  ed.dispose()
})
</script>

<template>
  <main
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="load($event.dataTransfer?.files[0])"
  >
    <input
      ref="input"
      hidden
      type="file"
      accept=".fig,.pen,.sketch,.svg,.png,.jpg,.jpeg,.webp"
      @change="choose"
    />
    <input
      ref="assetInput"
      hidden
      type="file"
      accept=".svg,.png,.jpg,.jpeg,.webp"
      @change="choose"
    />
    <header>
      <div class="brand"><img src="/leaf.svg" alt="" /><strong>Frameleaf</strong></div>
      <div class="history">
        <button title="新建设计" @click="blank"><FilePlus2 /></button>
        <button title="撤销 ⌘Z" :disabled="!undo.back" @click="ed.undoAction()"><Undo2 /></button>
        <button title="重做 ⇧⌘Z" :disabled="!undo.forward" @click="ed.redoAction()">
          <Redo2 />
        </button>
      </div>
      <div class="title">
        <input
          aria-label="文件名"
          :value="title"
          @change="rename"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
      </div>
      <div class="fileActions">
        <button
          class="reviewButton"
          title="预览与对比"
          :disabled="!!busy || !!fatal"
          @click="reviewing = true"
        >
          <Play /><span>预览与对比</span>
        </button>
        <button class="outline" title="导入 FIG、PEN、Sketch、SVG 或图片" @click="input?.click()">
          <FolderOpen /><span>导入文件</span>
        </button>
        <button class="primary" title="下载 .fig 设计文件" @click="save">
          <Download /><span>下载设计</span>
        </button>
      </div>
    </header>
    <div class="workspace">
      <aside v-if="left" class="left">
        <div class="panelTitle">
          <Layers />图层<button title="搜索图层" @click="toggleSearch">
            <Search />
          </button>
        </div>
        <div class="page">
          <PanelsTopLeft /><select
            aria-label="页面"
            :value="state.currentPageId"
            @change="changePage"
          >
            <option v-for="p in pages" :key="p.id" :value="p.id">{{ p.name }}</option></select
          ><ChevronDown />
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
          <button :class="{ on: !code }" @click="code = false"><PenTool />设计</button>
          <button :class="{ on: code }" @click="code = true"><CodeXml />代码</button>
        </div>
        <CodePanel v-if="code" @notice="notify" /><Inspector v-else />
      </aside>
    </div>
    <Review v-if="reviewing" @close="reviewing = false" />
    <div class="toast" v-if="notice" role="status">{{ notice }}</div>
    <div class="overlay drop" v-if="dragging" @dragleave="dragging = false">
      松开以导入设计或图片
    </div>
    <div class="overlay" v-if="busy || fatal">{{ fatal || busy }}</div>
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
