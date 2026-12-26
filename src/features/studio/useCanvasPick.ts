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

export interface MarqueeRect {
  left: number
  top: number
  right: number
  bottom: number
}

export function useCanvasPick(
  iframeRef: RefObject<HTMLIFrameElement | null>,
  index: LayerIndex,
  selection: string,
  enabled: boolean,
  zoom: number,
  pick: (item: Layer, scroll?: boolean, additive?: boolean) => void,
  onEditText?: (item: Layer, value: string) => boolean,
  panningRef?: RefObject<boolean>,
  onMoveDrag?: (
    phase: 'start' | 'move' | 'end' | 'cancel',
    item: Layer,
    dx: number,
    dy: number
  ) => void,
  canEditText?: (item: Layer) => boolean,
  onNotice?: (message: string) => void,
  selectedIdsRef?: RefObject<Set<string>>,
  onMarquee?: (
    phase: 'start' | 'move' | 'end' | 'cancel',
    screenRect: MarqueeRect,
    additive: boolean,
    startContainerId?: string
  ) => void,
  onClearSelection?: () => void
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
  const onMarqueeRef = useRef(onMarquee)
  onMarqueeRef.current = onMarquee
  const onClearSelectionRef = useRef(onClearSelection)
  onClearSelectionRef.current = onClearSelection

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
          justDraggedRef.current = false
          closeOutside(e)
          if (
            e.button !== 0 ||
            e.altKey ||
            !enabledRef.current ||
            panningRef?.current ||
            editingElRef.current
          )
            return
          const row = rowAt(e.target)
          const isSelected =
            !!row && (selectedIdsRef?.current?.has(row.id) ?? row.id === selectionRef.current)
          const wantMarquee =
            Boolean(onMarqueeRef.current) &&
            (e.shiftKey || !row || (row.branch && (!isSelected || !row.parent)))

          if (wantMarquee) {
            const frameEl = iframeRef.current
            if (!frameEl) return
            e.preventDefault()
            cancelDragRef.current?.()
            const ir = frameEl.getBoundingClientRect()
            const activePointerId = e.pointerId
            const startSX = ir.left + e.clientX * zoomRef.current
            const startSY = ir.top + e.clientY * zoomRef.current
            const additive = e.shiftKey
            const startContainerId = row?.branch ? row.id : undefined
            let curSX = startSX
            let curSY = startSY
            let moved = false
            let finished = false
            let rafId = 0

            const makeRect = (): MarqueeRect => ({
              left: Math.min(startSX, curSX),
              top: Math.min(startSY, curSY),
              right: Math.max(startSX, curSX),
              bottom: Math.max(startSY, curSY)
            })

            const teardown = (commit: boolean) => {
              if (finished) return
              finished = true
              draggingRef.current = false
              if (rafId) {
                cancelAnimationFrame(rafId)
                rafId = 0
              }
              if (cancelDragRef.current === abortMarquee) cancelDragRef.current = null
              doc.removeEventListener('pointermove', onDocMove, true)
              doc.removeEventListener('pointerup', onUp, true)
              doc.removeEventListener('pointercancel', onCancel, true)
              window.removeEventListener('pointermove', onWinMove, true)
              window.removeEventListener('pointerup', onUp, true)
              window.removeEventListener('pointercancel', onCancel, true)
              window.removeEventListener('blur', abortMarquee)
              if (moved) {
                justDraggedRef.current = true
                setTimeout(() => {
                  justDraggedRef.current = false
                }, 80)
                if (commit) onMarqueeRef.current?.('end', makeRect(), additive, startContainerId)
                else onMarqueeRef.current?.('cancel', makeRect(), additive, startContainerId)
              } else if (commit && !row) {
                onClearSelectionRef.current?.()
              }
            }

            const abortMarquee = () => teardown(false)
            cancelDragRef.current = abortMarquee

            const flushMarquee = () => {
              rafId = 0
              if (!finished && moved) {
                onMarqueeRef.current?.('move', makeRect(), additive, startContainerId)
              }
            }

            const updatePos = (sx: number, sy: number) => {
              curSX = sx
              curSY = sy
              if (!moved) {
                if (Math.hypot(curSX - startSX, curSY - startSY) < 5) return
                moved = true
                draggingRef.current = true
                hover()
                onMarqueeRef.current?.('start', makeRect(), additive, startContainerId)
              }
              if (!rafId) rafId = requestAnimationFrame(flushMarquee)
            }

            const onDocMove = (me: PointerEvent) => {
              if (finished || me.pointerId !== activePointerId) return
              const r = iframeRef.current?.getBoundingClientRect()
              if (!r) return
              updatePos(r.left + me.clientX * zoomRef.current, r.top + me.clientY * zoomRef.current)
            }

            const onWinMove = (me: PointerEvent) => {
              if (finished || me.pointerId !== activePointerId) return
              if (doc.contains(me.target as Node)) return
              updatePos(me.clientX, me.clientY)
            }

            const onUp = (ue: PointerEvent) => {
              if (ue.pointerId !== activePointerId) return
              teardown(true)
            }

            const onCancel = (ce: PointerEvent) => {
              if (ce.pointerId !== activePointerId) return
              teardown(false)
            }

            doc.addEventListener('pointermove', onDocMove, true)
            doc.addEventListener('pointerup', onUp, true)
            doc.addEventListener('pointercancel', onCancel, true)
            window.addEventListener('pointermove', onWinMove, true)
            window.addEventListener('pointerup', onUp, true)
            window.addEventListener('pointercancel', onCancel, true)
            window.addEventListener('blur', abortMarquee)
            return
          }

          if (!onMoveDragRef.current || !row) return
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
            window.removeEventListener('pointermove', onWinMove, true)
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

          const stepMove = (dx: number, dy: number) => {
            if (!moved) {
              if (Math.hypot(dx, dy) < 6) return
              moved = true
              draggingRef.current = true
              hover()
              const alreadySelected =
                selectedIdsRef?.current?.has(row.layer.id) ?? row.layer.id === selectionRef.current
              if (!alreadySelected) pickRef.current(row.layer, false, false)
              onMoveDragRef.current?.('start', row.layer, 0, 0)
            }
            lastDx = dx
            lastDy = dy
            if (!rafId) rafId = requestAnimationFrame(flushMove)
          }

          const onMove = (me: PointerEvent) => {
            if (finished || me.pointerId !== activePointerId) return
            stepMove(Math.round(me.clientX - startX), Math.round(me.clientY - startY))
          }

          const onWinMove = (me: PointerEvent) => {
            if (finished || me.pointerId !== activePointerId) return
            if (doc.contains(me.target as Node)) return
            const r = iframeRef.current?.getBoundingClientRect()
            if (!r) return
            stepMove(
              Math.round((me.clientX - r.left) / zoomRef.current - startX),
              Math.round((me.clientY - r.top) / zoomRef.current - startY)
            )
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
          window.addEventListener('pointermove', onWinMove, true)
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
          if (!row) {
            onClearSelectionRef.current?.()
            return
          }
          const target = e.altKey && row.parent ? row.parent : row
          hover()
          pickRef.current(target.layer, false, e.shiftKey)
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
          if (e.key === 'Escape') {
            if ((selectedIdsRef?.current?.size ?? 0) > 1) {
              e.preventDefault()
              hover()
              pickRef.current(row.layer, false, false)
              return
            }
            e.preventDefault()
            hover()
            if (row.parent) pickRef.current(row.parent.layer)
            else onClearSelectionRef.current?.()
            return
          }
          if (e.key === 'Enter' && row.branch) {
            const next = indexRef.current.elements.get(String(Number(row.id) + 1))
            if (next) {
              e.preventDefault()
              hover()
              pickRef.current(next.layer)
            }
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
