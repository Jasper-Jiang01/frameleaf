<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useEditor } from '@open-pencil/vue'
import {
  ArrowLeft,
  ChevronDown,
  Columns2,
  Download,
  ImagePlus,
  Minus,
  Plus,
  Scan,
  ScanEye,
  SquareSplitHorizontal,
  X,
  Monitor,
  ChevronsLeftRight
} from '@lucide/vue'
import {
  designPixels,
  differences,
  framePixels,
  htmlDocument,
  pixelHex,
  screenshotPixels
} from './preview'
import PixelCanvas from './PixelCanvas.vue'
import { download } from './files'

const props = defineProps<{ pageHtml: string; sideBySide: boolean }>()
const emit = defineEmits<{ close: [] }>()
const ed = useEditor()
const selected = [...ed.state.selectedIds]
const roots = ed.graph
  .getChildren(ed.state.currentPageId)
  .filter((n) => n.visible)
  .map((n) => n.id)
const choices = [...new Set([...selected, ...roots])]
  .map((id) => ed.graph.getNode(id)!)
  .filter((n) => n?.visible)
const current = ref(choices[0]?.id)
const tabs = [
  ['preview', '预览', Monitor],
  ['side', '并排', Columns2],
  ['split', '滑动', SquareSplitHorizontal],
  ['diff', '差异', ScanEye]
] as const
const mode = ref<(typeof tabs)[number][0]>(props.sideBySide ? 'side' : 'preview')
const dialog = ref<HTMLDialogElement>()
const stage = ref<HTMLDivElement>()
const fileInput = ref<HTMLInputElement>()
const design = shallowRef<ImageData>()
const capture = shallowRef<ImageData>()
const html = ref('')
const frameError = ref('')
const error = ref('')
const shot = shallowRef<{ image: ImageData; name: string }>()
const shotError = ref('')
const tolerance = ref(24)
const split = ref(50)
const zoom = ref(0)
const space = ref({ width: 0, height: 0 })
const target = computed(() => shot.value?.image ?? capture.value)
const comparison = computed(() =>
  mode.value === 'diff' && design.value && target.value
    ? differences(design.value, target.value, tolerance.value)
    : null
)
const probe = ref<{
  x: number
  y: number
  left: number
  top: number
  before: string
  after: string
}>()
watch([mode, target, zoom], () => {
  probe.value = undefined
})
function inspect(e: PointerEvent) {
  if (!design.value || !target.value) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const x = Math.floor(((e.clientX - rect.left) * width.value) / rect.width)
  const y = Math.floor(((e.clientY - rect.top) * height.value) / rect.height)
  if (x < 0 || y < 0 || x >= width.value || y >= height.value) return
  probe.value = {
    x,
    y,
    left: Math.min(e.clientX + 15, innerWidth - 198),
    top: e.clientY > innerHeight - 105 ? e.clientY - 90 : e.clientY + 15,
    before: pixelHex(design.value, x, y),
    after: pixelHex(target.value, x, y)
  }
}
const result = computed(() => shot.value?.name || (props.pageHtml ? '网页草稿' : 'HTML 预览'))
const width = computed(() => design.value?.width ?? 1)
const height = computed(() => design.value?.height ?? 1)
const scale = computed(() => {
  if (zoom.value) return zoom.value
  const available = space.value.width - 64
  return Math.max(
    0.01,
    Math.min(
      1,
      (mode.value === 'side' ? (available - 32) / 2 : available) / width.value,
      (space.value.height - 100) / height.value
    )
  )
})
const box = computed(() => ({
  width: width.value * scale.value + 'px',
  height: height.value * scale.value + 'px'
}))
const natural = computed(() => ({
  width: width.value + 'px',
  height: height.value + 'px',
  transform: 'scale(' + scale.value + ')'
}))
const cut = computed(() => (mode.value === 'split' ? 'inset(0 0 0 ' + split.value + '%)' : ''))
function magnify(amount: number) {
  zoom.value = Math.max(0.05, Math.min(4, Math.round(scale.value * amount * 100) / 100))
}
let generation = 0
watch(
  current,
  async (id) => {
    const key = ++generation
    design.value = capture.value = shot.value = undefined
    html.value = error.value = frameError.value = shotError.value = ''
    zoom.value = 0
    if (!id) {
      error.value = '请先绘制或选择一个可见图层'
      return
    }
    try {
      design.value = designPixels(ed, id)
      const source = props.pageHtml || (await htmlDocument(ed, id))
      if (key === generation) html.value = source
    } catch (e) {
      if (key !== generation) return
      if (design.value) frameError.value = 'HTML 生成失败，可导入截图对比'
      else error.value = e instanceof Error ? e.message : '无法读取这个图层'
    }
  },
  { immediate: true }
)
async function loaded(e: Event) {
  const frame = e.target as HTMLIFrameElement
  const key = generation
  if (!frame.isConnected || frame.contentDocument?.URL !== 'about:srcdoc') return
  try {
    const bitmap = await framePixels(frame, width.value, height.value)
    if (key === generation) capture.value = bitmap
  } catch {
    if (key === generation) frameError.value = '浏览器无法生成差异图，请使用并排查看或导入截图'
  }
}
let importId = 0
async function loadImage(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const key = generation,
    request = ++importId
  try {
    const image = await screenshotPixels(file, width.value, height.value)
    if (key !== generation || request !== importId) return
    shot.value = { image, name: file.name }
    shotError.value = ''
    if (mode.value === 'preview') mode.value = 'side'
  } catch (err) {
    if (key === generation && request === importId)
      shotError.value = err instanceof Error ? err.message : '导入截图失败'
  }
}
function removeImage() {
  importId++
  shot.value = undefined
  shotError.value = ''
}
function saveDiff() {
  const canvas = stage.value?.querySelector<HTMLCanvasElement>('.heat canvas')
  if (!canvas) return
  canvas.toBlob(async (blob) => {
    if (blob) download('frameleaf-diff.png', new Uint8Array(await blob.arrayBuffer()))
  })
}
const observer = new ResizeObserver(([entry]) => {
  space.value = entry.contentRect
})
onMounted(() => {
  dialog.value!.showModal()
  observer.observe(stage.value!)
})
onUnmounted(() => {
  generation++
  observer.disconnect()
})
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="预览与对比"
    @close="emit('close')"
    @keydown.stop
    @drop.prevent.stop
    @dragover.prevent.stop
  >
    <div class="reviewBar">
      <div class="group">
        <button title="返回设计 (Esc)" @click="dialog?.close()">
          <ArrowLeft />{{ props.pageHtml ? '返回工作台' : '返回设计' }}
        </button>
        <i />
        <div class="picker" v-if="choices.length">
          <select aria-label="预览图层" v-model="current">
            <option v-for="node in choices" :key="node.id" :value="node.id">
              {{ node.name }}
            </option></select
          ><ChevronDown />
        </div>
      </div>
      <div class="switches">
        <button
          v-for="[id, name, icon] in tabs"
          :key="id"
          :aria-pressed="mode === id"
          @click="mode = id"
        >
          <component :is="icon" />{{ name }}
        </button>
      </div>
      <div class="group last">
        <input
          ref="fileInput"
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp"
          aria-label="网页截图"
          @change="loadImage"
        />
        <button v-if="shot" @click="removeImage" title="移除截图，恢复 HTML 预览">
          <X />移除截图
        </button>
        <button class="outline" :disabled="!design" @click="fileInput?.click()">
          <ImagePlus />{{ shot ? '替换截图' : '导入截图' }}
        </button>
      </div>
    </div>
    <div v-if="shotError" class="warning" role="alert">
      {{ shotError }}<button title="关闭提示" @click="shotError = ''"><X /></button>
    </div>
    <div ref="stage" class="reviewStage" @scroll="probe = undefined">
      <p class="center" v-if="error">{{ error }}</p>
      <div v-else-if="design" class="boards">
        <div v-if="mode === 'side'" class="board" :style="{ width: box.width }">
          <div class="caption"><b />设计稿</div>
          <div class="paper" :style="box"><PixelCanvas :image="design" /></div>
        </div>
        <div class="board" :style="{ width: box.width }">
          <div class="caption" :style="{ maxWidth: Math.max(86, width * scale) + 'px' }">
            <template v-if="mode === 'split' && width * scale > 160"
              ><b />设计稿 <span class="gap"
            /></template>
            <template v-if="mode === 'diff'"><b class="pink" />差异图</template>
            <template v-else
              ><b class="green" /><span class="filename" :title="result">{{
                result
              }}</span></template
            >
          </div>
          <div class="paper" :style="box">
            <PixelCanvas v-if="mode === 'split'" :image="design" />
            <div v-show="mode !== 'diff'" class="live" :style="{ clipPath: cut }">
              <PixelCanvas v-if="shot" :image="shot.image" />
              <iframe
                v-if="html"
                v-show="!shot"
                :key="current"
                :srcdoc="html"
                title="HTML 运行预览"
                sandbox="allow-same-origin"
                referrerpolicy="no-referrer"
                :style="natural"
                @load="loaded"
              />
            </div>
            <div class="divider" v-if="mode === 'split'" :style="{ left: split + '%' }">
              <ChevronsLeftRight />
            </div>
            <input
              v-if="mode === 'split'"
              type="range"
              min="0"
              max="100"
              v-model.number="split"
              aria-label="滑动对比位置"
              class="wipe"
            />
            <div
              v-if="comparison"
              class="heat"
              @pointermove="inspect"
              @pointerleave="probe = undefined"
            >
              <PixelCanvas :image="comparison.output" />
            </div>
          </div>
        </div>
      </div>
      <p
        v-if="design && !shot && (!html || (mode === 'diff' && !capture))"
        class="center"
        role="status"
      >
        {{ frameError || '正在渲染…' }}
      </p>
    </div>
    <div
      v-if="probe && comparison"
      class="probe"
      :style="{ left: probe.left + 'px', top: probe.top + 'px' }"
    >
      <span>X {{ probe.x }} · Y {{ probe.y }}</span>
      <div>
        <b :style="{ background: probe.before }" />设计稿 <code>{{ probe.before }}</code>
      </div>
      <div>
        <b :style="{ background: probe.after }" />{{ shot ? '截图' : 'HTML' }}
        <code>{{ probe.after }}</code>
      </div>
    </div>
    <div class="reviewFoot" v-if="design">
      <div class="dimensions">{{ width }} × {{ height }} px</div>
      <div class="details" v-if="comparison">
        <span class="ratio" :title="comparison.count.toLocaleString() + ' 个像素超出容差'"
          ><b class="pink" />差异像素
          {{ ((100 * comparison.count) / (width * height)).toFixed(2) }}%</span
        >
        <label title="任一 RGB 通道的差值超过容差即高亮，范围 0–255"
          >容差<input
            type="range"
            aria-label="容差"
            min="0"
            max="255"
            v-model.number="tolerance"
          />{{ tolerance }}</label
        >
        <button title="下载差异图 PNG" @click="saveDiff"><Download />导出差异图</button>
      </div>
      <div v-else class="hint">
        {{
          mode === 'split'
            ? '左右拖动分界线查看差异'
            : shot
              ? '仅用于本次对比，原设计保持不变'
              : mode === 'side'
                ? '左侧为设计稿，右侧为浏览器渲染的 HTML'
                : 'HTML + CSS · 按图层原始尺寸渲染'
        }}
      </div>
      <div class="group zoomTools">
        <button title="缩小预览" @click="magnify(0.8)"><Minus /></button>
        <button title="原始尺寸" @click="zoom = 1">{{ Math.round(scale * 100) }}%</button>
        <button title="放大预览" @click="magnify(1.25)"><Plus /></button>
        <i /><button title="适应窗口" @click="zoom = 0"><Scan /></button>
      </div>
    </div>
  </dialog>
</template>
<style scoped src="./review.css"></style>
