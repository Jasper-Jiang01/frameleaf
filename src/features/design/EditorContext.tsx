import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Editor } from '@open-pencil/core'
import { watch } from 'vue'

interface EditorContextValue {
  editor: Editor
  tick: number
}

const EditorContext = createContext<EditorContextValue | null>(null)

export function EditorProvider({ editor, children }: { editor: Editor; children: ReactNode }) {
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const stop = watch(
      () => [
        editor.state.sceneVersion,
        editor.state.selectedIds.size,
        [...editor.state.selectedIds].join(','),
        editor.state.currentPageId,
        editor.state.activeTool,
        editor.state.zoom,
        editor.state.pageColor.r,
        editor.state.pageColor.g,
        editor.state.pageColor.b,
        editor.state.editingTextId
      ],
      () => setTick((t) => t + 1)
    )
    return () => stop()
  }, [editor])

  return <EditorContext.Provider value={{ editor, tick }}>{children}</EditorContext.Provider>
}

export function useDesignEditor(): Editor {
  const ctx = useContext(EditorContext)
  if (!ctx) throw new Error('useDesignEditor must be used within EditorProvider')
  return ctx.editor
}

export function useDesignTick(): number {
  const ctx = useContext(EditorContext)
  if (!ctx) throw new Error('useDesignTick must be used within EditorProvider')
  return ctx.tick
}
