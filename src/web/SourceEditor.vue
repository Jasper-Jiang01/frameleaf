<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { basicSetup } from 'codemirror'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { vue } from '@codemirror/lang-vue'
import { css } from '@codemirror/lang-css'
import { oneDark } from '@codemirror/theme-one-dark'
import { isHtml, isVue, type Source } from './project'

const props = defineProps<{ file: Source }>()
const emit = defineEmits<{ edit: [value: string]; position: [value: string] }>()
const host = ref<HTMLElement>()
const states = new Map<string, EditorState>()
let view: EditorView
function position() {
  const { selection, doc } = view.state
  const line = doc.lineAt(selection.main.head)
  emit('position', `行 ${line.number} · 列 ${selection.main.head - line.from + 1}`)
}
function state(file: Source) {
  return EditorState.create({
    doc: file.text,
    extensions: [
      basicSetup,
      oneDark,
      isVue(file.path)
        ? vue()
        : isHtml(file.path)
          ? html()
          : /\.(css|less|scss)$/i.test(file.path)
            ? css()
            : /\.([cm]?[jt]sx?|jsonc?)$/i.test(file.path)
              ? javascript({
                  typescript: /\.[cm]?tsx?$/i.test(file.path),
                  jsx: /x$/i.test(file.path)
                })
              : [],
      keymap.of([indentWithTab]),
      EditorView.contentAttributes.of({ 'aria-label': '源码编辑器', spellcheck: 'false' }),
      EditorView.theme({
        '&': { height: '100%', fontSize: '13px', background: '#20212c' },
        '.cm-scroller': {
          fontFamily: '"SFMono-Regular", Menlo, Consolas, monospace',
          lineHeight: '1.7'
        },
        '.cm-gutters': {
          background: '#20212c',
          color: '#797d92',
          border: 'none',
          paddingRight: '12px'
        },
        '.cm-content': { padding: '12px 0 60px' },
        '.cm-lineNumbers .cm-gutterElement': { minWidth: '42px' }
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) emit('edit', update.state.doc.toString())
        if (update.selectionSet || update.docChanged) position()
      })
    ]
  })
}
onMounted(() => {
  view = new EditorView({ parent: host.value, state: state(props.file) })
  position()
})
// Source files are authoritative, including edits made while this view was unmounted.
watch(
  () => [props.file, props.file.text] as const,
  ([file, text], [old]) => {
    if (old !== file) states.set(old.path, view.state)
    const cached = old === file ? view.state : states.get(file.path)
    const next =
      cached && cached.doc.toString() === text.replace(/\r\n?/g, '\n') ? cached : state(file)
    if (next !== view.state) view.setState(next)
    position()
  }
)
onUnmounted(() => view?.destroy())
// The HTML and CSS parsers use original offsets. CodeMirror counts CRLF as one character.
function offset(i: number) {
  return props.file.text.slice(0, i).replace(/\r\n?/g, '\n').length
}
function locate(start: number, stop: number) {
  const from = offset(start),
    to = offset(stop)
  if (to > view.state.doc.length) return
  view.dispatch({
    selection: { anchor: from, head: to },
    effects: EditorView.scrollIntoView(from, { y: 'center' })
  })
}
defineExpose({ locate })
</script>
<template><div class="sourceHost" ref="host" @keydown.stop /></template>
