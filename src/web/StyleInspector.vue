<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CodeXml, ArrowUpRight, Users, Focus, MousePointer2 } from '@lucide/vue'
import type { Layer } from './render'
import { isLocal, normalize, type Fields, type Property, type Scope } from './styleSource'
import { filename } from './project'
const props = defineProps<{
  layer: Layer
  fields: Fields
  entry: string
  size: { width: number; height: number }
  ready: boolean
}>()
const emit = defineEmits<{
  change: [name: Property, value: string, scope: Scope]
  preview: [name: Property, value: string]
  history: [redo: boolean]
  text: [value: string]
  locate: [name?: Property]
  cancel: []
}>()
const groups: { title: string; items: [Property, string, string[]?][] }[] = [
  {
    title: '尺寸与外观',
    items: [
      ['width', '宽度'],
      ['height', '高度'],
      ['border-radius', '圆角'],
      ['opacity', '透明度'],
      ['background-color', '填充'],
      ['color', '文字颜色']
    ]
  },
  {
    title: '布局与间距',
    items: [
      [
        'display',
        '布局',
        ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'none']
      ],
      ['position', '定位', ['static', 'relative', 'absolute', 'fixed', 'sticky']],
      ['left', '左侧'],
      ['top', '顶部'],
      ['flex-direction', '方向', ['row', 'column', 'row-reverse', 'column-reverse']],
      [
        'justify-content',
        '主轴',
        [
          'start',
          'center',
          'end',
          'flex-start',
          'flex-end',
          'space-between',
          'space-around',
          'space-evenly'
        ]
      ],
      [
        'align-items',
        '交叉轴',
        ['stretch', 'center', 'flex-start', 'flex-end', 'baseline', 'start', 'end']
      ],
      ['gap', '间距'],
      ['padding', '内边距'],
      ['margin', '外边距'],
      ['grid-template-columns', '网格列']
    ]
  },
  {
    title: '文字',
    items: [
      ['font-size', '字号'],
      ['font-weight', '字重'],
      ['line-height', '行高'],
      ['letter-spacing', '字距'],
      ['text-align', '对齐', ['left', 'center', 'right', 'justify', 'start', 'end']]
    ]
  },
  {
    title: '边框与效果',
    items: [
      ['border', '边框'],
      ['box-shadow', '阴影']
    ]
  }
]
const scope = ref<Scope>('auto')
const focus = ref<Property>('width')
const warning = ref('')
const field = computed(() => props.fields[focus.value])
const local = computed(() => isLocal(field.value, scope.value))
const location = computed(() => {
  const b = field.value.block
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
    e.key.toLowerCase() === 'z' &&
    !draft.value &&
    textDraft.value === undefined
  ) {
    e.preventDefault()
    emit('history', e.shiftKey)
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
  try {
    const value = normalize(name, input)
    if (value !== props.fields[name].css) emit('change', name, value, scope.value)
  } catch (err) {
    warning.value = (err as Error).message
  }
}
function commitText() {
  if (textDraft.value !== undefined) emit('text', textDraft.value)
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
        <CodeXml /><strong :title="layer.name">{{ layer.name }}</strong
        ><button @click="emit('locate')" :title="entry + ' · 第 ' + layer.line + ' 行'">
          {{ layer.tag }}<ArrowUpRight />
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
          <MousePointer2 />{{ layer.path ? '模板行内' : '仅此元素' }}
        </button>
        <button
          :aria-pressed="scope === 'rule'"
          @click="scope = 'rule'"
          title="修改生效规则，可能影响多个元素"
        >
          <Users />原规则
        </button>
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
  margin: 7px 0;
  padding: 3px;
  gap: 2px;
  background: #f3f4f8;
  border-radius: 8px;
}
.scopes button {
  gap: 4px;
  min-height: 26px;
  flex: 1;
  padding: 0 4px;
  font-size: 11.5px;
  color: #64697f;
}
.scopes button[aria-pressed='true'] {
  background: white;
  color: var(--purple);
  box-shadow: 0 1px 3px #21214a16;
  font-weight: 600;
}
.scopes svg {
  width: 13px;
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
}
[role='alert'] {
  color: #c02f4a;
}
section {
  padding: 14px;
}
h4 {
  margin-bottom: 10px;
  font-size: 12px;
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.control,
.content input {
  background: #f5f6f9;
  height: 33px;
  border-radius: 7px;
  padding: 0 8px;
  gap: 6px;
}
.control span,
.content label {
  flex-shrink: 0;
  color: #6c7288;
  font-size: 11.5px;
}
input,
select {
  min-width: 0;
  width: 100%;
  padding: 0;
  outline: 0;
  color: #2b2e40;
  font-size: 12px;
  text-overflow: ellipsis;
}
.content input {
  flex: 1;
}
.control:focus-within {
  box-shadow: 0 0 0 1.5px #8066eb;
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
</style>
