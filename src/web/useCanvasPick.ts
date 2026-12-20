import { computed, nextTick, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import type { Layer } from './render'
import type { LayerIndex } from './layers'

export function useCanvasPick(
  iframe: Ref<HTMLIFrameElement | undefined>,
  index: Ref<LayerIndex>,
  selection: Ref<string>,
  enabled: Ref<boolean>,
  zoom: Ref<number>,
  pick: (item: Layer, scroll?: boolean) => void
) {
  const hovered = shallowRef<Layer>()
  const hoverBounds = shallowRef<DOMRect>()
  const menu = shallowRef<{ x: number; y: number; items: Layer[] }>()
  const panel = ref<HTMLElement>()
  function node(id: string) {
    return iframe.value?.contentDocument?.querySelector<HTMLElement>('[data-fl-node="' + id + '"]')
  }
  function measureHover() {
    const item = hovered.value
    hoverBounds.value =
      item && enabled.value && item.id !== selection.value
        ? node(item.id)?.getBoundingClientRect()
        : undefined
  }
  function hover(item?: Layer) {
    hovered.value = item
    measureHover()
  }
  function dismiss() {
    menu.value = undefined
    hover()
  }
  watch([index, enabled], dismiss)
  watch([selection, zoom], measureHover)
  function rowAt(target: EventTarget | null) {
    const id = (target as Element | null)?.closest?.('[data-fl-node]')?.getAttribute('data-fl-node')
    return id ? index.value.elements.get(id) : undefined
  }
  function closeOutside(e: Event) {
    if (menu.value && !panel.value?.contains(e.target as Node)) dismiss()
  }
  function choose(item: Layer) {
    dismiss()
    pick(item, false)
    iframe.value?.focus({ preventScroll: true })
  }
  function menuKey(e: KeyboardEvent) {
    if (!menu.value) return
    if (e.key === 'Escape') {
      e.preventDefault()
      dismiss()
      iframe.value?.focus({ preventScroll: true })
    } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      const buttons = Array.from(panel.value?.querySelectorAll('button') ?? [])
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
    }
  }
  async function showMenu(e: MouseEvent, doc: Document) {
    if (!enabled.value || !iframe.value) return
    e.preventDefault()
    const items = new Set<Layer>()
    for (const el of doc.elementsFromPoint(e.clientX, e.clientY)) {
      const row = rowAt(el)
      if (row) items.add(row.layer)
    }
    if (!items.size) return dismiss()
    // Add missing parents of positioned children that extend outside their containers.
    for (const item of items) {
      const parent = index.value.elements.get(item.id)?.parent
      if (parent) items.add(parent.layer)
    }
    const rect = iframe.value.getBoundingClientRect()
    const x = rect.left + e.clientX * zoom.value,
      y = rect.top + e.clientY * zoom.value
    menu.value = { x, y, items: [...items] }
    await nextTick()
    const box = panel.value?.getBoundingClientRect()
    if (!box || !menu.value) return
    menu.value = {
      ...menu.value,
      x: Math.max(6, Math.min(x, innerWidth - box.width - 8)),
      y: Math.max(6, Math.min(y, innerHeight - box.height - 8))
    }
    panel.value?.querySelector('button')?.focus({ preventScroll: true })
  }
  function attach(doc: Document) {
    doc.addEventListener('pointerdown', closeOutside, true)
    doc.addEventListener(
      'pointerover',
      (e) => {
        if (enabled.value && !menu.value) hover(rowAt(e.target)?.layer)
      },
      true
    )
    doc.addEventListener(
      'pointerout',
      (e) => {
        if (!e.relatedTarget && !menu.value) hover()
      },
      true
    )
    doc.addEventListener('contextmenu', (e) => void showMenu(e, doc), true)
    doc.addEventListener(
      'click',
      (e) => {
        if (!enabled.value) return
        e.preventDefault()
        const row = rowAt(e.target)
        if (!row) return
        const target = e.altKey && row.parent ? row.parent : row
        hover()
        pick(target.layer, false)
      },
      true
    )
    doc.addEventListener(
      'keydown',
      (e) => {
        if (!enabled.value || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
        const row = index.value.elements.get(selection.value)
        if (!row) return
        const next =
          e.key === 'Escape'
            ? row.parent
            : e.key === 'Enter' && row.branch
              ? index.value.elements.get(String(Number(row.id) + 1))
              : undefined
        if (next) {
          e.preventDefault()
          hover()
          pick(next.layer)
        }
      },
      true
    )
  }
  window.addEventListener('pointerdown', closeOutside, true)
  window.addEventListener('resize', dismiss)
  onUnmounted(() => {
    window.removeEventListener('pointerdown', closeOutside, true)
    window.removeEventListener('resize', dismiss)
  })
  function rectStyle(rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) {
    const scale = zoom.value
    return {
      left: rect.left * scale + 'px',
      top: rect.top * scale + 'px',
      width: rect.width * scale + 'px',
      height: rect.height * scale + 'px'
    }
  }
  const hoverStyle = computed(() => (hoverBounds.value ? rectStyle(hoverBounds.value) : undefined))
  return {
    attach,
    hover,
    hovered,
    measureHover,
    hoverBounds,
    hoverStyle,
    panel,
    menu,
    menuKey,
    choose,
    rectStyle,
    dismiss,
    node
  }
}
