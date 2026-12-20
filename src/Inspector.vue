<script setup lang="ts">
import { computed } from 'vue'
import { useEditor } from '@open-pencil/vue'
import {
  Frame,
  Type,
  Square,
  Copy,
  Trash2,
  Plus,
  Minus,
  Blend,
  Radius,
  Circle,
  Eye,
  EyeOff,
  Image as Picture,
  LockKeyhole,
  LockKeyholeOpen
} from '@lucide/vue'
import type { SceneNode } from '@open-pencil/scene-graph'
import { solid, rgb } from './sample'
const ed = useEditor()
const selected = computed(() => {
  void ed.state.sceneVersion
  return [...ed.state.selectedIds].map((id) => ed.graph.getNode(id)).filter(Boolean) as SceneNode[]
})
const node = computed(() => (selected.value.length === 1 ? selected.value[0] : undefined))
const fill = computed(() => {
  void ed.state.sceneVersion
  return node.value?.fills[0]
})
const fields = ['x', 'y', 'width', 'height', 'rotation', 'cornerRadius'] as const
const tags = ['X', 'Y', 'W', 'H', '°', 'R']
function hex(c: ReturnType<typeof rgb>) {
  return [c.r, c.g, c.b]
    .map((n) =>
      Math.min(255, Math.max(0, Math.round(n * 255)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
    .toUpperCase()
}
function change(p: Partial<SceneNode>) {
  if (node.value) ed.updateNodeWithUndo(node.value.id, p, '修改属性')
}
function color(value: string) {
  if (!node.value) return
  const next = solid(value)
  change({
    fills: fill.value
      ? [
          { ...fill.value, color: { ...next.color, a: fill.value.color.a } },
          ...node.value.fills.slice(1)
        ]
      : [next]
  })
}
function number(key: (typeof fields)[number] | 'opacity' | 'fontSize' | 'fontWeight', e: Event) {
  const el = e.target as HTMLInputElement
  if (!node.value) return
  const min = ['width', 'height', 'fontSize', 'fontWeight'].includes(key)
    ? 1
    : ['opacity', 'cornerRadius'].includes(key)
      ? 0
      : -Infinity
  const max = key === 'opacity' ? 100 : key === 'fontWeight' ? 1000 : Infinity
  const factor = key === 'opacity' ? 100 : 1
  const value = el.valueAsNumber
  if (Number.isFinite(value)) change({ [key]: Math.min(max, Math.max(min, value)) / factor })
  el.value = String(Math.round(node.value[key] * factor * 100) / 100)
}
</script>
<template>
  <div class="inspector" :data-version="ed.state.sceneVersion">
    <template v-if="node">
      <section>
        <div class="row">
          <component
            :is="
              node.type === 'TEXT'
                ? Type
                : node.type === 'FRAME'
                  ? Frame
                  : node.type === 'ELLIPSE'
                    ? Circle
                    : Square
            "
          />
          <input
            class="name"
            aria-label="图层名"
            :value="node.name"
            @change="
              change({ name: ($event.target as HTMLInputElement).value.trim() || node.name })
            "
          />
          <button title="锁定或解锁" @click="change({ locked: !node.locked })">
            <LockKeyhole v-if="node.locked" /><LockKeyholeOpen v-else />
          </button>
          <button title="切换可见性" @click="change({ visible: !node.visible })">
            <Eye v-if="node.visible" /><EyeOff v-else />
          </button>
        </div>
      </section>
      <fieldset :disabled="node.locked">
        <section>
          <h4>位置与尺寸</h4>
          <div class="grid">
            <label v-for="(key, i) in fields" :key="key" class="field">
              <Radius v-if="key === 'cornerRadius'" /><span v-else>{{ tags[i] }}</span>
              <input
                type="number"
                :aria-label="key"
                :value="Math.round(node[key] * 100) / 100"
                @change="number(key, $event)"
              />
            </label>
          </div>
        </section>
        <section v-if="node.type === 'TEXT'">
          <h4>文本</h4>
          <textarea
            aria-label="文本内容"
            :value="node.text"
            @change="change({ text: ($event.target as HTMLTextAreaElement).value })"
          />
          <div class="grid">
            <label class="field"
              >字号<input
                type="number"
                :value="node.fontSize"
                @change="number('fontSize', $event)" /></label
            ><label class="field"
              >字重<input
                type="number"
                step="100"
                :value="node.fontWeight"
                @change="number('fontWeight', $event)"
            /></label>
          </div>
        </section>
        <section>
          <h4>外观</h4>
          <div class="row">
            <Blend />不透明度<label class="field percent"
              ><input
                type="number"
                aria-label="不透明度"
                :value="Math.round(node.opacity * 100)"
                @change="number('opacity', $event)"
              />%</label
            >
          </div>
        </section>
        <section>
          <h4>
            填充<button v-if="!fill" title="添加填充" @click="color('D9D9DE')"><Plus /></button
            ><button v-else title="移除首个填充" @click="change({ fills: node.fills.slice(1) })">
              <Minus />
            </button>
          </h4>
          <div class="row" v-if="fill">
            <label class="field swatch" v-if="fill.type === 'SOLID'"
              ><input
                type="color"
                aria-label="填充颜色"
                :value="'#' + hex(fill.color)"
                @change="color(($event.target as HTMLInputElement).value)"
              />{{ hex(fill.color) }}</label
            >
            <span v-else><Picture /> {{ fill.type === 'IMAGE' ? '图片' : fill.type }}</span>
            <span class="muted">{{ Math.round(fill.opacity * 100) }}%</span>
          </div>
        </section>
      </fieldset>
    </template>
    <section v-else-if="selected.length">
      <h4>已选中 {{ selected.length }} 个图层</h4>
    </section>
    <section v-else>
      <h4>画布背景</h4>
      <label class="field swatch"
        ><input
          type="color"
          aria-label="画布背景"
          :value="'#' + hex(ed.state.pageColor)"
          @change="ed.setPageColor(rgb(($event.target as HTMLInputElement).value))"
        />{{ hex(ed.state.pageColor) }}</label
      >
      <p class="muted">选择图层以编辑其属性，或使用下方工具在画布上绘制。</p>
    </section>
    <section v-if="selected.length" class="actions">
      <button :disabled="node?.locked" @click="ed.duplicateSelected()"><Copy />创建副本</button>
      <button :disabled="node?.locked" @click="ed.deleteSelected()"><Trash2 />删除</button>
    </section>
  </div>
</template>
