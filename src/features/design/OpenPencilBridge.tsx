import { useEffect, useRef } from 'react'
import type { Editor } from '@open-pencil/core'
import { createApp, defineComponent, h } from 'vue'
import { provideEditor } from '@open-pencil/vue'
import { CanvasRoot, CanvasSurface } from '@open-pencil/vue/canvas'

/**
 * Isolated 35-line bridge mounting @open-pencil/vue's CanvasKit WebGL surface
 * inside a React 19 container. Keeps the entire host app pure React while
 * preserving full vector canvas editing until @open-pencil/react is available.
 */
export function OpenPencilBridge({
  editor,
  onReady,
  onFailed
}: {
  editor: Editor
  onReady: () => void
  onFailed: () => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const callbacksRef = useRef({ onReady, onFailed })
  callbacksRef.current = { onReady, onFailed }

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const Root = defineComponent({
      setup() {
        provideEditor(editor)
        return () =>
          h(
            CanvasRoot,
            {
              onReady: () => callbacksRef.current.onReady(),
              onFailed: () => callbacksRef.current.onFailed()
            },
            {
              default: () => h(CanvasSurface, { class: 'surface' })
            }
          )
      }
    })
    const app = createApp(Root)
    app.mount(el)
    return () => {
      app.unmount()
    }
  }, [editor])

  return <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
}
