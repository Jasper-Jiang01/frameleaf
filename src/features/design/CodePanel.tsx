import { useEffect, useMemo, useState } from 'react'
import { layerCode, type CodeFile, type CodeFramework } from '@open-pencil/core/io'
import { Copy, Download } from 'lucide-react'
import { zipSync, strToU8 } from 'fflate'
import { download } from '../../files'
import { useDesignEditor, useDesignTick } from './EditorContext'

const modes = ['html', 'react', 'vue'] as const

export function CodePanel({
  onEdit,
  onNotice
}: {
  onEdit: () => void
  onNotice: (message: string) => void
}) {
  const ed = useDesignEditor()
  const tick = useDesignTick()
  const [mode, setMode] = useState<CodeFramework>('html')
  const [files, setFiles] = useState<CodeFile[]>([])
  const [path, setPath] = useState('')
  const [status, setStatus] = useState('')

  const sources = useMemo(() => files.filter((f) => typeof f.content === 'string'), [files])
  const source = useMemo(
    () => String(sources.find((f) => f.path === path)?.content ?? ''),
    [sources, path]
  )

  useEffect(() => {
    let cancelled = false
    setStatus('正在生成…')
    const timer = setTimeout(async () => {
      const ids = ed.state.selectedIds.size
        ? [...ed.state.selectedIds]
        : ed.graph.getChildren(ed.state.currentPageId).map((n) => n.id)
      try {
        const result = ids.length
          ? await layerCode(ed.graph, ids, { framework: mode, styling: 'css' })
          : []
        if (cancelled) return
        setFiles(result)
        const textFiles = result.filter((f) => typeof f.content === 'string')
        setPath((prev) =>
          textFiles.some((f) => f.path === prev) ? prev : (textFiles[0]?.path ?? '')
        )
        setStatus(textFiles.length ? '' : '请先绘制或选择图层')
      } catch {
        if (!cancelled) setStatus('暂时无法生成，请尝试选择其他图层')
      }
    }, 180)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [ed, mode, tick])

  async function copy() {
    try {
      await navigator.clipboard.writeText(source)
      onNotice('已复制当前文件')
    } catch {
      onNotice('无法访问剪贴板，请手动复制')
    }
  }

  function save() {
    const archive: Record<string, Uint8Array> = Object.create(null)
    for (const f of files) {
      if (/^[\\/]|(^|[\\/])\.\.([\\/]|$)|:/.test(f.path)) {
        onNotice('文件路径无效')
        return
      }
      archive[f.path] = typeof f.content === 'string' ? strToU8(f.content) : f.content
    }
    download('frameleaf-' + mode + '.zip', zipSync(archive, { level: 1 }))
  }

  return (
    <div className="codePanel">
      <div className="modes">
        {modes.map((m) => (
          <button
            key={m}
            className={mode === m ? 'active' : undefined}
            onClick={() => setMode(m)}
          >
            {m === 'html' ? 'HTML' : m === 'vue' ? 'Vue' : 'React'}
          </button>
        ))}
      </div>
      {status ? (
        <p className="muted">{status}</p>
      ) : (
        <>
          <div className="fileBar">
            <select aria-label="代码文件" value={path} onChange={(e) => setPath(e.target.value)}>
              {sources.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.path}
                </option>
              ))}
            </select>
            <button title="复制代码" onClick={copy}>
              <Copy />
            </button>
          </div>
          <pre>{source}</pre>
          {mode === 'html' && (
            <button className="outline" onClick={onEdit}>
              在分屏中编辑 HTML / CSS
            </button>
          )}
          <button className="primary" onClick={save}>
            <Download />
            下载源码 ZIP
          </button>
          <small>
            含样式和资源的{mode === 'html' ? '页面片段' : '组件源码'}，需接入项目使用。
          </small>
        </>
      )}
    </div>
  )
}
