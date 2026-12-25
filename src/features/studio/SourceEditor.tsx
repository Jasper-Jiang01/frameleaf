import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { basicSetup } from 'codemirror'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { html } from '@codemirror/lang-html'
import { javascript } from '@codemirror/lang-javascript'
import { vue } from '@codemirror/lang-vue'
import { css } from '@codemirror/lang-css'
import { oneDark } from '@codemirror/theme-one-dark'
import { isHtml, isVue, type Source } from '../../web/project'

export interface SourceEditorHandle {
  locate: (start: number, stop: number) => void
}

export const SourceEditor = forwardRef<
  SourceEditorHandle,
  {
    file: Source
    onEdit: (value: string) => void
    onPosition: (value: string) => void
  }
>(function SourceEditor({ file, onEdit, onPosition }, ref) {
  const hostRef = useRef<HTMLDivElement>(null)
  const statesRef = useRef(new Map<string, EditorState>())
  const viewRef = useRef<EditorView | null>(null)
  const prevFileRef = useRef<Source>(file)
  const callbacksRef = useRef({ onEdit, onPosition })
  callbacksRef.current = { onEdit, onPosition }

  function emitPosition(view: EditorView) {
    const { selection, doc } = view.state
    const line = doc.lineAt(selection.main.head)
    callbacksRef.current.onPosition(`行 ${line.number} · 列 ${selection.main.head - line.from + 1}`)
  }

  function createState(src: Source) {
    return EditorState.create({
      doc: src.text,
      extensions: [
        basicSetup,
        oneDark,
        isVue(src.path)
          ? vue()
          : isHtml(src.path)
            ? html()
            : /\.(css|less|scss)$/i.test(src.path)
              ? css()
              : /\.([cm]?[jt]sx?|jsonc?)$/i.test(src.path)
                ? javascript({
                    typescript: /\.[cm]?tsx?$/i.test(src.path),
                    jsx: /x$/i.test(src.path)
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
          if (
            update.docChanged &&
            !update.transactions.some((tr) => tr.annotation(Transaction.remote))
          )
            callbacksRef.current.onEdit(update.state.doc.toString())
          if (update.selectionSet || update.docChanged) emitPosition(update.view)
        })
      ]
    })
  }

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const view = new EditorView({ parent: el, state: createState(prevFileRef.current) })
    viewRef.current = view
    emitPosition(view)
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const old = prevFileRef.current
    if (old !== file) statesRef.current.set(old.path, view.state)
    prevFileRef.current = file
    const cached = old === file ? view.state : statesRef.current.get(file.path)
    const normalized = file.text.replace(/\r\n?/g, '\n')
    // Patch just the changed range to preserve the cursor and scroll position.
    // A remote transaction must not feed the programmatic update back to the canvas.
    if (old === file) {
      const before = view.state.doc.toString()
      if (before === normalized) return
      const limit = Math.min(before.length, normalized.length)
      let from = 0,
        suffix = 0
      while (from < limit && before[from] === normalized[from]) from++
      while (suffix < limit - from && before.at(-suffix - 1) === normalized.at(-suffix - 1))
        suffix++
      view.dispatch({
        changes: {
          from,
          to: before.length - suffix,
          insert: normalized.slice(from, normalized.length - suffix)
        },
        annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)]
      })
      return
    }
    const next = cached && cached.doc.toString() === normalized ? cached : createState(file)
    if (next !== view.state) view.setState(next)
    emitPosition(view)
  }, [file, file.text])

  useImperativeHandle(ref, () => ({
    locate(start: number, stop: number) {
      const view = viewRef.current
      if (!view) return
      const text = prevFileRef.current.text
      const from = text.slice(0, start).replace(/\r\n?/g, '\n').length
      const to = text.slice(0, stop).replace(/\r\n?/g, '\n').length
      if (to > view.state.doc.length) return
      view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: 'center' })
      })
    }
  }))

  return <div className="sourceHost" ref={hostRef} onKeyDown={(e) => e.stopPropagation()} />
})
