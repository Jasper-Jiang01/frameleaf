import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Layer } from '../../web/render'
import type { LayerIndex } from '../../web/layers'

export function useCanvasPick(
  iframeRef: RefObject<HTMLIFrameElement | null>,
  index: LayerIndex,
  selection: string,
  enabled: boolean,
  zoom: number,
  pick: (item: Layer, scroll?: boolean) => void
) {
  const [hovered, setHovered] = useState<Layer>()
  const [hoverBounds, setHoverBounds] = useState<DOMRect>()
  const [menu, setMenu] = useState<{ x: number; y: number; items: Layer[] }>()
  const panelRef = useRef<HTMLDivElement>(null)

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

  const node = useCallback(
    (id: string) =>
      iframeRef.current?.contentDocument?.querySelector<HTMLElement>('[data-fl-node="' + id + '"]'),
    [iframeRef]
  )

  const measureHover = useCallback(() => {
    const item = hoveredRef.current
    setHoverBounds(
      item && enabledRef.current && item.id !== selectionRef.current
        ? node(item.id)?.getBoundingClientRect() ?? undefined
        : undefined
    )
  }, [node])

  const hover = useCallback(
    (item?: Layer) => {
      hoveredRef.current = item
      setHovered(item)
      setHoverBounds(
        item && enabledRef.current && item.id !== selectionRef.current
          ? node(item.id)?.getBoundingClientRect() ?? undefined
          : undefined
      )
    },
    [node]
  )

  const dismiss = useCallback(() => {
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

  const attach = useCallback(
    (doc: Document) => {
      doc.addEventListener('pointerdown', closeOutside, true)
      doc.addEventListener(
        'pointerover',
        (e) => {
          if (enabledRef.current && !menuRef.current) hover(rowAt(e.target)?.layer)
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
          if (!enabledRef.current) return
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
        'keydown',
        (e) => {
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
    [closeOutside, hover, rowAt, showMenu]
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

  const rectStyle = useCallback(
    (rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) => {
      const scale = zoomRef.current
      return {
        left: rect.left * scale + 'px',
        top: rect.top * scale + 'px',
        width: rect.width * scale + 'px',
        height: rect.height * scale + 'px'
      }
    },
    []
  )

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
