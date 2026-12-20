<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CodeXml, ArrowUpRight, Users, Focus, MousePointer2 } from '@lucide/vue'
import type { Layer } from './render'
import { isLocal, normalize, type Fields, type Property, type Scope } from './styleSource'
import { tailwindProperties } from './tailwindSource'
import { groups } from './inspectorGroups'
import { filename } from './project'
const props = defineProps<{
  visual: boolean
  tailwind?: boolean
  layer: Layer
  fields: Fields
  entry: string
  size: { width: number; height: number }
  ready: boolean
}>()
const emit = defineEmits<{
  change: [name: Property, value: string, scope: Scope]
  preview: [name: Property, value: string]
  scopeChange: [scope: Scope]
  history: [redo: boolean]
  text: [value: string]
  locate: [name?: Property]
  cancel: []
}>()
const scope = ref<Scope>('auto')
watch(scope, (value) => emit('scopeChange', value))
const isolatedBlocked = computed(() => scope.value === 'isolate' && (props.layer.instances ?? 1) > 1)
const focus = ref<Property>('width')
const warning = ref('')
const field = computed(() => props.fields[focus.value])
const local = computed(() => isLocal(field.value, scope.value))
const location = computed(() => {
  const b = field.value.block
  if (
    props.tailwind &&
    scope.value !== 'inline' &&
    (!b || b.inline !== undefined) &&
    props.layer.classAttr &&
    tailwindProperties.has(focus.value)
  ) {
    return filename(props.entry) + ' · Tailwind ' + props.layer.classAttr.attr
  }
  return !b || b.inline !== undefined
    ? filename(props.entry) + ' · 行内样式'
    : filename(b.path) + ' · ' + b.selector
})
const shared = computed(() => Object.values(props.fields).some((f) => f.shared))

function visible(prop: Property) {
  const display = props.fields.display.computed
  if (prop === 'grid-template-columns') return display.includes('grid')
  if (prop === 'flex-direction') return display.includes('flex')
  if (['align-items', 'justify-content'].includes(prop)) return /flex|grid/.test(display)
  if (prop === 'top' || prop === 'left') return props.fields.position.computed !== 'static'
  return true
}
function swatch(name: Property) {
  const rgb = props.fields[name].computed.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  return rgb
    ? '#' +
        rgb
          .slice(1)
          .map((s) => Number(s).toString(16).padStart(2, '0'))
          .join('')
    : '#000000'
}
function begin(name: Property) {
  focus.value = name
  warning.value = ''
}
const draft = ref<{ name: Property; value: string; picker: boolean }>()
const textDraft = ref<string>()
watch([() => props.layer.id, () => props.entry], () => {
  scope.value = 'auto'
  warning.value = ''
  focus.value = 'width'
  draft.value = undefined
  textDraft.value = undefined
})
function undoShortcut(e: KeyboardEvent) {
  if (
    (e.metaKey || e.ctrlKey) &&
    ['z', 'y'].includes(e.key.toLowerCase()) &&
    !draft.value &&
    textDraft.value === undefined
  ) {
    e.preventDefault()
    emit('history', e.shiftKey || e.key.toLowerCase() === 'y')
  }
}
function edit(name: Property, e: Event) {
  const el = e.target as HTMLInputElement
  begin(name)
  draft.value = { name, value: el.value, picker: el.type === 'color' }
  try {
    emit('preview', name, normalize(name, el.value))
  } catch {
    emit('cancel')
  }
}
function commit(name: Property, e?: Event) {
  const input = e
    ? (e.target as HTMLInputElement).value
    : draft.value?.name === name
      ? draft.value.value
      : undefined
  if (input === undefined) return
  draft.value = undefined
  emit('cancel')
  if (isolatedBlocked.value) {
    warning.value =
      '当前元素来自共享模板（本页共 ' +
      props.layer.instances +
      ' 个实例），无法仅修改单个实例，已停止写入。'
    return
  }
  try {
    const value = normalize(name, input)
    if (value !== props.fields[name].css) emit('change', name, value, scope.value)
  } catch (err) {
    warning.value = (err as Error).message
  }
}
function commitText() {
  if (textDraft.value === undefined) return
  if (isolatedBlocked.value) {
    textDraft.value = undefined
    warning.value =
      '当前元素来自共享模板（本页共 ' +
      props.layer.instances +
      ' 个实例），无法仅修改单个实例，已停止写入。'
    return
  }
  emit('text', textDraft.value)
  textDraft.value = undefined
}
function cancel(e: Event) {
  draft.value = undefined
  textDraft.value = undefined
  emit('cancel')
  const el = e.target as HTMLInputElement
  el.blur()
}
function step(e: KeyboardEvent, name: Property, sign: number) {
  const el = e.target as HTMLInputElement
  const match = el.value.match(/^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i)
  if (!match) return
  e.preventDefault()
  const delta = name === 'opacity' && !match[2] ? 0.05 : e.shiftKey ? 10 : 1
  el.value = String(Number((Number(match[1]) + sign * delta).toFixed(3))) + match[2]
  edit(name, e)
}
</script>
<template>
  <div class="styleInspector" :aria-busy="!ready" @keydown="undoShortcut">
    <div class="head">
      <div class="elementName">
        <MousePointer2 v-if="visual" /><CodeXml v-else /><strong :title="layer.name">{{
          visual && layer.caption ? layer.caption : layer.name
        }}</strong
        ><button @click="emit('locate')" :title="entry + ' · 第 ' + layer.line + ' 行'">
          {{ visual ? '定位源码' : layer.tag }}<ArrowUpRight />
        </button>
      </div>
      <div v-if="layer.path" class="context">{{ layer.path }} · L{{ layer.line }}</div>
      <div v-if="(layer.instances ?? 0) > 1" class="hint">
        本页有 {{ layer.instances }} 个实例共用这段模板，改动将一起生效。
      </div>
      <div v-if="layer.bound" class="hint">动态样式请在模板或脚本中修改。</div>
      <div class="scopes" aria-label="样式写入范围">
        <button
          :aria-pressed="scope === 'auto'"
          @click="scope = 'auto'"
          :title="layer.path ? '共享时写入当前模板' : '优先写入独立规则，共享时仅修改当前元素'"
        >
          <Focus />自动
        </button>
        <button
          :aria-pressed="scope === 'inline'"
          @click="scope = 'inline'"
          title="写入当前元素的 style 属性"
        >
          <MousePointer2 />{{ layer.path ? (visual ? '当前模板' : '模板行内') : '仅此元素' }}
        </button>
        <button
          :aria-pressed="scope === 'rule'"
          @click="scope = 'rule'"
          title="修改生效规则，可能影响多个元素"
        >
          <Users />{{ visual ? '共享样式' : '原规则' }}
        </button>
        <button
          v-if="(layer.instances ?? 0) > 1"
          :aria-pressed="scope === 'isolate'"
          @click="scope = 'isolate'"
          title="尝试仅修改这一个组件实例（若无法隔离将阻止写入）"
        >
          <Focus />仅此实例
        </button>
      </div>
      <div v-if="isolatedBlocked" class="hint" role="alert">
        无法仅修改共享模板中的单个实例（本页共 {{ layer.instances }} 个）。如需单独样式，请在代码中通过
        props 或独立样式区分；全部一起改请切回「{{ visual ? '当前模板' : '模板行内' }}」或「{{
          visual ? '共享样式' : '原规则'
        }}」。
      </div>
      <div class="origin">
        <button
          @click="emit('locate', focus)"
          :title="[field.block?.context, location].filter(Boolean).join(' ')"
        >
          <span>{{ location }}</span><ArrowUpRight />
        </button>
        <small>{{ local ? '写入行内' : '写入规则' }}</small>
      </div>
      <div v-if="field.block?.context" class="context">{{ field.block.context }}</div>
      <div v-if="shared && scope !== 'inline'" class="hint">
        {{ scope === 'rule' ? '共享规则的改动会影响其他匹配元素。' : '共享样式默认写入行内。' }}
        <span v-if="field.shared && field.matches">本页匹配 {{ field.matches }} 个。</span>
      </div>
      <div v-if="warning" role="alert">{{ warning }}</div>
    </div>
    <section v-if="layer.text" class="content">
      <label
        >文本内容<input
          aria-label="文本内容"
          :value="textDraft ?? layer.text.value"
          @input="textDraft = ($event.target as HTMLInputElement).value"
          @blur="commitText"
          @keydown.esc="cancel"
          @keydown.enter="!$event.isComposing && commitText()"
      /></label>
    </section>
    <div class="boxModel" aria-label="盒模型摘要">
      <button type="button" title="外边距 margin" @click="begin('margin')">
        <small>M</small><span>{{ fields.margin.css || '0' }}</span>
      </button>
      <button type="button" title="内边距 padding" @click="begin('padding')">
        <small>P</small><span>{{ fields.padding.css || '0' }}</span>
      </button>
      <button
        v-if="/flex|grid/.test(fields.display.computed)"
        type="button"
        title="间距 gap"
        @click="begin('gap')"
      >
        <small>Gap</small><span>{{ fields.gap.css || '0' }}</span>
      </button>
      <button type="button" title="当前渲染尺寸" @click="begin('width')">
        <small>尺寸</small><span>{{ Math.round(size.width) }}×{{ Math.round(size.height) }}</span>
      </button>
    </div>
    <section v-for="group in groups" :key="group.title">
      <h4>
        {{ group.title
        }}<small v-if="group.title === '尺寸与外观'"
          >{{ Math.round(size.width) }} × {{ Math.round(size.height) }} px</small
        >
      </h4>
      <div class="fields">
        <template v-for="[name, label, options] in group.items" :key="name">
          <div
            v-if="visible(name)"
            class="control"
            :class="{
              wide: [
                'background-color',
                'color',
                'padding',
                'margin',
                'grid-template-columns',
                'border',
                'box-shadow',
                'text-align'
              ].includes(name)
            }"
            :title="name + ' · 计算值 ' + fields[name].computed"
          >
            <span>{{ label }}</span>
            <select
              v-if="options"
              :aria-label="label"
              :value="fields[name].css"
              @focus="begin(name)"
              @change="commit(name, $event)"
            >
              <option v-if="!options.includes(fields[name].css)" :value="fields[name].css">
                {{ fields[name].css }}
              </option>
              <option v-for="value in options" :key="value">{{ value }}</option>
            </select>
            <template v-else>
              <input
                v-if="name === 'background-color' || name === 'color'"
                type="color"
                :aria-label="label + '取色'"
                :value="draft?.name === name && draft.picker ? draft.value : swatch(name)"
                @focus="begin(name)"
                @input="edit(name, $event)"
                @change="commit(name, $event)"
              />
              <input
                type="text"
                autocomplete="off"
                spellcheck="false"
                :aria-label="label"
                :data-property="name"
                :value="draft?.name === name ? draft.value : fields[name].css"
                @focus="begin(name)"
                @input="edit(name, $event)"
                @keydown.enter="!$event.isComposing && commit(name)"
                @keydown.esc="cancel($event)"
                @keydown.up="step($event, name, 1)"
                @keydown.down="step($event, name, -1)"
                @blur="commit(name)"
              />
            </template>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>
<style scoped>
.styleInspector {
  font-size: 12px;
  color: #3d4154;
}
.head {
  padding: 11px 14px 9px;
  background: #fff;
  position: sticky;
  top: 0;
  z-index: 1;
  border-bottom: 1px solid var(--line);
}
.elementName,
.scopes,
.origin,
.control,
.content label {
  display: flex;
  align-items: center;
  gap: 7px;
}
.elementName strong {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-right: auto;
}
.elementName button,
.origin button {
  padding: 0;
  color: #6a7085;
  font-size: 11px;
  gap: 3px;
}
.origin button {
  min-width: 0;
  color: var(--purple);
  min-height: 22px;
}
.origin button span {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.origin svg,
.elementName button svg {
  width: 13px;
}
.origin small,
h4 small {
  margin-left: auto;
  font-size: 11px;
  font-weight: 400;
  white-space: nowrap;
}
.scopes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 7px 0;
  padding: 2px;
  gap: 2px;
  background: #f2f3f7;
  border: 1px solid #e7e9f0;
  border-radius: 7px;
}
.scopes:has(> :nth-child(4)) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.scopes button {
  gap: 4px;
  min-height: 24px;
  min-width: 0;
  padding: 0 5px;
  font-size: 11px;
  color: #5e6378;
  border-radius: 5px;
  overflow: hidden;
  text-overflow: ellipsis;
  transition:
    background 0.18s var(--ease-ui),
    color 0.18s var(--ease-ui),
    box-shadow 0.18s var(--ease-ui),
    transform 0.12s var(--ease-ui);
}
.scopes button:active {
  transform: scale(0.97);
}
.scopes button[aria-pressed='true'] {
  background: white;
  color: var(--purple);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  font-weight: 600;
}
.scopes svg {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
}
.context {
  font-size: 11px;
  color: #6c7288;
  overflow-wrap: anywhere;
}
.hint,
[role='alert'] {
  font-size: 11px;
  line-height: 1.6;
  color: #976221;
  margin-top: 4px;
  animation: flTabEnter 0.16s var(--ease-ui) both;
}
[role='alert'] {
  color: #c02f4a;
}
section {
  padding: 12px;
  border-bottom: 1px solid #eff0f5;
}
section:last-child {
  border-bottom: 0;
}
h4 {
  margin: 0 0 8px;
  font-size: 11.5px;
  font-weight: 600;
  color: #2c3042;
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.control,
.content input {
  background: #f5f6f9;
  border: 1px solid transparent;
  height: 28px;
  border-radius: 6px;
  padding: 0 7px;
  gap: 5px;
  transition:
    border-color 0.12s ease,
    background 0.12s ease,
    box-shadow 0.12s ease;
}
.control:hover,
.content input:hover {
  border-color: #d6dae6;
  background: #f8f9fc;
}
.control span,
.content label {
  flex-shrink: 0;
  color: #757a8f;
  font-size: 11px;
}
input,
select {
  min-width: 0;
  width: 100%;
  padding: 0;
  outline: 0;
  color: #1f2230;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
}
select {
  -webkit-appearance: none;
  -moz-appearance: none;
  appearance: none;
  padding-right: 16px;
  background-color: transparent;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23757a8f' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 0 center;
  background-size: 12px 12px;
}
.content input {
  flex: 1;
}
.control:focus-within,
.content input:focus {
  border-color: var(--purple);
  box-shadow: 0 0 0 2px rgba(99, 91, 255, 0.14);
  background: white;
}
.control.wide {
  grid-column: 1/-1;
}
input[type='color'] {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  overflow: hidden;
  box-shadow: 0 0 0 1px #20213d1f;
}
input[type='color']::-webkit-color-swatch-wrapper {
  padding: 0;
}
input[type='color']::-webkit-color-swatch {
  border: 0;
}
.boxModel {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(60px, 1fr));
  gap: 5px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  background: #fafbfd;
}
.boxModel button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  min-height: 36px;
  padding: 4px 7px;
  border: 1px solid #e6e8f0;
  border-radius: 6px;
  background: #ffffff;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  overflow: hidden;
}
.boxModel button:hover {
  border-color: var(--purple);
  background: #fafaff;
}
.boxModel button small {
  color: #7d8398;
  font-size: 10px;
}
.boxModel button span {
  color: #262b3d;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
</style>
