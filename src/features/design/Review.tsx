import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Columns2,
  Download,
  ImagePlus,
  Minus,
  Plus,
  Scan,
  ScanEye,
  SquareSplitHorizontal,
  X,
  Monitor,
  ChevronsLeftRight
} from 'lucide-react'
import {
  designPixels,
  differences,
  framePixels,
  htmlDocument,
  pixelHex,
  screenshotPixels
} from '../../preview'
import { PixelCanvas } from './PixelCanvas'
import { download } from '../../files'
import { useDesignEditor } from './EditorContext'
import './review.css'

const tabs = [
  ['preview', '预览', Monitor],
  ['side', '并排', Columns2],
  ['split', '滑动', SquareSplitHorizontal],
  ['diff', '差异', ScanEye]
] as const

type ReviewMode = (typeof tabs)[number][0]

export function Review({
  pageHtml,
  sideBySide,
  onClose
}: {
  pageHtml: string
  sideBySide: boolean
  onClose: () => void
}) {
  const ed = useDesignEditor()
  const choices = useMemo(() => {
    const selected = [...ed.state.selectedIds]
    const roots = ed.graph
      .getChildren(ed.state.currentPageId)
      .filter((n) => n.visible)
      .map((n) => n.id)
    return [...new Set([...selected, ...roots])]
      .map((id) => ed.graph.getNode(id)!)
      .filter((n) => n?.visible)
  }, [ed])

  const [current, setCurrent] = useState<string | undefined>(choices[0]?.id)
  const [mode, setMode] = useState<ReviewMode>(sideBySide ? 'side' : 'preview')
  const [design, setDesign] = useState<ImageData | undefined>()
  const [capture, setCapture] = useState<ImageData | undefined>()
  const [html, setHtml] = useState('')
  const [frameError, setFrameError] = useState('')
  const [error, setError] = useState('')
  const [shot, setShot] = useState<{ image: ImageData; name: string } | undefined>()
  const [shotError, setShotError] = useState('')
  const [tolerance, setTolerance] = useState(24)
  const [split, setSplit] = useState(50)
  const [zoom, setZoom] = useState(0)
  const [space, setSpace] = useState({ width: 0, height: 0 })
  const [probe, setProbe] = useState<{
    x: number
    y: number
    left: number
    top: number
    before: string
    after: string
  }>()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const generationRef = useRef(0)
  const importIdRef = useRef(0)

  const target = shot?.image ?? capture
  const comparison = useMemo(
    () => (mode === 'diff' && design && target ? differences(design, target, tolerance) : null),
    [mode, design, target, tolerance]
  )

  useEffect(() => {
    setProbe(undefined)
  }, [mode, target, zoom])

  useEffect(() => {
    const dlg = dialogRef.current
    const stage = stageRef.current
    if (!dlg || !stage) return
    if (!dlg.open) dlg.showModal()
    const observer = new ResizeObserver(([entry]) => {
      setSpace({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(stage)
    return () => {
      generationRef.current++
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const key = ++generationRef.current
    setDesign(undefined)
    setCapture(undefined)
    setShot(undefined)
    setHtml('')
    setError('')
    setFrameError('')
    setShotError('')
    setZoom(0)
    if (!current) {
      setError('请先绘制或选择一个可见图层')
      return
    }
    let nextDesign: ImageData | undefined
    ;(async () => {
      try {
        nextDesign = designPixels(ed, current)
        if (key === generationRef.current) setDesign(nextDesign)
        const source = pageHtml || (await htmlDocument(ed, current))
        if (key === generationRef.current) setHtml(source)
      } catch (e) {
        if (key !== generationRef.current) return
        if (nextDesign) setFrameError('HTML 生成失败，可导入截图对比')
        else setError(e instanceof Error ? e.message : '无法读取这个图层')
      }
    })()
  }, [ed, current, pageHtml])

  const result = shot?.name || (pageHtml ? '网页草稿' : 'HTML 预览')
  const width = design?.width ?? 1
  const height = design?.height ?? 1
  const scale = useMemo(() => {
    if (zoom) return zoom
    const available = space.width - 64
    return Math.max(
      0.01,
      Math.min(
        1,
        (mode === 'side' ? (available - 32) / 2 : available) / width,
        (space.height - 100) / height
      )
    )
  }, [zoom, space, mode, width, height])

  const box = { width: width * scale + 'px', height: height * scale + 'px' }
  const natural = {
    width: width + 'px',
    height: height + 'px',
    transform: 'scale(' + scale + ')'
  }
  const cut = mode === 'split' ? 'inset(0 0 0 ' + split + '%)' : ''

  function magnify(amount: number) {
    setZoom(Math.max(0.05, Math.min(4, Math.round(scale * amount * 100) / 100)))
  }

  function inspect(e: PointerEvent<HTMLDivElement>) {
    if (!design || !target) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.floor(((e.clientX - rect.left) * width) / rect.width)
    const y = Math.floor(((e.clientY - rect.top) * height) / rect.height)
    if (x < 0 || y < 0 || x >= width || y >= height) return
    setProbe({
      x,
      y,
      left: Math.min(e.clientX + 15, innerWidth - 198),
      top: e.clientY > innerHeight - 105 ? e.clientY - 90 : e.clientY + 15,
      before: pixelHex(design, x, y),
      after: pixelHex(target, x, y)
    })
  }

  async function loaded(frame: HTMLIFrameElement) {
    const key = generationRef.current
    if (!frame.isConnected || frame.contentDocument?.URL !== 'about:srcdoc') return
    try {
      const bitmap = await framePixels(frame, width, height)
      if (key === generationRef.current) setCapture(bitmap)
    } catch {
      if (key === generationRef.current)
        setFrameError('浏览器无法生成差异图，请使用并排查看或导入截图')
    }
  }

  async function loadImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const key = generationRef.current
    const request = ++importIdRef.current
    try {
      const image = await screenshotPixels(file, width, height)
      if (key !== generationRef.current || request !== importIdRef.current) return
      setShot({ image, name: file.name })
      setShotError('')
      setMode((m) => (m === 'preview' ? 'side' : m))
    } catch (err) {
      if (key === generationRef.current && request === importIdRef.current)
        setShotError(err instanceof Error ? err.message : '导入截图失败')
    }
  }

  function removeImage() {
    importIdRef.current++
    setShot(undefined)
    setShotError('')
  }

  function saveDiff() {
    const canvas = stageRef.current?.querySelector<HTMLCanvasElement>('.heat canvas')
    if (!canvas) return
    canvas.toBlob(async (blob) => {
      if (blob) download('frameleaf-diff.png', new Uint8Array(await blob.arrayBuffer()))
    })
  }

  return (
    <dialog
      ref={dialogRef}
      className="reviewDialog"
      aria-label="预览与对比"
      onClose={onClose}
      onKeyDown={(e) => e.stopPropagation()}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <div className="reviewBar">
        <div className="group">
          <button title="返回设计 (Esc)" onClick={() => dialogRef.current?.close()}>
            <ArrowLeft />
            {pageHtml ? '返回工作台' : '返回设计'}
          </button>
          <i />
          {choices.length > 0 && (
            <div className="picker">
              <select
                aria-label="预览图层"
                value={current ?? ''}
                onChange={(e) => setCurrent(e.target.value)}
              >
                {choices.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.name}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
          )}
        </div>
        <div className="switches">
          {tabs.map(([id, name, Icon]) => (
            <button key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icon />
              {name}
            </button>
          ))}
        </div>
        <div className="group last">
          <input
            ref={fileInputRef}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            aria-label="网页截图"
            onChange={loadImage}
          />
          {shot && (
            <button onClick={removeImage} title="移除截图，恢复 HTML 预览">
              <X />
              移除截图
            </button>
          )}
          <button
            className="outline"
            disabled={!design}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus />
            {shot ? '替换截图' : '导入截图'}
          </button>
        </div>
      </div>

      {shotError && (
        <div className="warning" role="alert">
          {shotError}
          <button title="关闭提示" onClick={() => setShotError('')}>
            <X />
          </button>
        </div>
      )}

      <div ref={stageRef} className="reviewStage" onScroll={() => setProbe(undefined)}>
        {error ? (
          <p className="center">{error}</p>
        ) : (
          design && (
            <div className="boards">
              {mode === 'side' && (
                <div className="board" style={{ width: box.width }}>
                  <div className="caption">
                    <b />
                    设计稿
                  </div>
                  <div className="paper" style={box}>
                    <PixelCanvas image={design} />
                  </div>
                </div>
              )}
              <div className="board" style={{ width: box.width }}>
                <div className="caption" style={{ maxWidth: Math.max(86, width * scale) + 'px' }}>
                  {mode === 'split' && width * scale > 160 && (
                    <>
                      <b />
                      设计稿 <span className="gap" />
                    </>
                  )}
                  {mode === 'diff' ? (
                    <>
                      <b className="pink" />
                      差异图
                    </>
                  ) : (
                    <>
                      <b className="green" />
                      <span className="filename" title={result}>
                        {result}
                      </span>
                    </>
                  )}
                </div>
                <div className="paper" style={box}>
                  {mode === 'split' && <PixelCanvas image={design} />}
                  <div
                    className="live"
                    style={{
                      display: mode !== 'diff' ? undefined : 'none',
                      clipPath: cut || undefined
                    }}
                  >
                    {shot && <PixelCanvas image={shot.image} />}
                    {html && (
                      <iframe
                        key={current}
                        srcDoc={html}
                        title="HTML 运行预览"
                        sandbox="allow-same-origin"
                        referrerPolicy="no-referrer"
                        style={{ ...natural, display: shot ? 'none' : undefined }}
                        onLoad={(e) => loaded(e.currentTarget)}
                      />
                    )}
                  </div>
                  {mode === 'split' && (
                    <>
                      <div className="divider" style={{ left: split + '%' }}>
                        <ChevronsLeftRight />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={split}
                        onChange={(e) => setSplit(Number(e.target.value))}
                        aria-label="滑动对比位置"
                        className="wipe"
                      />
                    </>
                  )}
                  {comparison && (
                    <div
                      className="heat"
                      onPointerMove={inspect}
                      onPointerLeave={() => setProbe(undefined)}
                    >
                      <PixelCanvas image={comparison.output} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        )}
        {design && !shot && (!html || (mode === 'diff' && !capture)) && (
          <p className="center" role="status">
            {frameError || '正在渲染…'}
          </p>
        )}
      </div>

      {probe && comparison && (
        <div className="probe" style={{ left: probe.left + 'px', top: probe.top + 'px' }}>
          <span>
            X {probe.x} · Y {probe.y}
          </span>
          <div>
            <b style={{ background: probe.before }} />
            设计稿 <code>{probe.before}</code>
          </div>
          <div>
            <b style={{ background: probe.after }} />
            {shot ? '截图' : 'HTML'} <code>{probe.after}</code>
          </div>
        </div>
      )}

      {design && (
        <div className="reviewFoot">
          <div className="dimensions">
            {width} × {height} px
          </div>
          {comparison ? (
            <div className="details">
              <span className="ratio" title={comparison.count.toLocaleString() + ' 个像素超出容差'}>
                <b className="pink" />
                差异像素 {((100 * comparison.count) / (width * height)).toFixed(2)}%
              </span>
              <label title="任一 RGB 通道的差值超过容差即高亮，范围 0–255">
                容差
                <input
                  type="range"
                  aria-label="容差"
                  min={0}
                  max={255}
                  value={tolerance}
                  onChange={(e) => setTolerance(Number(e.target.value))}
                />
                {tolerance}
              </label>
              <button title="下载差异图 PNG" onClick={saveDiff}>
                <Download />
                导出差异图
              </button>
            </div>
          ) : (
            <div className="hint">
              {mode === 'split'
                ? '左右拖动分界线查看差异'
                : shot
                  ? '仅用于本次对比，原设计保持不变'
                  : mode === 'side'
                    ? '左侧为设计稿，右侧为浏览器渲染的 HTML'
                    : 'HTML + CSS · 按图层原始尺寸渲染'}
            </div>
          )}
          <div className="group zoomTools">
            <button title="缩小预览" onClick={() => magnify(0.8)}>
              <Minus />
            </button>
            <button title="原始尺寸" onClick={() => setZoom(1)}>
              {Math.round(scale * 100)}%
            </button>
            <button title="放大预览" onClick={() => magnify(1.25)}>
              <Plus />
            </button>
            <i />
            <button title="适应窗口" onClick={() => setZoom(0)}>
              <Scan />
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
