<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CodeXml,
  Component,
  Crosshair,
  Image,
  MousePointer2,
  Search,
  Square,
  Type,
  X
} from '@lucide/vue'
import type { LayerIndex, Row } from './layers'
import { filename } from './project'
import type { Layer } from './render'
const props = defineProps<{
  index: LayerIndex
  selected: string
  owner?: string
  hovered?: string
  visual: boolean
  vueProject: boolean
  ready: boolean
}>()
const emit = defineEmits<{ pick: [row: Row]; hover: [layer?: Layer] }>()
const componentMode = ref(false)
const query = ref('')
const list = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const folded = ref(new Set<string>())
const focusId = ref('')
const scopeId = ref('')
const scope = computed(() => props.index.components.get(scopeId.value))
const source = computed(() => {
  if (componentMode.value) return props.index.components
  const id = scope.value?.id
  if (!id) return props.index.elements
  const subset = new Map<string, Row>()
  for (const [key, row] of props.index.elements) {
    if (row.layer.owners?.some((owner) => owner.id === id)) subset.set(key, row)
  }
  return subset
})
const baseDepth = computed(() => scope.value?.layer.depth ?? 0)
function focusComponent(row: Row) {
  if (!row.path) return
  componentMode.value = false
  query.value = ''
  scopeId.value = row.id
  reveal()
}
function exitScope() {
  scopeId.value = ''
  query.value = ''
  reveal()
}
watch([() => props.selected, scope], () => {
  if (scopeId.value && (!scope.value || !source.value.has(props.selected))) scopeId.value = ''
})

const linked = computed(() => {
  if (!componentMode.value) return props.hovered
  return props.index.elements.get(props.hovered ?? '')?.layer.owners?.at(-1)?.id
})
const current = computed(() => (componentMode.value ? props.owner : props.selected))
const term = computed(() => query.value.trim().toLowerCase())
const matches = computed(() => {
  const hits = new Set<string>()
  const visible = new Set<string>()
  for (const row of source.value.values()) {
    const l = row.layer
    const value = row.path || [row.title, l.tag, l.name, l.classes, l.caption, l.path].join(' ')
    if (value.toLowerCase().includes(term.value)) {
      hits.add(row.id)
      for (let r: Row | undefined = row; r && !visible.has(r.id); r = r.parent) visible.add(r.id)
    }
  }
  return { hits, visible }
})
const rows = computed(() => {
  const result: Row[] = []
  let cutoff = Infinity
  for (const row of source.value.values()) {
    if (term.value) {
      if (!matches.value.visible.has(row.id)) continue
    } else {
      if (row.depth > cutoff) continue
      cutoff = folded.value.has(row.id) ? row.depth : Infinity
    }
    result.push(row)
  }
  return result
})
const hasBranches = computed(() => rows.value.some((r) => r.branch))
const collapsed = computed(() => rows.value.some((r) => r.branch && folded.value.has(r.id)))
const tabStop = computed(
  () =>
    rows.value.find((r) => r.id === focusId.value)?.id ??
    rows.value.find((r) => r.id === current.value)?.id ??
    rows.value[0]?.id
)
function icon(row: Row) {
  if (row.path) return Component
  if (!props.visual) return CodeXml
  if (['img', 'svg'].includes(row.layer.tag)) return Image
  if (['button', 'a'].includes(row.layer.tag)) return MousePointer2
  return row.layer.caption ? Type : Square
}
function toggle(row: Row) {
  if (!row.branch || term.value) return
  if (folded.value.has(row.id)) folded.value.delete(row.id)
  else folded.value.add(row.id)
}
function toggleAll() {
  if (collapsed.value) folded.value.clear()
  else for (const row of source.value.values()) if (row.branch) folded.value.add(row.id)
}
function reveal(clear = false) {
  const row = source.value.get(current.value ?? '')
  if (!row) return
  if (clear) query.value = ''
  for (let r = row.parent; r; r = r.parent) folded.value.delete(r.id)
  focusId.value = row.id
  nextTick(() => list.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }))
}
watch(componentMode, (components) => {
  if (components) scopeId.value = ''
  query.value = ''
  reveal()
})
watch(current, () => reveal(), { immediate: true })
watch(
  () => props.index,
  () => {
    for (const id of folded.value)
      if (!props.index.elements.has(id) && !props.index.components.has(id)) folded.value.delete(id)
  }
)
function pick(row: Row) {
  focusId.value = row.id
  emit('pick', row)
}
function move(event: KeyboardEvent, row: Row, index: number) {
  const key = event.key
  let target: Row | undefined
  if (key === 'ArrowDown') target = rows.value[index + 1]
  else if (key === 'ArrowUp') target = rows.value[index - 1]
  else if (key === 'Home') target = rows.value[0]
  else if (key === 'End') target = rows.value.at(-1)
  else if (key === 'ArrowRight') {
    if (row.branch && folded.value.has(row.id) && !term.value) toggle(row)
    else if (rows.value[index + 1]?.parent === row) target = rows.value[index + 1]
  } else if (key === 'ArrowLeft') {
    if (row.branch && !folded.value.has(row.id) && !term.value) toggle(row)
    else if (row.parent && source.value.has(row.parent.id)) target = row.parent
  } else if (key === 'Enter' || key === ' ') pick(row)
  else return
  event.preventDefault()
  if (target) {
    focusId.value = target.id
    list.value?.querySelector<HTMLElement>('[data-row="' + target.id + '"]')?.focus()
    emit('hover', target.layer)
  }
}
function firstHit() {
  const first = rows.value.find((r) => matches.value.hits.has(r.id))
  if (first) pick(first)
}
defineExpose({ reveal, focusComponent, find: () => search.value?.focus() })
</script>
<template>
  <div class="layerTools">
    <div class="treeHead">
      <template v-if="vueProject">
        <button :aria-pressed="!componentMode" @click="componentMode = false">页面图层</button>
        <button :aria-pressed="componentMode" @click="componentMode = true">
          <Component />组件
        </button>
      </template>
      <strong v-else>页面图层</strong>
      <small>{{ term ? matches.hits.size : source.size }}</small>
      <button title="定位选中图层" @click="reveal(true)" :disabled="!current"><Crosshair /></button>
      <button
        :title="collapsed ? '展开全部' : '折叠全部'"
        @click="toggleAll"
        :disabled="!!term || !hasBranches"
      >
        <ChevronsUpDown v-if="collapsed" /><ChevronsDownUp v-else />
      </button>
    </div>
    <button v-if="scope" class="scopeChip" title="退出组件聚焦" @click="exitScope">
      <Component /><span>{{ scope.title }}{{ scope.number ? ' #' + scope.number : '' }}</span
      ><X />
    </button>
    <label class="layerSearch"
      ><Search /><input
        ref="search"
        :aria-label="componentMode ? '搜索组件' : '搜索图层'"
        v-model="query"
        :placeholder="componentMode ? '组件名或文件路径' : '名称、文字或标签'"
        @keydown.esc.stop="query = ''"
        @keydown.enter.prevent="!$event.isComposing && firstHit()" />
      <button v-if="query" title="清空搜索" @click="query = ''"><X /></button
    ></label>
  </div>
  <div
    class="outlineList"
    ref="list"
    role="tree"
    :aria-label="componentMode ? '组件层级' : '页面图层'"
    @pointerleave="emit('hover')"
    @focusout="emit('hover')"
  >
    <p v-if="!rows.length">
      {{
        !ready && vueProject
          ? '预览后显示项目图层'
          : term
            ? '没有匹配项'
            : componentMode
              ? '没有可定位的组件'
              : '暂无可编辑图层'
      }}
    </p>
    <div :key="componentMode ? 'components' : 'layers'" class="outlineInner">
      <div
        v-for="(row, i) in rows"
      v-memo="[
        row,
        i,
        visual,
        baseDepth,
        tabStop === row.id,
        current === row.id,
        linked === row.id,
        folded.has(row.id),
        term
      ]"
      :key="row.id"
      class="treeRow"
      role="treeitem"
      :aria-level="Math.max(1, row.depth - baseDepth + 1)"
      :aria-expanded="row.branch ? !!term || !folded.has(row.id) : undefined"
      :aria-selected="row.id === current"
      :data-row="row.id"
      :tabindex="tabStop === row.id ? 0 : -1"
      :style="{ paddingLeft: Math.max(0, Math.min(row.depth - baseDepth, 8)) * 13 + 3 + 'px' }"
      :class="{
        selected: row.id === current,
        linked: row.id === linked,
        ancestor: term && !matches.hits.has(row.id)
      }"
      :title="
        row.path || [row.layer.name, row.layer.caption, row.layer.path].filter(Boolean).join(' · ')
      "
      @pointerenter="emit('hover', row.layer)"
      @click="pick(row)"
      @dblclick="focusComponent(row)"
      @keydown="move($event, row, i)"
    >
      <button
        tabindex="-1"
        class="disclose"
        v-if="row.branch"
        :disabled="!!term"
        :title="folded.has(row.id) ? '展开 ' + row.title : '折叠 ' + row.title"
        @mousedown.prevent
        @dblclick.stop
        @click.stop="toggle(row)"
      >
        <ChevronRight v-if="folded.has(row.id) && !term" /><ChevronDown v-else />
      </button>
      <i v-else />
      <component :is="icon(row)" :class="{ diamond: row.path }" />
      <span>{{ visual || row.path ? row.title : row.layer.name }}</span>
      <small v-if="row.number">{{ row.number }} / {{ row.total }}</small>
      <small
        v-else-if="!row.path && visual && row.layer.caption && row.layer.name !== row.layer.tag"
        >{{ row.layer.name }}</small
      >
      <small v-else-if="!row.path && !visual && row.layer.path">{{
        filename(row.layer.path)
      }}</small>
    </div>
    </div>
  </div>
</template>
<style scoped>
.layerTools {
  padding: 6px 10px 9px;
}
.treeHead,
.layerSearch,
.treeRow {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}
.treeHead {
  color: #71778c;
  margin-bottom: 6px;
}
.treeHead button {
  padding: 0 6px;
  gap: 3px;
  font-weight: 550;
  transition:
    background 0.16s var(--ease-ui),
    color 0.16s var(--ease-ui),
    transform 0.12s var(--ease-ui);
}
.treeHead button:active {
  transform: scale(0.97);
}
.outlineInner {
  animation: flTabEnter 0.16s var(--ease-ui) both;
}
.treeHead strong {
  padding-left: 5px;
}
.treeHead button[aria-pressed='true'] {
  color: var(--purple);
  background: var(--tint);
}
.treeHead small {
  margin-right: auto;
}
.layerSearch {
  padding: 0 8px;
  background: var(--wash);
  border: 1px solid transparent;
  border-radius: 6px;
  color: #787e91;
}
.layerSearch:hover {
  border-color: var(--line-strong);
}
.layerSearch:focus-within {
  border-color: var(--purple);
  background: white;
  box-shadow: 0 0 0 2px rgba(99, 91, 255, 0.14);
}
.layerSearch input {
  height: 28px;
  flex: 1;
  outline: 0;
  font-size: 11.5px;
  color: var(--ink);
}
.layerSearch button {
  padding: 0;
}
.outlineList {
  flex: 1.5;
  overflow: auto;
  min-height: 0;
  border-bottom: 1px solid var(--line);
  padding: 1px 8px 12px;
}
.outlineList p {
  padding: 12px 5px;
  color: var(--muted);
  font-size: 12px;
  text-align: center;
}
.treeRow {
  position: relative;
  height: 28px;
  border-radius: 6px;
  padding-right: 6px;
  cursor: pointer;
  color: #3f4354;
  font-size: 12px;
}
.treeRow:hover,
.linked {
  background: #f3f1ff;
}
.treeRow.selected {
  background: #ede9ff;
  color: #5939cf;
  font-weight: 600;
}
.treeRow:focus-visible {
  outline: 1px solid var(--purple);
  outline-offset: -1px;
}
.treeRow span,
.treeRow small {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.treeRow small {
  margin-left: auto;
  max-width: 40%;
  color: #8186a0;
  font-size: 10px;
}
.treeRow svg,
.layerSearch svg,
.treeHead svg {
  width: 14px;
  height: 14px;
}
.treeRow svg {
  color: #7e859c;
}
.treeRow .diamond,
.selected svg {
  color: var(--purple);
}
.disclose,
.treeRow i {
  flex: none;
  padding: 0;
  width: 16px;
  min-height: 21px;
}
.ancestor {
  color: #8b90a2;
}
.scopeChip {
  width: 100%;
  margin-bottom: 6px;
  background: var(--tint);
  color: var(--purple);
  font-size: 12px;
  justify-content: flex-start;
}
.scopeChip span {
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: auto;
}
.scopeChip svg {
  width: 14px;
}
</style>
