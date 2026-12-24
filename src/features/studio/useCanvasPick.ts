import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Layer } from '../../web/render'
import type { LayerIndex } from '../../web/layers'

function extractEditableText(el: HTMLElement, multiline: boolean): string {
  if (!multiline) {
    return (el.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\r?\n/g, ' ')
  }
  const clone = el.cloneNode(true) as HTMLElement
  for (const br of Array.from(clone.querySelectorAll('br'))) {
    br.replaceWith('\n')
  }
  for (const block of Array.from(clone.querySelectorAll('div,p'))) {
    block.before('\n')
  }
  return (clone.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n')
}

export function useCanvasPick(
  iframeRef: RefObject<HTMLIFrameElement | null>,
  index: LayerIndex,
  selection: string,
  enabled: boolean,
  zoom: number,
  pick: (item: Layer, scroll?: boolean) => void,
  onEditText?: (item: Layer, value: string) => boolean,
  panningRef?: RefObject<boolean>,
  onMoveDrag?: (
    phase: 'start' | 'move' | 'end' | 'cancel',
    item: Layer,
    dx: number,
    dy: number
  ) => void,
  canEditText?: (item: Layer) => boolean,
  onNotice?: (message: string) => void
) {
  const [hovered, setHovered] = useState<Layer>()
  const [hoverBounds, setHoverBounds] = useState<DOMRect>()
  const [menu, setMenu] = useState<{ x: number; y: number; items: Layer[] }>()
  const panelRef = useRef<HTMLDivElement>(null)
  const editingElRef = useRef<HTMLElement | null>(null)
  const draggingRef = useRef(false)
  const justDraggedRef = useRef(false)
  const cancelDragRef = useRef<(() => void) | null>(null)

  const indexRef = useRef(index)
  indexRef.current = index
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const hoveredRef = useRef(hovered)
  hoveredRef.current = hovered
  const menuRef = useRef(menu)
  menuRef.current = menu
  const pickRef = useRef(pick)
  pickRef.current = pick
  const onEditTextRef = useRef(onEditText)
  onEditTextRef.current = onEditText
  const onMoveDragRef = useRef(onMoveDrag)
  onMoveDragRef.current = onMoveDrag
  const canEditTextRef = useRef(canEditText)
  canEditTextRef.current = canEditText
  const onNoticeRef = useRef(onNotice)
  onNoticeRef.current = onNotice

  const node = useCallback(
    (id: string) =>
      iframeRef.current?.contentDocument?.querySelector<HTMLElement>('[data-fl-node="' + id + '"]'),
    [iframeRef]
  )

  const measureHover = useCallback(() => {
    const item = hoveredRef.current
    setHoverBounds(
      item && enabledRef.current && item.id !== selectionRef.current
        ? (node(item.id)?.getBoundingClientRect() ?? undefined)
        : undefined
    )
  }, [node])

  const hover = useCallback(
    (item?: Layer) => {
      hoveredRef.current = item
      setHovered(item)
      setHoverBounds(
        item && enabledRef.current && item.id !== selectionRef.current
          ? (node(item.id)?.getBoundingClientRect() ?? undefined)
          : undefined
      )
    },
    [node]
  )

  const dismiss = useCallback(() => {
    cancelDragRef.current?.()
    menuRef.current = undefined
    setMenu(undefined)
    hover()
  }, [hover])

  useEffect(() => {
    dismiss()
  }, [index, enabled, dismiss])

  useEffect(() => {
    measureHover()
  }, [selection, zoom, measureHover])

  const rowAt = useCallback((target: EventTarget | null) => {
    const id = (target as Element | null)?.closest?.('[data-fl-node]')?.getAttribute('data-fl-node')
    return id ? indexRef.current.elements.get(id) : undefined
  }, [])

  const closeOutside = useCallback(
    (e: Event) => {
      if (menuRef.current && !panelRef.current?.contains(e.target as Node)) dismiss()
    },
    [dismiss]
  )

  const choose = useCallback(
    (item: Layer) => {
      dismiss()
      pickRef.current(item, false)
      iframeRef.current?.focus({ preventScroll: true })
    },
    [dismiss, iframeRef]
  )

  const menuKey = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (!menuRef.current) return
      if (e.key === 'Escape') {
        e.preventDefault()
        dismiss()
        iframeRef.current?.focus({ preventScroll: true })
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const buttons = Array.from(panelRef.current?.querySelectorAll('button') ?? [])
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
      }
    },
    [dismiss, iframeRef]
  )

  const showMenu = useCallback(
    (e: MouseEvent, doc: Document) => {
      if (!enabledRef.current || !iframeRef.current) return
      e.preventDefault()
      const items = new Set<Layer>()
      for (const el of doc.elementsFromPoint(e.clientX, e.clientY)) {
        const row = rowAt(el)
        if (row) items.add(row.layer)
      }
      if (!items.size) return dismiss()
      for (const item of items) {
        const parent = indexRef.current.elements.get(item.id)?.parent
        if (parent) items.add(parent.layer)
      }
      const rect = iframeRef.current.getBoundingClientRect()
      const x = rect.left + e.clientX * zoomRef.current
      const y = rect.top + e.clientY * zoomRef.current
      const initial = { x, y, items: [...items] }
      menuRef.current = initial
      setMenu(initial)
      requestAnimationFrame(() => {
        const box = panelRef.current?.getBoundingClientRect()
        if (!box || !menuRef.current) return
        const clamped = {
          ...menuRef.current,
          x: Math.max(6, Math.min(x, innerWidth - box.width - 8)),
          y: Math.max(6, Math.min(y, innerHeight - box.height - 8))
        }
        menuRef.current = clamped
        setMenu(clamped)
        panelRef.current?.querySelector('button')?.focus({ preventScroll: true })
      })
    },
    [dismiss, iframeRef, rowAt]
  )

  useEffect(() => {
    const doc = iframeRef.current?.contentDocument
    if (doc?.documentElement) doc.documentElement.toggleAttribute('data-fl-inspect', enabled)
  }, [enabled, iframeRef])

  const attach = useCallback(
    (doc: Document) => {
      if (!doc.querySelector('style[data-fl-canvas-ui]')) {
        const style = doc.createElement('style')
        style.setAttribute('data-fl-canvas-ui', '1')
        style.textContent = `
          html[data-fl-inspect], html[data-fl-inspect] * {
            user-select: none !important;
            -webkit-user-select: none !important;
            cursor: default !important;
          }
          html[data-fl-inspect] [data-fl-editing="true"],
          html[data-fl-inspect] [data-fl-editing="true"] * {
            user-select: text !important;
            -webkit-user-select: text !important;
            cursor: text !important;
          }
          html[data-fl-inspect] [data-fl-editing="true"] {
            outline: 2px solid #0d99ff !important;
            outline-offset: 2px !important;
            caret-color: #0d99ff !important;
          }
        `
        doc.head?.appendChild(style)
      }
      doc.documentElement?.toggleAttribute('data-fl-inspect', enabledRef.current)

      doc.addEventListener(
        'pointerdown',
        (e) => {
          closeOutside(e)
          if (
            e.button !== 0 ||
            e.altKey ||
            !enabledRef.current ||
            panningRef?.current ||
            editingElRef.current ||
            !onMoveDragRef.current
          )
            return
          const row = rowAt(e.target)
          if (!row) return
          e.preventDefault()
          cancelDragRef.current?.()
          const activePointerId = e.pointerId
          const startX = e.clientX
          const startY = e.clientY
          let moved = false
          let finished = false
          let lastDx = 0
          let lastDy = 0
          let rafId = 0

          const teardown = (commit: boolean) => {
            if (finished) return
            finished = true
            draggingRef.current = false
            if (rafId) {
              cancelAnimationFrame(rafId)
              rafId = 0
            }
            if (cancelDragRef.current === abortDrag) cancelDragRef.current = null
            doc.removeEventListener('pointermove', onMove, true)
            doc.removeEventListener('pointerup', onUp, true)
            doc.removeEventListener('pointercancel', onCancel, true)
            window.removeEventListener('pointerup', onUp, true)
            window.removeEventListener('pointercancel', onCancel, true)
            window.removeEventListener('blur', abortDrag)
            if (moved) {
              justDraggedRef.current = true
              setTimeout(() => {
                justDraggedRef.current = false
              }, 80)
              if (commit) onMoveDragRef.current?.('end', row.layer, lastDx, lastDy)
              else onMoveDragRef.current?.('cancel', row.layer, 0, 0)
            }
          }

          const abortDrag = () => teardown(false)
          cancelDragRef.current = abortDrag

          const flushMove = () => {
            rafId = 0
            if (!finished && moved) onMoveDragRef.current?.('move', row.layer, lastDx, lastDy)
          }

          const onMove = (me: PointerEvent) => {
            if (finished || me.pointerId !== activePointerId) return
            const dx = Math.round(me.clientX - startX)
            const dy = Math.round(me.clientY - startY)
            if (!moved) {
              if (Math.hypot(dx, dy) < 6) return
              moved = true
              draggingRef.current = true
              hover()
              pickRef.current(row.layer, false)
              onMoveDragRef.current?.('start', row.layer, 0, 0)
            }
            lastDx = dx
            lastDy = dy
            if (!rafId) rafId = requestAnimationFrame(flushMove)
          }

          const onUp = (ue: PointerEvent) => {
            if (ue.pointerId !== activePointerId) return
            teardown(true)
          }

          const onCancel = (ce: PointerEvent) => {
            if (ce.pointerId !== activePointerId) return
            teardown(false)
          }

          doc.addEventListener('pointermove', onMove, true)
          doc.addEventListener('pointerup', onUp, true)
          doc.addEventListener('pointercancel', onCancel, true)
          window.addEventListener('pointerup', onUp, true)
          window.addEventListener('pointercancel', onCancel, true)
          window.addEventListener('blur', abortDrag)
        },
        true
      )
      doc.addEventListener(
        'pointerover',
        (e) => {
          if (
            enabledRef.current &&
            !menuRef.current &&
            !panningRef?.current &&
            !editingElRef.current &&
            !draggingRef.current
          )
            hover(rowAt(e.target)?.layer)
        },
        true
      )
      doc.addEventListener(
        'pointerout',
        (e) => {
          if (!e.relatedTarget && !menuRef.current) hover()
        },
        true
      )
      doc.addEventListener('contextmenu', (e) => showMenu(e, doc), true)
      doc.addEventListener(
        'click',
        (e) => {
          if (!enabledRef.current || panningRef?.current) return
          if (justDraggedRef.current) {
            e.preventDefault()
            e.stopPropagation()
            return
          }
          if (editingElRef.current?.contains(e.target as Node)) return
          e.preventDefault()
          const row = rowAt(e.target)
          if (!row) return
          const target = e.altKey && row.parent ? row.parent : row
          hover()
          pickRef.current(target.layer, false)
        },
        true
      )
      doc.addEventListener(
        'dblclick',
        (e) => {
          if (!enabledRef.current || panningRef?.current || !onEditTextRef.current) return
          const row = rowAt(e.target)
          const item = row?.layer
          if (!item?.text) return
          const el = doc.querySelector<HTMLElement>('[data-fl-node="' + item.id + '"]')
          if (!el) return
          e.preventDefault()
          e.stopPropagation()
          hover()
          pickRef.current(item, false)
          if (canEditTextRef.current && !canEditTextRef.current(item)) return
          const ws = doc.defaultView?.getComputedStyle(el).whiteSpace ?? 'normal'
          const allowsMultiline = /pre/.test(ws)
          const original = extractEditableText(el, allowsMultiline)
          editingElRef.current = el
          el.setAttribute('data-fl-editing', 'true')
          el.contentEditable = 'true'
          el.focus({ preventScroll: true })
          const sel = doc.getSelection()
          if (sel) {
            const range = doc.createRange()
            range.selectNodeContents(el)
            sel.removeAllRanges()
            sel.addRange(range)
          }
          let done = false
          const finish = (commit: boolean) => {
            if (done) return
            done = true
            el.removeEventListener('blur', onBlur)
            el.removeEventListener('keydown', onKey, true)
            el.removeEventListener('paste', onPaste, true)
            el.removeAttribute('contenteditable')
            el.removeAttribute('data-fl-editing')
            editingElRef.current = null
            const next = extractEditableText(el, allowsMultiline)
            if (commit && next !== original) {
              const accepted = onEditTextRef.current?.(item, next)
              if (accepted === false) {
                el.textContent = original
              }
            } else {
              el.textContent = original
            }
          }
          const onBlur = () => finish(true)
          const onPaste = (pe: ClipboardEvent) => {
            pe.preventDefault()
            const raw = pe.clipboardData?.getData('text/plain') ?? ''
            const clean = allowsMultiline ? raw : raw.replace(/\r?\n+/g, ' ')
            doc.execCommand('insertText', false, clean)
          }
          const onKey = (ke: globalThis.KeyboardEvent) => {
            if (ke.key === 'Escape') {
              ke.preventDefault()
              ke.stopPropagation()
              finish(false)
            } else if (ke.key === 'Enter' && ke.shiftKey && !ke.isComposing) {
              if (!allowsMultiline) {
                ke.preventDefault()
                ke.stopPropagation()
                onNoticeRef.current?.(
                  '当前元素为单行文本（white-space: normal），不支持软换行；如需多行请设置 white-space: pre-wrap'
                )
              }
            } else if (ke.key === 'Enter' && !ke.shiftKey && !ke.isComposing) {
              ke.preventDefault()
              ke.stopPropagation()
              finish(true)
            }
          }
          el.addEventListener('blur', onBlur)
          el.addEventListener('keydown', onKey, true)
          el.addEventListener('paste', onPaste, true)
        },
        true
      )
      doc.addEventListener(
        'keydown',
        (e) => {
          if (editingElRef.current) return
          if (menuRef.current && e.key === 'Escape') {
            e.preventDefault()
            dismiss()
            iframeRef.current?.focus({ preventScroll: true })
            return
          }
          if (!enabledRef.current || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
          const row = indexRef.current.elements.get(selectionRef.current)
          if (!row) return
          const next =
            e.key === 'Escape'
              ? row.parent
              : e.key === 'Enter' && row.branch
                ? indexRef.current.elements.get(String(Number(row.id) + 1))
                : undefined
          if (next) {
            e.preventDefault()
            hover()
            pickRef.current(next.layer)
          }
        },
        true
      )
    },
    [closeOutside, hover, iframeRef, panningRef, rowAt, showMenu]
  )

  useEffect(() => {
    const onWinKey = (e: globalThis.KeyboardEvent) => {
      if (menuRef.current && e.key === 'Escape') {
        e.preventDefault()
        dismiss()
        iframeRef.current?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('keydown', onWinKey, true)
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('keydown', onWinKey, true)
    }
  }, [closeOutside, dismiss, iframeRef])

  const rectStyle = useCallback((rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) => {
    const scale = zoomRef.current
    return {
      left: rect.left * scale + 'px',
      top: rect.top * scale + 'px',
      width: rect.width * scale + 'px',
      height: rect.height * scale + 'px'
    }
  }, [])

  const hoverStyle = hoverBounds ? rectStyle(hoverBounds) : undefined

  return {
    attach,
    hover,
    hovered,
    measureHover,
    hoverBounds,
    hoverStyle,
    panelRef,
    menu,
    menuKey,
    choose,
    rectStyle,
    dismiss,
    node
  }
}
