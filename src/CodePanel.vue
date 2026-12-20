<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useEditor } from '@open-pencil/vue'
import { layerCode, type CodeFile, type CodeFramework } from '@open-pencil/core/io'
import { Copy, Download } from '@lucide/vue'
import { zipSync, strToU8 } from 'fflate'
import { download } from './files'
const ed = useEditor()
const emit = defineEmits<{ edit: []; notice: [message: string] }>()
const modes = ['html', 'react', 'vue'] as const
const mode = ref<CodeFramework>('html')
const files = shallowRef<CodeFile[]>([])
const sources = computed(() => files.value.filter((f) => typeof f.content === 'string'))
const path = ref('')
const source = computed(() =>
  String(sources.value.find((f) => f.path === path.value)?.content ?? '')
)
const status = ref('')
watch(
  [
    mode,
    () => ed.state.sceneVersion,
    () => [...ed.state.selectedIds],
    () => ed.state.currentPageId
  ],
  (_, __, cleanup) => {
    let cancelled = false
    status.value = '正在生成…'
    const timer = setTimeout(async () => {
      const ids = ed.state.selectedIds.size
        ? [...ed.state.selectedIds]
        : ed.graph.getChildren(ed.state.currentPageId).map((n) => n.id)
      try {
        const result = ids.length
          ? await layerCode(ed.graph, ids, { framework: mode.value, styling: 'css' })
          : []
        if (cancelled) return
        files.value = result
        if (!sources.value.some((f) => f.path === path.value))
          path.value = sources.value[0]?.path ?? ''
        status.value = sources.value.length ? '' : '请先绘制或选择图层'
      } catch {
        if (!cancelled) status.value = '暂时无法生成，请尝试选择其他图层'
      }
    }, 180)
    cleanup(() => {
      cancelled = true
      clearTimeout(timer)
    })
  },
  { immediate: true }
)
async function copy() {
  try {
    await navigator.clipboard.writeText(source.value)
    emit('notice', '已复制当前文件')
  } catch {
    emit('notice', '无法访问剪贴板，请手动复制')
  }
}
function save() {
  const archive: Record<string, Uint8Array> = Object.create(null)
  for (const f of files.value) {
    if (/^[\\/]|(^|[\\/])\.\.([\\/]|$)|:/.test(f.path)) return emit('notice', '文件路径无效')
    archive[f.path] = typeof f.content === 'string' ? strToU8(f.content) : f.content
  }
  download('frameleaf-' + mode.value + '.zip', zipSync(archive, { level: 1 }))
}
</script>
<template>
  <div class="codePanel">
    <div class="modes">
      <button v-for="m in modes" :key="m" :class="{ active: mode === m }" @click="mode = m">
        {{ m === 'html' ? 'HTML' : m === 'vue' ? 'Vue' : 'React' }}
      </button>
    </div>
    <p v-if="status" class="muted">{{ status }}</p>
    <template v-else>
      <div class="fileBar">
        <select v-model="path" aria-label="代码文件">
          <option v-for="f in sources" :key="f.path">{{ f.path }}</option>
        </select>
        <button title="复制代码" @click="copy"><Copy /></button>
      </div>
      <pre>{{ source }}</pre>
      <button v-if="mode === 'html'" class="outline" @click="emit('edit')">
        在分屏中编辑 HTML / CSS
      </button>
      <button class="primary" @click="save"><Download />下载源码 ZIP</button>
      <small>含样式和资源的{{ mode === 'html' ? '页面片段' : '组件源码' }}，需接入项目使用。</small>
    </template>
  </div>
</template>
