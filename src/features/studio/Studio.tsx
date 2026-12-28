import {
  forwardRef,
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type PointerEvent
} from 'react'
import {
  CodeXml,
  Component,
  Focus,
  ChevronLeft,
  FileCode2,
  FilePlus2,
  FileType2,
  FolderOpen,
  Search,
  Folder,
  Image as Picture,
  Layers,
  Boxes,
  Monitor,
  Tablet,
  Smartphone,
  Columns2,
  Rows2,
  Undo2,
  Redo2,
  PanelLeft,
  PanelRight,
  Scan,
  ScanLine,
  Check,
  ChevronRight,
  ChevronDown,
  MousePointer2,
  Download,
  FileDiff,
  RotateCcw,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Trash2,
  SquareArrowOutUpRight,
  TriangleAlert,
  Plus,
  Copy,
  Sparkles
} from 'lucide-react'
import { diffLines } from 'diff'
import { strToU8 } from 'fflate'
import { projectHistory, type EditNote } from '../../web/history'
import { propertyLabel } from '../../web/inspectorGroups'
import {
  ancestors,
  indexLayers,
  layerTitle,
  restoreSelection,
  templateKey,
  type Row
} from '../../web/layers'
import {
  normalize,
  readStyles,
  stylePatch,
  type Fields,
  type Property,
  type Scope
} from '../../web/styleSource'
import {
  applyDraftToStaticDom,
  coalesceDraftAction,
  compileDraftActions,
  compileDraftActionsWithGate,
  countDraftTouchedFiles,
  createDraftDomCache,
  overlayDraftFields,
  overlayDraftText,
  readUntouchedStyles,
  restoreStaticDom,
  type DeferredIntent,
  type DraftAction,
  type DraftStyleEdit
} from '../../web/visualDraft'
import { verifyFileSyntax } from '../../web/syntaxGate'
import {
  filename,
  importProject,
  isHtml,
  isReact,
  isVue,
  language,
  source,
  type Project
} from '../../web/project'
import { hasTailwind } from '../../web/tailwindSource'
import { extractDesignTokens } from '../../web/designTokens'
import {
  canDuplicateElement,
  canEditStructure,
  deleteElement,
  duplicateElement,
  swapSiblingElements
} from '../../web/elementOps'
import { diagnoseProject } from '../../web/diagnose'
import {
  buildSelectiveTexts,
  createDeliverySummary,
  createUnifiedPatch,
  rebaseHistoryAfterApply
} from '../../web/deliver'
import {
  applyChangesToLocalDir,
  pickLocalDir,
  supportsLocalDir,
  type FsDirectoryHandle
} from '../../web/localDir'
import {
  applyChangesToBridge,
  matchBridgeComponentFile,
  patchBridgeCss,
  patchBridgeInlineStyle,
  patchBridgeTailwind,
  patchBridgeText,
  type BridgePickedElement,
  type BridgeTreeNode
} from '../../web/bridgeClient'
import { buildAiPrompt, type CheckItem } from '../../web/aiHandoff'
import { applyProjectSync, planProjectSync } from '../../web/mergeProject'
import { buildPage, type Layer, type VueSnapshot } from '../../web/render'
import { download } from '../../files'
import type { Mode, ProjectAction } from './useProject'
import { useCanvasPick, type MarqueeRect } from './useCanvasPick'
import { LayerTree, type LayerTreeHandle } from '../layers/LayerTree'
import { StyleInspector } from '../inspector/StyleInspector'
import type { BridgeRulePreview } from '../../web/bridgeCss'
import { BridgeInspector } from '../inspector/BridgeInspector'
import type { SourceEditorHandle } from './SourceEditor'
import { ChangesDialog } from '../delivery/ChangesDialog'
import { AiHandoffDialog } from '../ai/AiHandoffDialog'
import { SyncDialog, type MergeChoice, type SyncState } from '../sync/SyncDialog'
import { useI18n } from '../../i18n'
import { previewBlobs } from '../../web/project'
import '../../web/studio.css'

const SourceEditor = lazy(() => import('./SourceEditor').then((m) => ({ default: m.SourceEditor })))

export interface StudioHandle {
  run: () => void
  compare: () => void
  showFiles: (tab: 'files' | 'assets' | 'layers') => void
  openChanges: () => void
  syncDraft: (current: Project) => void
  prepareSplit: () => void
  flushDraft: (refreshAfter?: boolean) => boolean
}

const devices = [
  ['Desktop', Monitor, 1440, 900],
  ['Tablet', Tablet, 768, 1024],
  ['Mobile', Smartphone, 390, 844]
] as const

type VueBuild = Awaited<ReturnType<typeof import('../../web/vuePreview').buildVue>>
type PreviewDeps = import('../../web/vuePreview').PreviewDeps

export const Studio = forwardRef<
  StudioHandle,
  {
    project: Project
    mode: Mode
    urls: Map<string, string>
    saved: string
    changed: number
    dirHandle?: FsDirectoryHandle
    onBindDir?: (dir: FsDirectoryHandle) => void
    onTouch: () => void
    onPendingChange?: (count: number) => void
    onNotice: (message: string) => void
    onBridge: () => void
    onFolder: () => void
    onExport: () => void
    onRefreshAssets: () => void
    onOpen: (action: ProjectAction) => void
    onMode: (mode: Mode) => void
    onCompare: (html: string) => void
  }
>(function Studio(
  {
    project,
    mode,
    urls,
    saved,
    changed,
    dirHandle,
    onBindDir,
    onTouch,
    onPendingChange,
    onNotice,
    onBridge,
    onFolder,
    onExport,
    onRefreshAssets,
    onOpen,
    onMode,
    onCompare
  },
  ref
) {
  const { locale, t } = useI18n()
  const bridge = project.bridge
  const liveBridge = Boolean(bridge?.targetUrl)
  const app = liveBridge ? undefined : (project.vue ?? project.react)
  const framework = project.vue ? 'Vue 3' : project.react ? 'React' : ''
  const visual = mode === 'visual'
  const split = mode === 'split'
  const canvas = visual || split

  const historyRef = useRef<ReturnType<typeof projectHistory> | null>(null)
  if (!historyRef.current) historyRef.current = projectHistory(project)
  const { past, future, write: rawWrite, step } = historyRef.current

  const [localTick, setLocalTick] = useState(0)
  const bump = useCallback(() => {
    setLocalTick((t) => t + 1)
    onTouch()
  }, [onTouch])

  const write = useCallback(
    (file: Project['sources'][number], text: string, note?: EditNote, batch?: number) => {
      rawWrite(file, text, note, batch)
      bump()
    },
    [rawWrite, bump]
  )

  const active = project.sources.find((f) => f.path === project.active) ?? project.sources[0]!

  const editorRef = useRef<SourceEditorHandle>(null)
  const pendingRangeRef = useRef<{ path: string; from: number; to: number } | undefined>(undefined)

  const highlight = useCallback(
    (from: number, to: number) => {
      if (editorRef.current) editorRef.current.locate(from, to)
      else pendingRangeRef.current = { path: project.active, from, to }
    },
    [project]
  )

  useEffect(() => {
    if (!visual && editorRef.current && pendingRangeRef.current) {
      const range = pendingRangeRef.current
      pendingRangeRef.current = undefined
      if (range.path === project.active) editorRef.current.locate(range.from, range.to)
    }
  })

  const [position, setPosition] = useState('行 1 · 列 1')
  const [left, setLeft] = useState(() => window.innerWidth > 800)
  const [right, setRight] = useState(() => window.innerWidth > 1080)
  const [side, setSide] = useState<'files' | 'layers' | 'assets'>(visual ? 'layers' : 'files')

  useEffect(() => {
    setSide(visual ? 'layers' : 'files')
  }, [visual])

  const [vertical, setVertical] = useState(true)
  const [fraction, setFraction] = useState(0.56)
  const narrowRef = useRef<MediaQueryList | null>(null)
  if (!narrowRef.current) narrowRef.current = window.matchMedia('(max-width: 800px)')

  useEffect(() => {
    const mq = narrowRef.current!
    const onChange = () => {
      setLeft(!mq.matches)
      if (mq.matches) {
        setRight(false)
        setVertical(true)
        setFraction(0.56)
      }
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  function togglePane(which: 'left' | 'right') {
    const mq = narrowRef.current!
    if (which === 'left') {
      setLeft((prev) => {
        const next = !prev
        if (mq.matches && next) setRight(false)
        return next
      })
    } else {
      setRight((prev) => {
        const next = !prev
        if (mq.matches && next) setLeft(false)
        return next
      })
    }
  }

  const centerRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const bridgeFrameRef = useRef<HTMLIFrameElement>(null)
  const modalRef = useRef<HTMLDialogElement>(null)
  const runnerRef = useRef<HTMLIFrameElement>(null)
  const runtimeRef = useRef<HTMLIFrameElement>(null)
  const trailElRef = useRef<HTMLElement>(null)
  const layerListRef = useRef<LayerTreeHandle>(null)
  const fileTabsRef = useRef<HTMLDivElement>(null)
  const fileListRef = useRef<HTMLDivElement>(null)
  const depInputRef = useRef<HTMLInputElement>(null)
  const syncInputRef = useRef<HTMLInputElement>(null)

  const [running, setRunning] = useState(false)
  const [inspecting, setInspecting] = useState(true)
  const [autoFit, setAutoFit] = useState(true)
  const [altHeld, setAltHeld] = useState(false)
  const [manualZoom, setManualZoom] = useState<number | null>(null)
  const [spacePan, setSpacePan] = useState(false)
  const [panGrabbing, setPanGrabbing] = useState(false)
  const [dragDelta, setDragDelta] = useState<{ dx: number; dy: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [frame, setFrame] = useState(() => buildPage(project, urls))
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState('')
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [selection, setSelection] = useState('0')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(['0']))
  const [multiBounds, setMultiBounds] = useState<
    { id: string; left: number; top: number; width: number; height: number }[]
  >([])
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  const [ownerFocus, setOwnerFocus] = useState('')
  const [fields, setFields] = useState<Fields>()
  const [bounds, setBounds] = useState<{
    left: number
    top: number
    width: number
    height: number
  }>()
  const [peerBounds, setPeerBounds] = useState<
    { left: number; top: number; width: number; height: number }[]
  >([])
  const [activeScope, setActiveScope] = useState<Scope>('auto')

  const [trusted, setTrusted] = useState(false)
  const [building, setBuilding] = useState(false)
  const [compiled, setCompiled] = useState<VueBuild>()
  const [deps, setDeps] = useState<PreviewDeps>(() => new Map())
  const [route, setRoute] = useState('/')
  const [ruleCounts, setRuleCounts] = useState<Record<string, number>>({})
  const [bridgePicked, setBridgePicked] = useState<BridgePickedElement>()
  const [bridgeMatchedFile, setBridgeMatchedFile] = useState('')
  const [bridgeTree, setBridgeTree] = useState<BridgeTreeNode[]>([])
  const [bridgeSelectedId, setBridgeSelectedId] = useState('')
  const bridgeStagedClassRef = useRef<{
    selectedId: string
    base: string
    current: string
  } | null>(null)

  const [changesOpen, setChangesOpen] = useState(false)
  const [summary, setSummary] = useState(false)
  const [excludedEdits, setExcludedEdits] = useState<Set<number>>(() => new Set())
  const [aiOpen, setAiOpen] = useState(false)
  const [aiGoal, setAiGoal] = useState('')
  const [newCheckText, setNewCheckText] = useState('')
  const [checks, setChecks] = useState<CheckItem[]>(() =>
    locale === 'en'
      ? [
          { id: 'empty', label: 'Empty / initial state renders cleanly', done: false },
          { id: 'interact', label: 'Interaction updates state and copy accurately', done: false },
          { id: 'mobile', label: 'Mobile (390px) layout has zero overflow', done: false }
        ]
      : [
          { id: 'empty', label: '空状态 / 初始状态显示正常', done: false },
          { id: 'interact', label: '交互操作后状态与文案更新正确', done: false },
          { id: 'mobile', label: '手机端（390px）布局无溢出', done: false }
        ]
  )
  const [syncState, setSyncState] = useState<(SyncState & { incoming: Project }) | undefined>()

  const [opened, setOpened] = useState<Set<string>>(() => new Set([project.active]))
  const [filter, setFilter] = useState('')
  const [folders, setFolders] = useState<Set<string>>(() => new Set())

  // Mirror frequently-read state in refs for async/event callbacks.
  const readyRef = useRef(ready)
  readyRef.current = ready
  const buildingRef = useRef(building)
  buildingRef.current = building
  const problemRef = useRef(problem)
  problemRef.current = problem
  const inspectingRef = useRef(inspecting)
  inspectingRef.current = inspecting
  const frameRef = useRef(frame)
  frameRef.current = frame
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const selectedIdsRef = useRef(selectedIds)
  selectedIdsRef.current = selectedIds
  const marqueeBaseRef = useRef<Set<string>>(new Set())
  const groupMarkElRef = useRef<HTMLDivElement>(null)
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {})
  const activeScopeRef = useRef(activeScope)
  activeScopeRef.current = activeScope
  const compiledRef = useRef(compiled)
  compiledRef.current = compiled
  const trustedRef = useRef(trusted)
  trustedRef.current = trusted
  const depsRef = useRef(deps)
  depsRef.current = deps
  const routeRef = useRef(route)
  routeRef.current = route
  const urlsRef = useRef(urls)
  urlsRef.current = urls
  const modeRef = useRef(mode)
  modeRef.current = mode
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const fieldsRef = useRef(fields)
  fieldsRef.current = fields
  const canvasRef = useRef(canvas)
  canvasRef.current = canvas
  const visualRef = useRef(visual)
  visualRef.current = visual

  const restoreRef = useRef<(() => void) | undefined>(undefined)
  const scrollPositionRef = useRef({ x: 0, y: 0 })
  const nestedScrollRef = useRef<{ id: string; x: number; y: number }[]>([])
  const previousRuntimeRef = useRef('')
  const lastSnapshotRef = useRef<{ bundle: VueBuild; body: string } | null>(null)
  const generationRef = useRef(0)
  const timeoutRef = useRef<number | undefined>(undefined)
  const debounceRef = useRef<number | undefined>(undefined)
  const dirtyWhileHiddenRef = useRef(false)
  const batchSeqRef = useRef(0)
  const spacePanRef = useRef(false)
  spacePanRef.current = spacePan
  const panStateRef = useRef<{ x: number; y: number; left: number; top: number } | undefined>(
    undefined
  )
  const changeTextRef = useRef<(value: string, target?: Layer) => boolean>(() => false)
  const moveDragRef = useRef<
    (phase: 'start' | 'move' | 'end' | 'cancel', item: Layer, dx: number, dy: number) => void
  >(() => {})
  const moveStateRef = useRef<
    | {
        items: {
          layer: Layer
          el: HTMLElement
          origTransform: string
          origWillChange: string
          baseTransform: string
          basePos: string
          baseLeft: number
          baseTop: number
          hadStaticLeft: boolean
          hadStaticTop: boolean
        }[]
      }
    | undefined
  >(undefined)
  const markElRef = useRef<HTMLDivElement>(null)
  const sizeBadgeRef = useRef<HTMLSpanElement>(null)
  const resizeRafRef = useRef(0)
  const wheelZoomRef = useRef<(e: WheelEvent) => void>(() => {})
  const spaceKeyRef = useRef<(e: globalThis.KeyboardEvent, down: boolean) => void>(() => {})
  const resizeStateRef = useRef<
    | {
        axis: 'e' | 's' | 'se'
        startX: number
        startY: number
        startW: number
        startH: number
        nextW?: number
        nextH?: number
      }
    | undefined
  >(undefined)

  const tailwind = hasTailwind(project)
  const designTokens = useMemo(() => extractDesignTokens(project), [project, changed])
  const report = useMemo(() => diagnoseProject(project, new Set(deps.keys())), [project, deps])

  const fitZoom = Math.min(
    1,
    Math.max(0.01, (size.width - 40) / project.width),
    Math.max(0.01, (size.height - 32) / project.height)
  )
  const zoom = manualZoom !== null ? manualZoom : autoFit ? fitZoom : 1
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  const zoomBy = useCallback((factor: number) => {
    setManualZoom((prev) => {
      const base = prev ?? zoomRef.current
      return Math.max(0.2, Math.min(3, Number((base * factor).toFixed(3))))
    })
  }, [])

  wheelZoomRef.current = (e: WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1
    zoomBy(factor)
  }

  spaceKeyRef.current = (e: globalThis.KeyboardEvent, down: boolean) => {
    if (e.code !== 'Space') return
    if (down) {
      const target = e.target as HTMLElement | null
      if (target?.closest?.('input,textarea,select,[contenteditable="true"],.cm-editor')) return
      if (!canvasRef.current) return
      e.preventDefault()
      if (!spacePanRef.current) setSpacePan(true)
    } else if (spacePanRef.current) {
      setSpacePan(false)
      setPanGrabbing(false)
      panStateRef.current = undefined
    }
  }

  useEffect(() => {
    const vp = viewportRef.current
    const onWheel = (e: WheelEvent) => wheelZoomRef.current(e)
    const onKeyDown = (e: globalThis.KeyboardEvent) => spaceKeyRef.current(e, true)
    const onKeyUp = (e: globalThis.KeyboardEvent) => spaceKeyRef.current(e, false)
    const onBlur = () => {
      setSpacePan(false)
      setPanGrabbing(false)
      panStateRef.current = undefined
    }
    vp?.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      vp?.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  const scaleBox: CSSProperties = {
    width: project.width * zoom + 'px',
    height: project.height * zoom + 'px'
  }
  const webStyle: CSSProperties = {
    width: project.width + 'px',
    height: project.height + 'px',
    transform: `scale(${zoom})`
  }

  const baseIndex = useMemo(() => indexLayers(frame.layers), [frame.layers])
  const baseIndexRef = useRef(baseIndex)
  baseIndexRef.current = baseIndex

  const [draftPast, setDraftPast] = useState<DraftAction[]>([])
  const [draftFuture, setDraftFuture] = useState<DraftAction[]>([])
  const [deferredIntents, setDeferredIntents] = useState<DeferredIntent[]>([])
  // Source ranges in the canvas refer to the initial revision, even after an idle sync.
  const draftBaseRef = useRef<Project | null>(null)
  const [syncedDraft, setSyncedDraft] = useState<DraftAction[]>()
  const draftPastRef = useRef(draftPast)
  draftPastRef.current = draftPast
  const draftFutureRef = useRef(draftFuture)
  draftFutureRef.current = draftFuture
  const draftCacheRef = useRef(createDraftDomCache())
  const flushDraftRef = useRef<(refreshAfter?: boolean, reveal?: boolean) => boolean>(() => false)

  const index = useMemo(() => {
    if (!draftPast.some((a) => a.kind === 'text')) return baseIndex
    const overlaid = frame.layers.map((l) => {
      const txt = overlayDraftText(l, draftPast)
      if (txt === undefined || !l.text) return l
      return {
        ...l,
        text: { ...l.text, value: txt },
        caption: txt.trim().replace(/\s+/g, ' ').slice(0, 80) || l.caption
      }
    })
    return indexLayers(overlaid)
  }, [baseIndex, draftPast, frame.layers])

  const effectiveChanged = useMemo(() => {
    const paths = new Set(project.sources.filter((f) => f.text !== f.original).map((f) => f.path))
    if (draftPast.length > 0 && draftPast !== syncedDraft) {
      for (const p of countDraftTouchedFiles(
        draftBaseRef.current ?? project,
        baseIndex,
        draftPast
      )) {
        paths.add(p)
      }
    }
    return paths.size
  }, [baseIndex, changed, draftPast, project, syncedDraft])

  useEffect(() => {
    onPendingChange?.(effectiveChanged)
  }, [effectiveChanged, onPendingChange])
  const selectedRow = index.elements.get(selection)
  const layer = selectedRow?.layer
  const layerRef = useRef(layer)
  layerRef.current = layer
  const sameFileSiblings = useMemo(() => {
    if (!selectedRow) return []
    const targetPath = selectedRow.layer.path ?? project.entry
    return [...index.elements.values()].filter(
      (r) =>
        r.parent?.id === selectedRow.parent?.id && (r.layer.path ?? project.entry) === targetPath
    )
  }, [index, project.entry, selectedRow])
  const siblingIdx = selectedRow ? sameFileSiblings.findIndex((r) => r.id === selectedRow.id) : -1
  const prevSibling = siblingIdx > 0 ? sameFileSiblings[siblingIdx - 1]?.layer : undefined
  const nextSibling =
    siblingIdx >= 0 && siblingIdx < sameFileSiblings.length - 1
      ? sameFileSiblings[siblingIdx + 1]?.layer
      : undefined

  const trail = useMemo(
    () => ancestors(index.elements.get(selection)).map((row) => row.layer),
    [index, selection]
  )
  const componentTrail = useMemo(
    () => ancestors(index.components.get(layer?.owners?.at(-1)?.id ?? '')),
    [index, layer]
  )
  const owner = componentTrail.find((row) => row.id === ownerFocus) ?? componentTrail.at(-1)
  const instances = useMemo(
    () => (layer ? (index.repeats.get(templateKey(layer)) ?? []) : []),
    [index, layer]
  )
  const instancesRef = useRef(instances)
  instancesRef.current = instances
  const instance = layer ? instances.indexOf(layer) : -1

  const selectRef = useRef<
    (
      item: Layer,
      scroll?: boolean,
      componentId?: string,
      reveal?: boolean,
      additive?: boolean
    ) => void
  >(() => {})
  const handleMarqueeRef = useRef<
    (
      phase: 'start' | 'move' | 'end' | 'cancel',
      rect: MarqueeRect,
      additive: boolean,
      startContainerId?: string
    ) => void
  >(() => {})
  const clearSelectionRef = useRef<() => void>(() => {})

  const {
    attach,
    hover,
    hovered,
    measureHover,
    hoverStyle,
    hoverBounds,
    panelRef,
    menu,
    menuKey,
    choose,
    rectStyle,
    dismiss,
    node
  } = useCanvasPick(
    iframeRef,
    index,
    selection,
    canvas && ready && inspecting && !problem,
    zoom,
    (item, scroll, additive) => selectRef.current(item, scroll, '', true, additive),
    (item, value) => changeTextRef.current(value, item),
    spacePanRef,
    (phase, item, dx, dy) => moveDragRef.current(phase, item, dx, dy),
    (item) => {
      if (activeScopeRef.current === 'isolate' && (item.instances ?? 1) > 1) {
        onNotice(
          '无法单独隔离共享模板中的单个实例，已停止写入。请切换为「当前模板」或通过 props 区分。'
        )
        return false
      }
      return true
    },
    onNotice,
    selectedIdsRef,
    (phase, rect, additive, startContainerId) =>
      handleMarqueeRef.current(phase, rect, additive, startContainerId),
    () => clearSelectionRef.current()
  )

  const currentNode = useCallback(() => node(selectionRef.current), [node])

  const measure = useCallback(() => {
    measureHover()
    const target = currentNode()
    if (!readyRef.current || !target || (app && !inspectingRef.current)) return
    const rect = target.getBoundingClientRect()
    const nextBounds = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    boundsRef.current = nextBounds
    setBounds(nextBounds)
    let currentFields = fieldsRef.current
    if (!restoreRef.current) {
      const doc = target.ownerDocument
      const selId = selectionRef.current
      const base =
        readUntouchedStyles(
          doc,
          selId,
          frameRef.current.styles,
          draftBaseRef.current ?? project,
          draftCacheRef.current
        ) ?? readStyles(target, frameRef.current.styles, draftBaseRef.current ?? project)
      const curBaseLayer = baseIndexRef.current.elements.get(selId)?.layer
      currentFields =
        curBaseLayer && draftPastRef.current.length > 0
          ? overlayDraftFields(base, target, curBaseLayer, draftPastRef.current)
          : base
      fieldsRef.current = currentFields
      setFields(currentFields)
    }
    const peers: { left: number; top: number; width: number; height: number }[] = []
    const seen = new Set<Element>([target])
    for (const inst of instancesRef.current) {
      if (inst.id === selectionRef.current) continue
      const el = node(inst.id)
      if (el && !seen.has(el)) {
        seen.add(el)
        const r = el.getBoundingClientRect()
        if (r.width && r.height)
          peers.push({ left: r.left, top: r.top, width: r.width, height: r.height })
      }
    }
    if (activeScopeRef.current === 'rule' && currentFields) {
      const doc = target.ownerDocument
      const rule = currentFields.width.block ?? currentFields['border-radius'].block
      if (rule && rule.inline === undefined) {
        const sel = rule.scopeId ? rule.selector + '[' + rule.scopeId + ']' : rule.selector
        try {
          for (const el of doc.querySelectorAll(sel)) {
            if (seen.has(el)) continue
            seen.add(el)
            const r = el.getBoundingClientRect()
            if (r.width && r.height)
              peers.push({ left: r.left, top: r.top, width: r.width, height: r.height })
          }
        } catch {
          /* ignore complex selector */
        }
      }
    }
    setPeerBounds(peers)
    const ids = selectedIdsRef.current
    if (ids.size > 1) {
      const mBounds: { id: string; left: number; top: number; width: number; height: number }[] = []
      for (const id of ids) {
        const el = node(id)
        if (!el) continue
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
          mBounds.push({ id, left: r.left, top: r.top, width: r.width, height: r.height })
        }
      }
      setMultiBounds(mBounds)
    } else {
      setMultiBounds([])
    }
  }, [app, currentNode, measureHover, node, project])

  const handleScopeChange = useCallback(
    (s: Scope) => {
      if (activeScopeRef.current === s) return
      activeScopeRef.current = s
      setActiveScope(s)
      measure()
    },
    [measure]
  )

  const cancelPreview = useCallback(() => {
    if (!restoreRef.current) return
    restoreRef.current()
    restoreRef.current = undefined
    measure()
  }, [measure])

  const previewStyle = useCallback(
    (name: Property, value: string) => {
      const el = currentNode()
      if (!readyRef.current || !el || buildingRef.current || problemRef.current) return
      if (!restoreRef.current) {
        const previous = el.getAttribute('style')
        restoreRef.current = () => {
          if (previous === null) el.removeAttribute('style')
          else el.setAttribute('style', previous)
        }
      }
      el.style.setProperty(name, value, 'important')
      measure()
    },
    [currentNode, measure]
  )

  const updateFrame = useCallback(
    (snapshot?: VueSnapshot) => {
      const page = buildPage(project, urlsRef.current, snapshot)
      if (page.srcdoc !== frameRef.current.srcdoc) {
        cancelPreview()
        draftBaseRef.current = null
        setSyncedDraft(undefined)
        draftPastRef.current = []
        draftFutureRef.current = []
        draftCacheRef.current = createDraftDomCache()
        setDraftPast([])
        setDraftFuture([])
        const win = iframeRef.current?.contentWindow
        if (win && readyRef.current) {
          scrollPositionRef.current = { x: win.scrollX, y: win.scrollY }
          nestedScrollRef.current = []
          for (let el = currentNode()?.parentElement; el; el = el.parentElement) {
            const id = el.getAttribute('data-fl-node')
            if (id && (el.scrollLeft || el.scrollTop))
              nestedScrollRef.current.push({ id, x: el.scrollLeft, y: el.scrollTop })
          }
        }
        readyRef.current = false
        setReady(false)
      }
      const previous = layerRef.current
      const runtimeKey = snapshot ? (compiledRef.current?.nonce ?? '') : ''
      const sameRuntime = !!runtimeKey && runtimeKey === previousRuntimeRef.current
      const restored =
        previous && restoreSelection(previous, frameRef.current.layers, page.layers, sameRuntime)
      const clearSelection =
        sameRuntime && !restored && (!selectionRef.current || !!previous?.runtimeId)
      if (!restored || restored.id !== previous?.id) nestedScrollRef.current = []
      if (runtimeKey !== previousRuntimeRef.current) setOwnerFocus('')
      previousRuntimeRef.current = runtimeKey
      frameRef.current = page
      setFrame(page)
      const nextSel = restored?.id ?? (clearSelection ? '' : (page.layers[0]?.id ?? ''))
      selectionRef.current = nextSel
      setSelection(nextSel)
      const nextIds = nextSel ? new Set([nextSel]) : new Set<string>()
      selectedIdsRef.current = nextIds
      setSelectedIds(nextIds)
      setMultiBounds([])
      if (!nextSel) {
        fieldsRef.current = undefined
        boundsRef.current = undefined
        setFields(undefined)
        setBounds(undefined)
      }
      if (readyRef.current) requestAnimationFrame(measure)
    },
    [cancelPreview, currentNode, measure, project]
  )

  const compile = useCallback(async () => {
    if (!app || !trustedRef.current) return
    const previous = problemRef.current || buildingRef.current ? undefined : compiledRef.current
    const current = ++generationRef.current
    window.clearTimeout(timeoutRef.current)
    buildingRef.current = true
    problemRef.current = ''
    setBuilding(true)
    setProblem('')
    try {
      const result = project.vue
        ? await (
            await import('../../web/vuePreview')
          ).buildVue(project, urlsRef.current, routeRef.current, depsRef.current)
        : await (
            await import('../../web/reactPreview')
          ).buildReact(project, urlsRef.current, depsRef.current)
      if (current !== generationRef.current) return
      const win = runtimeRef.current?.contentWindow
      if (
        previous &&
        win &&
        result.start === previous.start &&
        Object.keys(previous.imports).length === Object.keys(result.imports).length &&
        Object.entries(result.imports).every(
          ([key, code]) => key === 'vue-router' || previous.imports[key] === code
        )
      ) {
        const kept = { ...result, nonce: previous.nonce, srcdoc: previous.srcdoc }
        compiledRef.current = kept
        setCompiled(kept)
        win.postMessage({ css: result.cssText, token: previous.nonce }, '*')
      } else {
        compiledRef.current = result
        setCompiled(result)
      }
      timeoutRef.current = window.setTimeout(() => {
        buildingRef.current = false
        problemRef.current = framework + ' 应用未能在 12 秒内启动，请检查入口或切换组件'
        setBuilding(false)
        setProblem(problemRef.current)
      }, 12000)
    } catch (err) {
      if (current !== generationRef.current) return
      buildingRef.current = false
      problemRef.current = String(err instanceof Error ? err.message : err).slice(0, 650)
      setBuilding(false)
      setProblem(problemRef.current)
    }
  }, [app, framework, project])

  const refresh = useCallback(() => {
    window.clearTimeout(debounceRef.current)
    if (app) {
      void compile()
      return
    }
    try {
      updateFrame()
    } catch {
      onNotice('预览暂时无法更新，请检查 HTML 或 CSS')
    }
  }, [app, compile, onNotice, updateFrame])

  const openFile = useCallback(
    (path: string) => {
      if (app) {
        setFilter((prev) => (!path.toLowerCase().includes(prev.trim().toLowerCase()) ? '' : prev))
        setFolders((prev) => {
          let changedDir = false
          for (const dir of prev) {
            if (path.startsWith(dir + '/')) {
              changedDir = true
              break
            }
          }
          if (!changedDir) return prev
          const next = new Set(prev)
          for (const dir of next) if (path.startsWith(dir + '/')) next.delete(dir)
          return next
        })
        requestAnimationFrame(() => {
          fileListRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
        })
      }
      setOpened((prev) => {
        if (prev.has(path)) return prev
        const next = new Set(prev)
        next.add(path)
        return next
      })
      project.active = path
      bump()
      if (!app && isHtml(path) && path !== project.entry) {
        flushDraftRef.current(false)
        project.entry = path
        selectionRef.current = '0'
        setSelection('0')
        const resetIds = new Set(['0'])
        selectedIdsRef.current = resetIds
        setSelectedIds(resetIds)
        setMultiBounds([])
        refresh()
      }
    },
    [app, bump, project, refresh]
  )

  const clearSelection = useCallback(() => {
    cancelPreview()
    setOwnerFocus('')
    selectionRef.current = ''
    setSelection('')
    const empty = new Set<string>()
    selectedIdsRef.current = empty
    setSelectedIds(empty)
    boundsRef.current = undefined
    fieldsRef.current = undefined
    setBounds(undefined)
    setFields(undefined)
    setPeerBounds([])
    setMultiBounds([])
  }, [cancelPreview])
  clearSelectionRef.current = clearSelection

  const selectMany = useCallback(
    (ids: string[]) => {
      cancelPreview()
      const unique = [...new Set(ids)].filter((id) => index.elements.has(id))
      if (!unique.length) {
        clearSelection()
        return
      }
      const nextSet = new Set(unique)
      selectedIdsRef.current = nextSet
      setSelectedIds(nextSet)
      const primary = unique.includes(selectionRef.current) ? selectionRef.current : unique[0]
      selectionRef.current = primary
      setSelection(primary)
      const primaryLayer = index.elements.get(primary)?.layer
      if (primaryLayer) openFile(primaryLayer.path ?? project.entry)
      requestAnimationFrame(() => measure())
    },
    [cancelPreview, clearSelection, index.elements, measure, openFile, project.entry]
  )

  const hitTestMarquee = useCallback(
    (screenRect: MarqueeRect, startContainerId?: string): string[] => {
      const frameEl = iframeRef.current
      if (!frameEl) return []
      const ir = frameEl.getBoundingClientRect()
      const z = zoomRef.current
      const mLeft = (screenRect.left - ir.left) / z
      const mTop = (screenRect.top - ir.top) / z
      const mRight = (screenRect.right - ir.left) / z
      const mBottom = (screenRect.bottom - ir.top) / z

      const candidates: { row: Row; rect: DOMRect; enclosed: boolean }[] = []
      const hitSet = new Set<string>()
      const enclosedSet = new Set<string>()

      for (const row of index.elements.values()) {
        if (startContainerId && row.id === startContainerId) continue
        const el = node(row.id)
        if (!el) continue
        const r = el.getBoundingClientRect()
        if (r.width <= 0 || r.height <= 0) continue
        const overlaps = r.left < mRight && r.right > mLeft && r.top < mBottom && r.bottom > mTop
        if (!overlaps) continue
        // Skip any container that completely wraps the marquee box.
        if (
          row.branch &&
          r.left <= mLeft &&
          r.right >= mRight &&
          r.top <= mTop &&
          r.bottom >= mBottom
        ) {
          continue
        }
        const enclosed =
          r.left >= mLeft && r.right <= mRight && r.top >= mTop && r.bottom <= mBottom
        candidates.push({ row, rect: r, enclosed })
        hitSet.add(row.id)
        if (row.branch && enclosed) enclosedSet.add(row.id)
      }

      const hasDescendantHit = (row: Row) => {
        if (!row.branch) return false
        for (const cand of candidates) {
          if (cand.row.id === row.id) continue
          for (let p = cand.row.parent; p; p = p.parent) {
            if (p.id === row.id) return true
          }
        }
        return false
      }

      const result: string[] = []
      for (const cand of candidates) {
        let coveredByParent = false
        for (let p = cand.row.parent; p; p = p.parent) {
          if (enclosedSet.has(p.id)) {
            coveredByParent = true
            break
          }
        }
        if (coveredByParent) continue
        if (cand.row.branch && !cand.enclosed && hasDescendantHit(cand.row)) continue
        result.push(cand.row.id)
      }
      return result
    },
    [index.elements, node]
  )

  handleMarqueeRef.current = (phase, rect, additive, startContainerId) => {
    if (phase === 'cancel') {
      setMarqueeBox(null)
      return
    }
    if (phase === 'start') {
      marqueeBaseRef.current = additive ? new Set(selectedIdsRef.current) : new Set()
    }
    if (phase === 'start' || phase === 'move') {
      setMarqueeBox({
        left: rect.left,
        top: rect.top,
        width: rect.right - rect.left,
        height: rect.bottom - rect.top
      })
      const hits = hitTestMarquee(rect, startContainerId)
      const next = additive ? [...marqueeBaseRef.current, ...hits] : hits
      if (next.length) {
        const nextSet = new Set(next)
        selectedIdsRef.current = nextSet
        setSelectedIds(nextSet)
        const primary = next.includes(selectionRef.current) ? selectionRef.current : next[0]
        selectionRef.current = primary
        setSelection(primary)
        measure()
      } else if (!additive) {
        clearSelection()
      }
      return
    }
    // phase === 'end'
    setMarqueeBox(null)
    const hits = hitTestMarquee(rect, startContainerId)
    const next = additive ? [...marqueeBaseRef.current, ...hits] : hits
    if (next.length) selectMany(next)
    else if (!additive) clearSelection()
  }

  const select = useCallback(
    (item: Layer, scroll = true, componentId = '', reveal = true, additive = false) => {
      cancelPreview()
      if (additive && !componentId) {
        const nextSet = new Set(selectedIdsRef.current)
        if (nextSet.has(item.id)) {
          if (nextSet.size > 1) {
            nextSet.delete(item.id)
            const fallback = [...nextSet][0]
            selectedIdsRef.current = nextSet
            setSelectedIds(nextSet)
            selectionRef.current = fallback
            setSelection(fallback)
            requestAnimationFrame(() => measure())
            return
          }
        } else {
          nextSet.add(item.id)
          selectedIdsRef.current = nextSet
          setSelectedIds(nextSet)
        }
      } else {
        const single = new Set([item.id])
        selectedIdsRef.current = single
        setSelectedIds(single)
        setMultiBounds([])
      }
      setOwnerFocus(componentId)
      selectionRef.current = item.id
      setSelection(item.id)
      const returning = canvasRef.current && !inspectingRef.current
      if (canvasRef.current) {
        inspectingRef.current = true
        setInspecting(true)
        setRight(true)
        if (narrowRef.current?.matches) setLeft(false)
      }
      openFile(item.path ?? project.entry)
      const finish = () => {
        if (scroll) currentNode()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        measure()
        requestAnimationFrame(() => {
          if (reveal) layerListRef.current?.reveal(true)
          highlight(item.from, item.to)
        })
      }
      if (returning) requestAnimationFrame(finish)
      else finish()
    },
    [cancelPreview, currentNode, highlight, measure, openFile, project]
  )
  selectRef.current = select

  const previewApp = useCallback(() => {
    previousRuntimeRef.current = ''
    setOwnerFocus('')
    trustedRef.current = true
    setTrusted(true)
    if (app) openFile(app.component || project.entry)
    selectionRef.current = '0'
    setSelection('0')
    const resetIds = new Set(['0'])
    selectedIdsRef.current = resetIds
    setSelectedIds(resetIds)
    setMultiBounds([])
    routeRef.current = '/'
    setRoute('/')
    inspectingRef.current = true
    setInspecting(true)
    refresh()
  }, [app, openFile, project, refresh])

  // Receive rendered HTML snapshot from sandboxed Vue/React runtime iframe.
  useEffect(() => {
    if (!app) return
    const receive = (event: MessageEvent) => {
      const bundle = compiledRef.current
      if (!bundle || event.origin !== 'null' || event.data?.token !== bundle.nonce) return
      const runtime = !!event.source && event.source === runtimeRef.current?.contentWindow
      if (
        event.data.requestAssets &&
        event.ports[0] &&
        event.source &&
        (runtime || event.source === runnerRef.current?.contentWindow)
      ) {
        event.ports[0].postMessage(previewBlobs(urlsRef.current) ?? new Map())
        event.ports[0].close()
        return
      }
      if (!runtime || problemRef.current) return
      const { body, error, route: path } = event.data
      window.clearTimeout(timeoutRef.current)
      buildingRef.current = false
      setBuilding(false)
      if (typeof error === 'string') {
        problemRef.current = error.slice(0, 500)
        setProblem(problemRef.current)
        return
      }
      if (typeof body !== 'string' || body.length > 16000000) {
        problemRef.current = '预览内容过大'
        setProblem(problemRef.current)
        return
      }
      // Unsolicited runtime mutations (timers, hover, resize) must not replace the
      // baseline DOM and invalidate layer IDs while a visual edit or redo is pending.
      if (
        inspectingRef.current &&
        (restoreRef.current || draftPastRef.current.length || draftFutureRef.current.length)
      )
        return
      if (typeof path === 'string' && path.startsWith('/') && path.length <= 2048) {
        routeRef.current = path
        setRoute(path)
      }
      try {
        if (lastSnapshotRef.current?.bundle === bundle && lastSnapshotRef.current.body === body)
          return
        lastSnapshotRef.current = { bundle, body }
        updateFrame({ ...bundle, html: '<body>' + body + '</body>' })
      } catch {
        problemRef.current = '无法解析渲染结果'
        setProblem(problemRef.current)
      }
    }
    window.addEventListener('message', receive)
    return () => {
      generationRef.current++
      window.clearTimeout(timeoutRef.current)
      window.removeEventListener('message', receive)
    }
  }, [app, updateFrame])

  // Refresh canvas when asset URLs change (e.g. live image sync).
  const firstUrlsRef = useRef(true)
  useEffect(() => {
    if (firstUrlsRef.current) {
      firstUrlsRef.current = false
      return
    }
    if (!app || trustedRef.current) refresh()
  }, [urls, app, refresh])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const doc = iframeRef.current?.contentDocument
    if (readyRef.current && doc) {
      if (draftPastRef.current.length > 0) {
        applyDraftToStaticDom(
          doc,
          baseIndexRef.current,
          draftPastRef.current,
          draftCacheRef.current
        )
      } else {
        restoreStaticDom(doc, draftCacheRef.current)
      }
    }
    requestAnimationFrame(measure)
  }, [project.width, project.height, measure])

  useEffect(() => {
    requestAnimationFrame(measure)
  }, [size.width, size.height, zoom, mode, inspecting, measure])

  useEffect(() => {
    if (!canvas) return
    const needsSync =
      dirtyWhileHiddenRef.current ||
      (!liveBridge &&
        (!app || trustedRef.current) &&
        project.sources.some((f) => f.text !== frameRef.current.sources.get(f.path)))
    if (needsSync) {
      dirtyWhileHiddenRef.current = false
      refresh()
    }
  }, [app, canvas, liveBridge, project, refresh])

  useEffect(() => {
    dismiss()
  }, [left, inspecting, dismiss])

  useEffect(() => {
    if (trailElRef.current) trailElRef.current.scrollLeft = trailElRef.current.scrollWidth
  }, [selection, canvas])

  useEffect(() => {
    fileTabsRef.current
      ?.querySelector('.current')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [project.active])

  useEffect(() => {
    if (running && modalRef.current && !modalRef.current.open) modalRef.current.showModal()
  }, [running])

  useEffect(() => {
    return () => window.clearTimeout(debounceRef.current)
  }, [])

  const showFiles = useCallback((tab: 'files' | 'assets' | 'layers') => {
    setSide(tab)
    setLeft(true)
  }, [])

  const pushDraftAction = useCallback(
    (action: DraftAction) => {
      const doc = iframeRef.current?.contentDocument
      if (!doc) return
      draftBaseRef.current ??= { ...project, sources: project.sources.map((f) => ({ ...f })) }
      const nextPast = coalesceDraftAction(draftPastRef.current, action)
      draftPastRef.current = nextPast
      draftFutureRef.current = []
      setDraftPast(nextPast)
      setDraftFuture([])
      applyDraftToStaticDom(doc, baseIndexRef.current, nextPast, draftCacheRef.current)
      onTouch()
      measure()
    },
    [measure, onTouch, project]
  )

  // Publish the net changes without rebuilding the iframe or consuming undo/redo.
  const syncDraft = useCallback(() => {
    const base = draftBaseRef.current
    if (!base) return []
    const actions = draftPastRef.current
    const updates = compileDraftActions(base, baseIndexRef.current, actions)
    const texts = new Map(base.sources.map((f) => [f.path, f.text]))
    for (const update of updates) texts.set(update.path, update.text)
    for (const file of project.sources) file.text = texts.get(file.path) ?? file.text
    setSyncedDraft(actions)
    return updates
  }, [project])

  const flushDraft = useCallback(
    (refreshAfter = true, reveal = true): boolean => {
      const actions = draftPastRef.current
      const undone = draftFutureRef.current
      if (!actions.length && !undone.length) return false
      cancelPreview()
      const doc = iframeRef.current?.contentDocument
      if (doc) restoreStaticDom(doc, draftCacheRef.current)
      const base = draftBaseRef.current ?? project
      const baselineTexts = new Map(base.sources.map((f) => [f.path, f.text]))
      const prefixStates: ReturnType<typeof compileDraftActions>[] = []
      let pastUpdates: ReturnType<typeof compileDraftActions> = []
      let pastDeferred: DeferredIntent[] = []
      let allUpdates: ReturnType<typeof compileDraftActions> = []
      try {
        for (let i = 0; i < actions.length; i++) {
          const compiled = compileDraftActionsWithGate(
            base,
            baseIndexRef.current,
            actions.slice(0, i + 1)
          )
          prefixStates.push(compiled.updates)
          if (i === actions.length - 1) pastDeferred = compiled.deferred
        }
        pastUpdates = prefixStates[prefixStates.length - 1] ?? []
        allUpdates = undone.length
          ? compileDraftActions(base, baseIndexRef.current, [...actions, ...[...undone].reverse()])
          : []
      } catch (err) {
        onNotice((err as Error).message)
        if (doc && actions.length) {
          applyDraftToStaticDom(doc, baseIndexRef.current, actions, draftCacheRef.current)
        }
        return false
      }

      if (pastDeferred.length > 0) {
        setDeferredIntents((prev) => {
          const map = new Map(prev.map((d) => [d.id, d]))
          for (const d of pastDeferred) map.set(d.id, d)
          return [...map.values()]
        })
      }

      // Replay from the immutable revision so already published edits enter history just once.
      for (const file of project.sources) file.text = baselineTexts.get(file.path) ?? file.text
      draftBaseRef.current = null
      setSyncedDraft(undefined)
      draftPastRef.current = []
      draftFutureRef.current = []
      draftCacheRef.current = createDraftDomCache()
      setDraftPast([])
      setDraftFuture([])

      for (let i = 0; i < prefixStates.length; i++) {
        const stepMap = new Map(prefixStates[i].map((u) => [u.path, u]))
        const changedFiles = project.sources
          .map((file) => {
            const u = stepMap.get(file.path)
            const targetText = u?.text ?? baselineTexts.get(file.path)!
            return { file, targetText, u }
          })
          .filter(({ file, targetText }) => targetText !== file.text)
        if (!changedFiles.length) continue
        const action = actions[i]
        const batchId = changedFiles.length > 1 ? ++batchSeqRef.current : undefined
        for (const { file, targetText, u } of changedFiles) {
          let note: EditNote
          if (u && u.notes.length > 0) {
            if (
              action.kind === 'style' &&
              action.edits.length > 1 &&
              u.notes.length >= action.edits.length
            ) {
              const slice = u.notes.slice(u.notes.length - action.edits.length)
              note = {
                target: slice[0].target,
                label: action.label,
                before: slice[0].before,
                after: slice[slice.length - 1].after
              }
            } else {
              note = u.notes[u.notes.length - 1]
            }
          } else {
            note = {
              target: action.layerId,
              label: action.kind === 'text' ? '文本' : action.label,
              before: '',
              after: ''
            }
          }
          rawWrite(file, targetText, note, batchId)
        }
      }

      if (allUpdates.length > 0) {
        const futureDeltas = allUpdates.filter((u) => {
          const file = project.sources.find((f) => f.path === u.path)
          return !!file && file.text !== u.text
        })
        if (futureDeltas.length > 0) {
          const fBatch = futureDeltas.length > 1 ? ++batchSeqRef.current : undefined
          for (const u of futureDeltas) {
            const file = project.sources.find((f) => f.path === u.path)!
            const note: EditNote =
              u.notes.length === 1
                ? u.notes[0]
                : {
                    target: u.notes[0].target,
                    label: `${u.notes.length} 项属性`,
                    before: u.notes[0].before,
                    after: u.notes[u.notes.length - 1].after
                  }
            rawWrite(file, u.text, note, fBatch)
          }
          step(false)
        }
      }

      if (pastUpdates.length > 0 || allUpdates.length > 0) {
        bump()
      }

      if (pastUpdates.length > 0) {
        const primary = pastUpdates[0]
        if (reveal) openFile(primary.path)
        if (reveal && primary.highlightRange) {
          const { from, to } = primary.highlightRange
          requestAnimationFrame(() => highlight(from, to))
        }
        if (refreshAfter && canvasRef.current) {
          refresh()
        } else {
          dirtyWhileHiddenRef.current = true
        }
        return true
      }
      return false
    },
    [bump, cancelPreview, highlight, onNotice, openFile, project, rawWrite, refresh, step]
  )
  flushDraftRef.current = flushDraft

  const saveFile = useCallback(() => {
    flushDraftRef.current(true)
    const currentFile =
      project.sources.find((f) => f.path === project.active) ?? project.sources[0]!
    download(filename(project.active), strToU8(currentFile.text))
  }, [project])

  // Explicit undo/redo should reveal the affected file even across HTML/CSS.
  // Idle updates, in contrast, always leave the active tab alone.
  const revealHistoryEdit = useCallback(() => {
    if (!split) return
    const previous = project.sources.map((f) => f.text)
    try {
      const updates = syncDraft()
      const i = project.sources.findIndex((f, i) => f.text !== previous[i])
      if (i < 0) return
      const file = project.sources[i]
      if (file.path !== project.active) openFile(file.path)
      const range = updates.find((u) => u.path === file.path)?.highlightRange
      let start = 0
      if (!range)
        while (start < file.text.length && file.text[start] === previous[i][start]) start++
      requestAnimationFrame(() => {
        if (project.active === file.path) highlight(range?.from ?? start, range?.to ?? start)
      })
    } catch (err) {
      onNotice((err as Error).message)
    }
  }, [split, project, syncDraft, openFile, onNotice, highlight])

  const history = useCallback(
    (redo = false) => {
      cancelPreview()
      if (!redo && draftPastRef.current.length > 0) {
        const doc = iframeRef.current?.contentDocument
        const popped = draftPastRef.current[draftPastRef.current.length - 1]
        const nextPast = draftPastRef.current.slice(0, -1)
        const nextFuture = [...draftFutureRef.current, popped]
        draftPastRef.current = nextPast
        draftFutureRef.current = nextFuture
        setDraftPast(nextPast)
        setDraftFuture(nextFuture)
        revealHistoryEdit()
        onTouch()
        if (doc) {
          applyDraftToStaticDom(doc, baseIndexRef.current, nextPast, draftCacheRef.current)
        }
        measure()
        return
      }
      if (redo && draftFutureRef.current.length > 0) {
        const doc = iframeRef.current?.contentDocument
        const popped = draftFutureRef.current[draftFutureRef.current.length - 1]
        const nextFuture = draftFutureRef.current.slice(0, -1)
        const nextPast = [...draftPastRef.current, popped]
        draftPastRef.current = nextPast
        draftFutureRef.current = nextFuture
        setDraftPast(nextPast)
        setDraftFuture(nextFuture)
        revealHistoryEdit()
        onTouch()
        if (doc) {
          applyDraftToStaticDom(doc, baseIndexRef.current, nextPast, draftCacheRef.current)
        }
        measure()
        return
      }
      try {
        if (draftFutureRef.current.length) flushDraftRef.current(false)
        const range = step(redo)
        if (!range) return
        bump()
        openFile(range.path)
        refresh()
        requestAnimationFrame(() => highlight(range.start, range.end))
      } catch (err) {
        onNotice((err as Error).message)
      }
    },
    [
      bump,
      cancelPreview,
      highlight,
      measure,
      onNotice,
      onTouch,
      openFile,
      project,
      refresh,
      revealHistoryEdit,
      step
    ]
  )

  const structureOpRef = useRef<(action: 'duplicate' | 'delete' | 'up' | 'down') => void>(() => {})

  const nudgeSelectedRef = useRef<(dx: number, dy: number) => void>(() => {})
  const selectAllRef = useRef<() => void>(() => {})

  const shortcut = useCallback(
    (e: KeyboardEvent) => {
      if (modeRef.current === 'design' || e.isComposing || document.querySelector('dialog[open]'))
        return
      const targetEl = e.target as HTMLElement | null
      const inInlineEdit =
        Boolean(targetEl?.closest?.('[data-fl-editing="true"]')) ||
        (Boolean(targetEl?.isContentEditable) && !targetEl?.closest?.('.cm-editor'))
      const inEditable =
        inInlineEdit || Boolean(targetEl?.closest?.('input,textarea,select,.cm-editor'))
      const key = e.key.toLowerCase()

      // Figma-style canvas structural shortcuts when canvas is active and not typing.
      if (!inEditable && canvasRef.current && inspectingRef.current && !liveBridge) {
        if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && key === 'a') {
          e.preventDefault()
          e.stopPropagation()
          selectAllRef.current()
          return
        }
        if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && key === 'd') {
          e.preventDefault()
          e.stopPropagation()
          structureOpRef.current('duplicate')
          return
        }
        if (
          e.altKey &&
          !e.metaKey &&
          !e.ctrlKey &&
          (e.key === 'ArrowUp' || e.key === 'ArrowDown')
        ) {
          e.preventDefault()
          e.stopPropagation()
          structureOpRef.current(e.key === 'ArrowUp' ? 'up' : 'down')
          return
        }
        if (
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !targetEl?.closest?.('[role="tree"],[role="treeitem"],[role="menu"],[role="listbox"]') &&
          (e.key === 'ArrowUp' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowRight')
        ) {
          e.preventDefault()
          e.stopPropagation()
          const stepPx = e.shiftKey ? 10 : 1
          const dx = e.key === 'ArrowLeft' ? -stepPx : e.key === 'ArrowRight' ? stepPx : 0
          const dy = e.key === 'ArrowUp' ? -stepPx : e.key === 'ArrowDown' ? stepPx : 0
          nudgeSelectedRef.current(dx, dy)
          return
        }
        if (
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          (e.key === 'Delete' || e.key === 'Backspace')
        ) {
          e.preventDefault()
          e.stopPropagation()
          structureOpRef.current('delete')
          return
        }
      }

      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      if (key === 'f' && e.shiftKey && canvasRef.current && !targetEl?.closest?.('.cm-editor')) {
        e.preventDefault()
        showFiles('layers')
        if (narrowRef.current?.matches) setRight(false)
        requestAnimationFrame(() => layerListRef.current?.find())
      } else if (key === 's') {
        e.preventDefault()
        if (visualRef.current) {
          if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
          onExport()
        } else saveFile()
      } else if (
        (key === 'z' || key === 'y') &&
        !targetEl?.closest?.('input,textarea,select') &&
        !inInlineEdit
      ) {
        e.preventDefault()
        e.stopPropagation()
        history(e.shiftKey || key === 'y')
      }
    },
    [history, liveBridge, onExport, saveFile, showFiles]
  )

  shortcutRef.current = shortcut

  useEffect(() => {
    window.addEventListener('keydown', shortcut, true)
    const onAltDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(true)
    }
    const onAltUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(false)
    }
    const onBlur = () => setAltHeld(false)
    window.addEventListener('keydown', onAltDown)
    window.addEventListener('keyup', onAltUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', shortcut, true)
      window.removeEventListener('keydown', onAltDown)
      window.removeEventListener('keyup', onAltUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [shortcut])

  useImperativeHandle(
    ref,
    () => ({
      run() {
        flushDraft(true)
        if (app && (!compiledRef.current || problemRef.current || buildingRef.current)) {
          onNotice('请先启用 ' + framework + ' 预览')
          return
        }
        if (!app && dirtyWhileHiddenRef.current) {
          dirtyWhileHiddenRef.current = false
          refresh()
        }
        setRunning(true)
      },
      compare() {
        flushDraft(true)
        if (app && (!compiledRef.current || buildingRef.current || problemRef.current)) {
          onNotice('请先启用 ' + framework + ' 预览')
          return
        }
        if (!app && dirtyWhileHiddenRef.current) {
          dirtyWhileHiddenRef.current = false
          refresh()
        }
        onCompare(frameRef.current.srcdoc)
      },
      showFiles,
      openChanges() {
        flushDraft(true)
        setExcludedEdits(new Set())
        setSummary(visualRef.current)
        setChangesOpen(true)
      },
      syncDraft(current) {
        if (current === project) syncDraft()
      },
      prepareSplit() {
        try {
          const [primary] = syncDraft()
          if (primary) {
            openFile(primary.path)
            if (primary.highlightRange)
              highlight(primary.highlightRange.from, primary.highlightRange.to)
          }
        } catch (err) {
          onNotice((err as Error).message)
        }
      },
      flushDraft
    }),
    [
      app,
      flushDraft,
      framework,
      highlight,
      onCompare,
      onNotice,
      openFile,
      project,
      refresh,
      showFiles,
      syncDraft
    ]
  )

  function loaded() {
    const doc = iframeRef.current?.contentDocument
    if (!doc || doc.URL !== 'about:srcdoc') return
    readyRef.current = true
    setReady(true)
    doc.defaultView?.scrollTo(scrollPositionRef.current.x, scrollPositionRef.current.y)
    for (const { id, x, y } of nestedScrollRef.current) node(id)?.scrollTo(x, y)
    nestedScrollRef.current = []
    doc.addEventListener('keydown', (e) => shortcutRef.current(e), true)
    doc.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Alt') setAltHeld(true)
      },
      true
    )
    doc.addEventListener(
      'keyup',
      (e) => {
        if (e.key === 'Alt') setAltHeld(false)
      },
      true
    )
    doc.addEventListener('keydown', (e) => spaceKeyRef.current(e, true), true)
    doc.addEventListener('keyup', (e) => spaceKeyRef.current(e, false), true)
    doc.addEventListener('wheel', (e) => wheelZoomRef.current(e), { passive: false })
    doc.addEventListener('scroll', measure, true)
    doc.addEventListener('load', measure, true)
    doc.addEventListener('transitionend', measure, true)
    attach(doc)
    measure()
    void doc.fonts.ready.then(measure)
  }

  function changeStyle(name: Property, value: string, scope: Scope) {
    const curLayer = layerRef.current
    const curFields = fieldsRef.current
    const doc = iframeRef.current?.contentDocument
    if (
      !curLayer ||
      !curFields ||
      !doc ||
      !readyRef.current ||
      buildingRef.current ||
      problemRef.current
    )
      return

    if (selectedIdsRef.current.size > 1) {
      let applied = 0
      let skipped = 0
      for (const id of selectedIdsRef.current) {
        const targetRow = baseIndexRef.current.elements.get(id)
        if (!targetRow) continue
        const targetLayer = targetRow.layer
        if (scope === 'isolate' && (targetLayer.instances ?? 1) > 1) {
          skipped++
          continue
        }
        const targetFields = readUntouchedStyles(
          doc,
          id,
          frameRef.current.styles,
          draftBaseRef.current ?? project,
          draftCacheRef.current
        )
        if (!targetFields) {
          skipped++
          continue
        }
        try {
          const baseField = targetFields[name]
          stylePatch(draftBaseRef.current ?? project, targetLayer, name, value, baseField, scope)
          pushDraftAction({
            kind: 'style',
            layerId: id,
            templateId: templateKey(targetLayer),
            scope,
            edits: [{ prop: name, value, field: baseField }],
            label: propertyLabel(name)
          })
          applied++
        } catch {
          skipped++
        }
      }
      if (skipped > 0 && applied > 0) {
        onNotice(
          t(
            `已更新 ${applied} 个图层，跳过 ${skipped} 个受限图层`,
            `Updated ${applied} layers; skipped ${skipped} restricted`
          )
        )
      } else if (applied === 0 && skipped > 0) {
        onNotice(t('所选图层均无法直接写入该属性', 'None of the selected layers accept this edit'))
      }
      return
    }

    if (scope === 'isolate' && (curLayer.instances ?? 1) > 1) {
      onNotice('无法单独隔离共享模板中的单个实例，已停止写入。请通过 props 或独立样式区分。')
      return
    }
    const origInline = draftCacheRef.current.origStyles.has(curLayer.id)
      ? (draftCacheRef.current.origStyles.get(curLayer.id) ?? '')
      : (currentNode()?.getAttribute('style') ?? '')
    const boundProp = new RegExp(`(?:^|;)\\s*${name}\\s*:`, 'i').test(origInline)
    const baseLayer = baseIndexRef.current.elements.get(curLayer.id)?.layer ?? curLayer
    const baseFields =
      readUntouchedStyles(
        doc,
        curLayer.id,
        frameRef.current.styles,
        project,
        draftCacheRef.current
      ) ?? curFields
    const baseField = baseFields[name]
    if (curLayer.bound && boundProp) {
      pushDraftAction({
        kind: 'style',
        layerId: curLayer.id,
        templateId: templateKey(baseLayer),
        scope,
        edits: [{ prop: name, value, field: baseField }],
        label: propertyLabel(name)
      })
      onNotice(
        t(
          '此属性由动态样式控制：画布已保留视觉效果，写回时将自动转为设计意图说明以保护编译',
          'Controlled by dynamic style: previewed on canvas and converted to design intent on writeback'
        )
      )
      return
    }
    try {
      // Dry-run validate against baseline source offsets so errors surface immediately
      stylePatch(draftBaseRef.current ?? project, baseLayer, name, value, baseField, scope)
      pushDraftAction({
        kind: 'style',
        layerId: curLayer.id,
        templateId: templateKey(baseLayer),
        scope,
        edits: [{ prop: name, value, field: baseField }],
        label: propertyLabel(name)
      })
    } catch (e) {
      const msg = (e as Error).message
      if (scope !== 'rule' && scope !== 'isolate' && /动态/.test(msg)) {
        pushDraftAction({
          kind: 'style',
          layerId: curLayer.id,
          templateId: templateKey(baseLayer),
          scope,
          edits: [{ prop: name, value, field: baseField }],
          label: propertyLabel(name)
        })
        onNotice(
          msg +
            t(
              '（画布已保留视觉预览，写回时将自动转为设计意图说明）',
              ' (previewed on canvas; safely deferred on writeback)'
            )
        )
        return
      }
      onNotice(msg)
    }
  }

  function changeText(value: string, explicitItem?: Layer): boolean {
    const rawItem = explicitItem ?? layerRef.current
    if (!rawItem || !readyRef.current || buildingRef.current || problemRef.current) return false
    const baseLayer = baseIndexRef.current.elements.get(rawItem.id)?.layer ?? rawItem
    if (!baseLayer.text) return false
    const currentVal = overlayDraftText(baseLayer, draftPastRef.current) ?? baseLayer.text.value
    if (value === currentVal) return false
    if (activeScopeRef.current === 'isolate' && (baseLayer.instances ?? 1) > 1) {
      onNotice('无法单独隔离共享模板中的单个实例，已停止写入。请通过 props 或条件逻辑区分。')
      return false
    }
    pushDraftAction({
      kind: 'text',
      layerId: baseLayer.id,
      templateId: templateKey(baseLayer),
      value
    })
    return true
  }
  changeTextRef.current = changeText

  function locate(name?: Property) {
    flushDraft(true)
    if (visual) onMode('split')
    const item = layerRef.current
    if (!item) return
    const field = name ? fieldsRef.current?.[name] : undefined
    const rule = field?.block
    if (!rule || rule.inline !== undefined) {
      select(item)
      return
    }
    openFile(rule.path)
    requestAnimationFrame(() =>
      highlight(
        field.entry?.start ?? rule.start,
        field.entry?.end ?? rule.start + rule.selector.length
      )
    )
  }

  const topLevelSelectedLayers = useCallback(
    (fallbackItem?: Layer): Layer[] => {
      const ids = selectedIdsRef.current
      if (ids.size <= 1 || (fallbackItem && !ids.has(fallbackItem.id))) {
        return fallbackItem ? [fallbackItem] : layerRef.current ? [layerRef.current] : []
      }
      const list: Layer[] = []
      for (const id of ids) {
        const row = index.elements.get(id)
        if (!row) continue
        let hasSelectedAncestor = false
        for (let p = row.parent; p; p = p.parent) {
          if (ids.has(p.id)) {
            hasSelectedAncestor = true
            break
          }
        }
        if (!hasSelectedAncestor) list.push(row.layer)
      }
      return list
    },
    [index.elements]
  )

  selectAllRef.current = () => {
    const curRow = index.elements.get(selectionRef.current)
    const parentId = curRow?.parent?.id
    const hits: string[] = []
    for (const row of index.elements.values()) {
      if (parentId) {
        if (row.parent?.id === parentId) hits.push(row.id)
      } else if (row.depth === 1) {
        hits.push(row.id)
      }
    }
    if (!hits.length) {
      for (const row of index.elements.values()) {
        if (row.depth === 0) hits.push(row.id)
      }
    }
    if (hits.length) selectMany(hits)
  }

  nudgeSelectedRef.current = (dx, dy) => {
    if (!readyRef.current || buildingRef.current || problemRef.current) return
    const doc = iframeRef.current?.contentDocument
    if (!doc?.defaultView) return
    const targets = topLevelSelectedLayers()
    if (!targets.length) return
    for (const item of targets) {
      if (activeScopeRef.current === 'isolate' && (item.instances ?? 1) > 1) {
        onNotice('无法单独隔离共享模板中的单个实例，已停止写入。')
        continue
      }
      const el = node(item.id)
      if (!el) continue
      const cs = doc.defaultView.getComputedStyle(el)
      const basePos = cs.position || 'static'
      const baseLeft = basePos === 'static' ? 0 : parseFloat(cs.left) || 0
      const baseTop = basePos === 'static' ? 0 : parseFloat(cs.top) || 0
      const baseFields = readUntouchedStyles(
        doc,
        item.id,
        frameRef.current.styles,
        draftBaseRef.current ?? project,
        draftCacheRef.current
      )
      if (!baseFields) continue
      const rawPairs: [Property, string][] = []
      if (basePos === 'static') rawPairs.push(['position', 'relative'])
      if (dx !== 0) rawPairs.push(['left', Math.round(baseLeft + dx) + 'px'])
      if (dy !== 0) rawPairs.push(['top', Math.round(baseTop + dy) + 'px'])
      if (!rawPairs.length) continue
      const baseLayer = baseIndexRef.current.elements.get(item.id)?.layer ?? item
      try {
        const edits: DraftStyleEdit[] = rawPairs.map(([prop, val]) => {
          const field = baseFields[prop]
          stylePatch(
            draftBaseRef.current ?? project,
            baseLayer,
            prop,
            val,
            field,
            activeScopeRef.current
          )
          return { prop, value: val, field }
        })
        pushDraftAction({
          kind: 'style',
          layerId: item.id,
          templateId: templateKey(baseLayer),
          scope: activeScopeRef.current,
          edits,
          label: '位置'
        })
      } catch (err) {
        onNotice((err as Error).message)
      }
    }
  }

  moveDragRef.current = (phase, item, dx, dy) => {
    if (phase === 'start') {
      if (!readyRef.current || buildingRef.current || problemRef.current) return
      const doc = iframeRef.current?.contentDocument
      if (!doc?.defaultView) return
      const targets = topLevelSelectedLayers(item)
      const items: NonNullable<typeof moveStateRef.current>['items'] = []
      for (const target of targets) {
        if (activeScopeRef.current === 'isolate' && (target.instances ?? 1) > 1) {
          onNotice('无法单独隔离共享模板中的单个实例，已停止写入。')
          return
        }
        const el = node(target.id)
        if (!el) continue
        const cs = doc.defaultView.getComputedStyle(el)
        const basePos = cs.position || 'static'
        const baseLeft = basePos === 'static' ? 0 : parseFloat(cs.left) || 0
        const baseTop = basePos === 'static' ? 0 : parseFloat(cs.top) || 0
        const hadStaticLeft = basePos === 'static' && cs.left !== 'auto' && cs.left !== '0px'
        const hadStaticTop = basePos === 'static' && cs.top !== 'auto' && cs.top !== '0px'
        const baseTransform = cs.transform && cs.transform !== 'none' ? cs.transform : ''
        items.push({
          layer: target,
          el,
          origTransform: el.style.transform,
          origWillChange: el.style.willChange,
          baseTransform,
          basePos,
          baseLeft,
          baseTop,
          hadStaticLeft,
          hadStaticTop
        })
        el.style.willChange = 'transform'
      }
      if (!items.length) return
      moveStateRef.current = { items }
      setDragDelta({ dx: 0, dy: 0 })
      return
    }
    const st = moveStateRef.current
    if (!st) return
    if (phase === 'cancel') {
      moveStateRef.current = undefined
      for (const it of st.items) {
        it.el.style.transform = it.origTransform
        it.el.style.willChange = it.origWillChange
      }
      if (markElRef.current) markElRef.current.style.transform = ''
      if (groupMarkElRef.current) groupMarkElRef.current.style.transform = ''
      setDragDelta(null)
      measure()
      return
    }
    if (phase === 'move') {
      const t = `translate3d(${dx}px, ${dy}px, 0)`
      for (const it of st.items) {
        it.el.style.transform = it.baseTransform ? `${t} ${it.baseTransform}` : t
      }
      const z = zoomRef.current
      if (markElRef.current) {
        markElRef.current.style.transform = `translate3d(${dx * z}px, ${dy * z}px, 0)`
      }
      if (groupMarkElRef.current) {
        groupMarkElRef.current.style.transform = `translate3d(${dx * z}px, ${dy * z}px, 0)`
      }
      if (sizeBadgeRef.current) {
        sizeBadgeRef.current.textContent = `${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy}`
      }
      return
    }
    // phase === 'end'
    moveStateRef.current = undefined
    for (const it of st.items) {
      it.el.style.transform = it.origTransform
      it.el.style.willChange = it.origWillChange
    }
    if (markElRef.current) markElRef.current.style.transform = ''
    if (groupMarkElRef.current) groupMarkElRef.current.style.transform = ''
    setDragDelta(null)
    if (dx === 0 && dy === 0) {
      measure()
      return
    }
    const doc = iframeRef.current?.contentDocument
    if (!doc?.defaultView) {
      measure()
      return
    }
    for (const it of st.items) {
      const baseFields = readUntouchedStyles(
        doc,
        it.layer.id,
        frameRef.current.styles,
        draftBaseRef.current ?? project,
        draftCacheRef.current
      )
      if (!baseFields) continue
      const rawPairs: [Property, string][] = []
      if (it.basePos === 'static') rawPairs.push(['position', 'relative'])
      const nextLeft = Math.round(it.baseLeft + dx)
      const nextTop = Math.round(it.baseTop + dy)
      if (dx !== 0 || it.hadStaticLeft) rawPairs.push(['left', nextLeft + 'px'])
      if (dy !== 0 || it.hadStaticTop) rawPairs.push(['top', nextTop + 'px'])
      if (!rawPairs.length) continue
      const baseLayer = baseIndexRef.current.elements.get(it.layer.id)?.layer ?? it.layer
      try {
        const edits: DraftStyleEdit[] = rawPairs.map(([prop, val]) => {
          const field = baseFields[prop]
          stylePatch(
            draftBaseRef.current ?? project,
            baseLayer,
            prop,
            val,
            field,
            activeScopeRef.current
          )
          return { prop, value: val, field }
        })
        pushDraftAction({
          kind: 'style',
          layerId: it.layer.id,
          templateId: templateKey(baseLayer),
          scope: activeScopeRef.current,
          edits,
          label: '位置'
        })
      } catch (err) {
        onNotice((err as Error).message)
      }
    }
    measure()
  }

  function startResize(axis: 'e' | 's' | 'se', e: PointerEvent<HTMLSpanElement>) {
    if (!boundsRef.current || !readyRef.current || buildingRef.current || problemRef.current) return
    if (activeScopeRef.current === 'isolate' && (layerRef.current?.instances ?? 1) > 1) {
      onNotice('无法单独隔离共享模板中的单个实例，已停止写入。')
      return
    }
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    resizeStateRef.current = {
      axis,
      startX: e.clientX,
      startY: e.clientY,
      startW: boundsRef.current.width,
      startH: boundsRef.current.height
    }
  }

  function moveResize(e: PointerEvent<HTMLSpanElement>) {
    const st = resizeStateRef.current
    if (!st) return
    const dx = (e.clientX - st.startX) / zoomRef.current
    const dy = (e.clientY - st.startY) / zoomRef.current
    if (st.axis === 'e' || st.axis === 'se') st.nextW = Math.max(8, Math.round(st.startW + dx))
    if (st.axis === 's' || st.axis === 'se') st.nextH = Math.max(8, Math.round(st.startH + dy))
    if (!resizeRafRef.current) {
      resizeRafRef.current = requestAnimationFrame(() => {
        resizeRafRef.current = 0
        const cur = resizeStateRef.current
        if (!cur || !currentNode()) return
        if (cur.nextW !== undefined) previewStyle('width', cur.nextW + 'px')
        if (cur.nextH !== undefined) previewStyle('height', cur.nextH + 'px')
      })
    }
  }

  function endResize() {
    if (resizeRafRef.current) {
      cancelAnimationFrame(resizeRafRef.current)
      resizeRafRef.current = 0
    }
    const st = resizeStateRef.current
    if (!st) return
    const { nextW, nextH } = st
    resizeStateRef.current = undefined
    cancelPreview()
    const curLayer = layerRef.current
    const curFields = fieldsRef.current
    if (!curLayer || !curFields) return
    const edits: [Property, string][] = []
    if (nextW !== undefined && nextW !== Math.round(boundsRef.current?.width ?? 0))
      edits.push(['width', nextW + 'px'])
    if (nextH !== undefined && nextH !== Math.round(boundsRef.current?.height ?? 0))
      edits.push(['height', nextH + 'px'])
    if (!edits.length) return
    if (edits.length === 1) {
      changeStyle(edits[0][0], edits[0][1], activeScopeRef.current)
      return
    }
    try {
      const doc = iframeRef.current?.contentDocument
      if (!doc) return
      const baseLayer = baseIndexRef.current.elements.get(curLayer.id)?.layer ?? curLayer
      const baseFields =
        readUntouchedStyles(
          doc,
          curLayer.id,
          frameRef.current.styles,
          draftBaseRef.current ?? project,
          draftCacheRef.current
        ) ?? curFields
      const draftEdits: DraftStyleEdit[] = edits.map(([prop, val]) => {
        const field = baseFields[prop]
        stylePatch(
          draftBaseRef.current ?? project,
          baseLayer,
          prop,
          val,
          field,
          activeScopeRef.current
        )
        return { prop, value: val, field }
      })
      pushDraftAction({
        kind: 'style',
        layerId: curLayer.id,
        templateId: templateKey(baseLayer),
        scope: activeScopeRef.current,
        edits: draftEdits,
        label: '尺寸'
      })
    } catch (err) {
      onNotice((err as Error).message)
    }
  }

  function preset(w: number, h: number) {
    project.width = w
    project.height = h
    setManualZoom(null)
    setAutoFit(true)
    bump()
  }

  function dimension(el: HTMLInputElement, key: 'width' | 'height') {
    project[key] = Math.max(100, Math.min(3840, Math.round(el.valueAsNumber || project[key])))
    el.value = String(project[key])
    bump()
  }

  function adjust(value: number) {
    setFraction(Math.min(0.8, Math.max(0.2, value)))
  }

  function grab(e: PointerEvent<HTMLDivElement>) {
    setDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function drag(e: PointerEvent<HTMLDivElement>) {
    if (!dragging || !centerRef.current) return
    const r = centerRef.current.getBoundingClientRect()
    adjust(vertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width)
  }

  function editCode(text: string) {
    if (draftBaseRef.current) flushDraftRef.current(false, false)
    write(active, text)
    window.clearTimeout(debounceRef.current)
    if (!canvasRef.current) {
      dirtyWhileHiddenRef.current = true
      return
    }
    debounceRef.current = window.setTimeout(refresh, 160)
  }

  function structureOp(action: 'duplicate' | 'delete' | 'up' | 'down') {
    if (action === 'delete' && selectedIdsRef.current.size > 1) {
      const targets = topLevelSelectedLayers().filter((l) => canEditStructure(l))
      if (!targets.length) return
      let updates: ReturnType<typeof syncDraft>
      try {
        updates = syncDraft()
      } catch (err) {
        onNotice((err as Error).message)
        return
      }
      const updateMap = new Map(updates.map((u) => [u.path, u]))
      const byFile = new Map<string, Layer[]>()
      for (const l of targets) {
        const p = l.path ?? project.entry
        const list = byFile.get(p) ?? []
        list.push(l)
        byFile.set(p, list)
      }
      flushDraft(false)
      if (draftBaseRef.current) return
      const editsToWrite: { file: Project['sources'][number]; next: string; count: number }[] = []
      for (const [path, list] of byFile) {
        const file = project.sources.find((f) => f.path === path)
        if (!file) continue
        const u = updateMap.get(path)
        const mapped = list
          .map((item) =>
            u ? { ...item, from: u.mapOffset(item.from), to: u.mapOffset(item.to) } : item
          )
          .sort((a, b) => b.from - a.from)
        let text = file.text
        let deleted = 0
        for (const item of mapped) {
          const nextText = deleteElement(text, item, path)
          if (nextText && nextText !== text && verifyFileSyntax(path, nextText).ok) {
            text = nextText
            deleted++
          }
        }
        if (deleted > 0 && text !== file.text) {
          editsToWrite.push({ file, next: text, count: deleted })
        }
      }
      if (!editsToWrite.length) {
        onNotice('当前选中的元素结构较复杂，暂无法批量删除')
        return
      }
      const batchId = editsToWrite.length > 1 ? ++batchSeqRef.current : undefined
      for (const item of editsToWrite) {
        write(
          item.file,
          item.next,
          { target: `${item.count} 个图层`, label: '删除元素', before: '', after: '已移除' },
          batchId
        )
      }
      clearSelection()
      openFile(editsToWrite[0].file.path)
      refresh()
      return
    }
    const selected = layerRef.current
    if (!selected || !canEditStructure(selected)) return
    const targetPath = selected.path ?? project.entry
    let update: ReturnType<typeof compileDraftActions>[number] | undefined
    try {
      update = syncDraft().find((u) => u.path === targetPath)
    } catch (err) {
      onNotice((err as Error).message)
      return
    }
    const remap = (item: Layer) =>
      update ? { ...item, from: update.mapOffset(item.from), to: update.mapOffset(item.to) } : item
    const cur = remap(selected)
    const file = project.sources.find((f) => f.path === targetPath)
    if (!file) return
    let next: string | undefined
    let label = ''
    let before = ''
    let after = ''
    if (action === 'duplicate') {
      if (!canDuplicateElement(file.text, cur, targetPath)) {
        onNotice(
          t(
            '此处只能返回一个节点，请先添加容器或 Fragment（<>...</>）后再复制',
            'Cannot duplicate a root JSX expression; wrap it in a container or Fragment (<>...</>) first'
          )
        )
        return
      }
      next = duplicateElement(file.text, cur, targetPath)
      label = '复制元素'
      before = '<' + cur.tag + '>'
      after = '×2'
    } else if (action === 'delete') {
      next = deleteElement(file.text, cur, targetPath)
      label = '删除元素'
      before = '<' + cur.tag + '>'
      after = '已移除'
    } else {
      const sibling = action === 'up' ? prevSibling : nextSibling
      if (!sibling) return
      next = swapSiblingElements(file.text, cur, remap(sibling))
      label = action === 'up' ? '上移元素' : '下移元素'
      before = '<' + cur.tag + '>'
      after = action === 'up' ? '前移 1 位' : '后移 1 位'
    }
    if (!next || next === file.text) {
      onNotice('当前元素结构较复杂，暂无法安全修改，请在源码中调整')
      return
    }
    const syntaxCheck = verifyFileSyntax(targetPath, next)
    if (!syntaxCheck.ok) {
      setDeferredIntents((prev) => [
        ...prev,
        {
          id: `${targetPath}:${cur.line}:${label}`,
          path: targetPath,
          line: cur.line,
          target: layerTitle(cur),
          tag: cur.tag,
          label,
          before,
          after,
          reason: '预编译语法安检拦截，已自动转为设计说明以保护编译'
        }
      ])
      onNotice(
        t(
          '该节点受复杂语法表达式约束，为防止破坏编译已自动转为「设计意图说明」',
          'Protected by compile gate: recorded as a Design Intent instead of breaking build'
        )
      )
      return
    }
    flushDraft(false)
    if (draftBaseRef.current) return
    write(file, next, { target: layerTitle(cur), label, before, after })
    openFile(file.path)
    refresh()
  }
  structureOpRef.current = structureOp

  function createFile() {
    const name = window
      .prompt(
        project.vue
          ? '新建 Vue、JS、TS、JSON 或 CSS 文件'
          : project.react
            ? '新建 React TSX/JSX、JS、TS、JSON 或 CSS 文件'
            : '新建 HTML 或 CSS 文件，如 styles/theme.css',
        project.vue
          ? 'src/components/NewCard.vue'
          : project.react
            ? 'src/components/NewCard.tsx'
            : 'new.css'
      )
      ?.trim()
    if (!name) return
    if (
      !/^[\p{L}\d_. -]+(?:\/[\p{L}\d_. -]+)*$/iu.test(name) ||
      !(app ? /\.(vue|[cm]?[jt]sx?|json|css|html?)$/i : /\.(css|html?)$/i).test(name) ||
      name.split('/').some((n) => ['.', '..', '__proto__'].includes(n)) ||
      project.sources.some((f) => f.path === name)
    ) {
      onNotice(app ? '请填写有效且不重复的源码文件名' : '请填写不重复的 HTML 或 CSS 文件名')
      return
    }
    const file = source(name, '', true)
    file.text = isVue(name)
      ? '<template>\n  <section>New component</section>\n</template>\n\n<style scoped>\nsection { padding: 16px; }\n</style>\n'
      : isReact(name)
        ? 'export default function NewCard() {\n  return <section>New component</section>\n}\n'
        : /\.json$/.test(name)
          ? '{}'
          : isHtml(name)
            ? '<!doctype html>\n<html>\n<body>\n  <h1>Hello</h1>\n</body>\n</html>\n'
            : '/* ' + name + ' */\n'
    setFolders(new Set())
    flushDraft(false, false)
    project.sources.push(file)
    openFile(name)
    refresh()
  }

  function addLink() {
    flushDraft(false, false)
    const page = project.sources.find((f) => f.path === project.entry)!
    const path =
      '../'.repeat(project.entry.split('/').length - 1) +
      active.path.split('/').map(encodeURIComponent).join('/')
    const link = '<link rel="stylesheet" href="' + path + '">'
    write(
      page,
      /<\/head\s*>/i.test(page.text)
        ? page.text.replace(/<\/head\s*>/i, (m) => '  ' + link + '\n' + m)
        : link + '\n' + page.text
    )
    refresh()
  }

  async function loadDependencies(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > 20 * 1024 * 1024) throw Error()
      const data = JSON.parse(await file.text())
      if (data.format !== 'frameleaf-deps-v1') throw Error()
      const packages = new Map<string, { js: string; css: string }>(Object.entries(data.modules))
      if (
        !packages.size ||
        [...packages.values()].some((d) => typeof d.js !== 'string' || typeof d.css !== 'string')
      )
        throw Error()
      if (
        !window.confirm(
          '预览将运行以下依赖的代码。请仅加载可信的本地打包结果。\n' +
            [...packages.keys()].join('、')
        )
      )
        return
      flushDraft(false, false)
      depsRef.current = packages
      setDeps(packages)
      refresh()
    } catch {
      onNotice('请选择由 npm run vue:deps 生成的依赖文件，最大 20 MB')
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      onNotice(t('已复制', 'Copied to clipboard'))
    } catch {
      onNotice(t('剪贴板不可用', 'Clipboard unavailable'))
    }
  }

  function resetActive() {
    if (confirm('恢复当前文件到打开时的内容？此操作可撤销。')) {
      flushDraft(false, false)
      write(active, active.original)
      refresh()
    }
  }

  function closeTab(path: string) {
    if (opened.size === 1) return
    const next = new Set(opened)
    next.delete(path)
    setOpened(next)
    if (path === project.active) openFile([...next].at(-1)!)
  }

  function toggleFolder(path: string) {
    setFolders((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  function showChanges() {
    flushDraft(true)
    setExcludedEdits(new Set())
    setSummary(visual)
    setChangesOpen(true)
  }

  function showFile(path: string) {
    flushDraft(true)
    if (visual) onMode('split')
    openFile(path)
    setChangesOpen(false)
  }

  function toggleEdit(idx: number) {
    const targetBatch = past[idx]?.batch
    setExcludedEdits((prev) => {
      const next = new Set(prev)
      const willExclude = !next.has(idx)
      if (targetBatch) {
        past.forEach((e, i) => {
          if (e.batch === targetBatch) {
            if (willExclude) next.add(i)
            else next.delete(i)
          }
        })
      } else {
        if (willExclude) next.add(idx)
        else next.delete(idx)
      }
      return next
    })
  }

  const selective = changesOpen
    ? buildSelectiveTexts(project, past, excludedEdits)
    : { texts: new Map<string, string>(), conflicts: [] }

  function exportPatch() {
    if (selective.conflicts.length) {
      onNotice(selective.conflicts[0])
      return
    }
    const patch = createUnifiedPatch(project, selective.texts)
    if (!patch.trim()) {
      onNotice('请至少保留一项有效修改后再导出补丁')
      return
    }
    download('frameleaf-changes.patch', strToU8(patch))
  }

  function copySummary() {
    void copy(createDeliverySummary(project, past, excludedEdits, locale))
  }

  // Rebuild previews from active edits, so undo, redo, selective delivery and apply all
  // remove stale overrides. Send only rule declarations, never the project's stylesheet.
  const activeRules = useMemo(() => {
    const rules = new Map<string, BridgeRulePreview>()
    if (liveBridge) {
      const paths = new Set(project.sources.filter((f) => f.original !== f.text).map((f) => f.path))
      past.forEach((edit, i) => {
        const rule = edit.note?.bridgeRule
        if (!rule || !paths.has(edit.path) || (changesOpen && excludedEdits.has(i))) return
        rules.set(rule.selector + ':' + rule.prop, rule)
      })
    }
    return [...rules.values()]
  }, [liveBridge, localTick, changesOpen, excludedEdits, past, project])
  const sendRules = useCallback(
    (extra?: BridgeRulePreview) => {
      if (!bridge?.targetUrl) return
      const rules = extra ? [...activeRules, extra] : activeRules
      bridgeFrameRef.current?.contentWindow?.postMessage(
        { flBridge: true, type: 'previewRules', rules },
        new URL(bridge.url).origin
      )
    },
    [bridge, activeRules]
  )
  useEffect(() => {
    sendRules()
  }, [sendRules])
  const impact = [...new Set(activeRules.map((r) => r.selector))].map((selector) => {
    const count = ruleCounts[selector]
    return typeof count === 'number'
      ? t(
          `${selector} 在当前页面匹配 ${count} 个元素，写回会修改整条规则。`,
          `${selector} matches ${count} elements on this page. Applying changes updates the shared rule.`
        )
      : t(
          `${selector} 将修改共享规则，可能影响多个元素。`,
          `${selector} is a shared rule and may affect multiple elements.`
        )
  })

  useEffect(() => {
    if (!liveBridge || !bridge) return
    const expectedOrigin = new URL(bridge.url).origin
    const onMsg = (e: MessageEvent) => {
      if (
        e.origin !== expectedOrigin ||
        e.source !== bridgeFrameRef.current?.contentWindow ||
        !e.data?.flBridge
      )
        return
      if (typeof e.data.route === 'string') setRoute(e.data.route)
      if (e.data.type === 'ruleCounts' && e.data.counts) {
        setRuleCounts(e.data.counts)
      } else if (e.data.type === 'ready') {
        setRuleCounts({})
        sendRules()
        bridgeFrameRef.current?.contentWindow?.postMessage(
          { flBridge: true, type: 'mode', mode: inspectingRef.current ? 'pick' : 'interact' },
          expectedOrigin
        )
      } else if (e.data.type === 'tree' && Array.isArray(e.data.nodes)) {
        setBridgeTree(e.data.nodes as BridgeTreeNode[])
        if (typeof e.data.selectedId === 'string') setBridgeSelectedId(e.data.selectedId)
      } else if (e.data.type === 'picked' && e.data.element) {
        const el = e.data.element as BridgePickedElement
        const nextId = typeof e.data.selectedId === 'string' ? e.data.selectedId : ''
        const staged = bridgeStagedClassRef.current
        if (
          staged &&
          (staged.base !== el.className ||
            (nextId && staged.selectedId && nextId !== staged.selectedId))
        ) {
          bridgeStagedClassRef.current = null
        }
        setBridgePicked(el)
        if (nextId) setBridgeSelectedId(nextId)
        const classes = el.className.split(/\s+/).filter((c) => c.length > 2)
        const matched =
          matchBridgeComponentFile(project.sources, el.component, el.sourceFile) ||
          (el.text &&
            el.text.length >= 2 &&
            project.sources.find(
              (f) => /\.(tsx|jsx|vue|html?)$/i.test(f.path) && f.text.includes(el.text)
            )) ||
          (classes[0] &&
            project.sources.find(
              (f) => /\.(css|tsx|jsx|vue|html?)$/i.test(f.path) && f.text.includes(classes[0])
            ))
        if (matched) {
          setBridgeMatchedFile(matched.path)
          project.active = matched.path
          setOpened((prev) => new Set(prev).add(matched.path))
        }
        // Sync picked element to local bridge `/selection` so `npx frameleaf --mcp` stays live.
        void fetch(bridge.url + '/selection', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Frameleaf-Token': bridge.token
          },
          body: JSON.stringify({
            route: typeof e.data.route === 'string' ? e.data.route : routeRef.current,
            element: {
              ...el,
              sourceFile: (matched ? matched.path : '') || el.sourceFile || ''
            },
            tweaks: []
          })
        }).catch(() => {})
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [bridge, liveBridge, project, sendRules])

  useEffect(() => {
    if (!liveBridge || !bridge) return
    const expectedOrigin = new URL(bridge.url).origin
    bridgeFrameRef.current?.contentWindow?.postMessage(
      { flBridge: true, type: 'mode', mode: inspecting ? 'pick' : 'interact' },
      expectedOrigin
    )
  }, [bridge, inspecting, liveBridge])

  async function applyToLocal() {
    if (selective.conflicts.length) {
      onNotice(selective.conflicts[0])
      return
    }
    try {
      if (bridge) {
        const res = await applyChangesToBridge(bridge, project, selective.texts)
        if (!res.ok) {
          onNotice(res.error || '通过本地桥接写回失败')
          return
        }
        rebaseHistoryAfterApply(project, past, future, excludedEdits)
        setExcludedEdits(new Set())
        setChangesOpen(false)
        bump()
        onNotice(`已通过本地桥接写回 ${res.written.length} 个源码文件`)
        return
      }
      let targetDir = dirHandle
      if (!targetDir) {
        targetDir = await pickLocalDir('readwrite')
        if (!targetDir) return
        onBindDir?.(targetDir)
      }
      const res = await applyChangesToLocalDir(targetDir, project, selective.texts)
      if (!res.ok) {
        onNotice(res.error || '写回本地源码失败')
        return
      }
      rebaseHistoryAfterApply(project, past, future, excludedEdits)
      setExcludedEdits(new Set())
      setChangesOpen(false)
      bump()
      onNotice(`已按 Diff 直接写回 ${res.written.length} 个本地源码文件`)
    } catch (err) {
      onNotice(err instanceof Error ? err.message : '写回本地源码失败')
    }
  }

  const changes = changesOpen
    ? project.sources
        .filter((f) => f.text !== f.original)
        .map((f) => ({
          path: f.path,
          parts: summary ? undefined : diffLines(f.original, f.text, { timeout: 100 }),
          steps: summary
            ? past
                .map((edit, idx) => ({ edit, index: idx }))
                .filter(({ edit }) => edit.path === f.path)
            : []
        }))
    : []

  const stagedEditsSummary = useMemo(
    () =>
      past
        .filter((e) => e.note)
        .map(
          (e) =>
            `\`${e.path}\` (${e.note!.target} · **${e.note!.label}**): \`${e.note!.before || 'default'}\` → \`${e.note!.after}\``
        ),
    [past, localTick]
  )

  const buildCurrentAiPrompt = useCallback(
    () =>
      buildAiPrompt({
        project,
        layer,
        bridgePicked,
        bridgeMatchedFile,
        componentPath: componentTrail.map((r) => r.title),
        fields,
        route,
        goal: aiGoal,
        checks,
        deferred: deferredIntents,
        stagedEdits: stagedEditsSummary,
        locale
      }),
    [
      aiGoal,
      bridgeMatchedFile,
      bridgePicked,
      checks,
      componentTrail,
      deferredIntents,
      fields,
      layer,
      locale,
      project,
      route,
      stagedEditsSummary
    ]
  )

  const aiPrompt = aiOpen ? buildCurrentAiPrompt() : ''

  function addCheck() {
    const label = newCheckText.trim()
    if (!label) return
    setChecks((prev) => [...prev, { id: 'c-' + Date.now(), label, done: false }])
    setNewCheckText('')
  }

  async function copyAiPrompt(directText?: string) {
    await copy(directText ?? aiPrompt)
    onNotice(
      t(
        '已复制结构化上下文，可粘贴给 Cursor / Claude Code / Codex',
        'Copied structured context — paste directly into Cursor, Claude Code, or Codex'
      )
    )
  }

  async function loadSyncFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? Array.from(event.target.files) : []
    event.target.value = ''
    if (!files.length) return
    try {
      const incoming = await importProject(files, { synthesizeEntry: false })
      flushDraft(false)
      const plan = planProjectSync(project, incoming)
      const choices: Record<string, MergeChoice> = {}
      for (const c of plan.conflicts) choices[c.id] = 'incoming'
      setSyncState({ incoming, plan, choices })
    } catch (err) {
      onNotice(err instanceof Error ? err.message : '无法读取新版工程文件')
    }
  }

  function confirmSync() {
    if (!syncState) return
    const { incoming, plan, choices } = syncState
    applyProjectSync(project, incoming, choices)
    const validPaths = new Set(project.sources.map((f) => f.path))
    const nextOpened = new Set([...opened].filter((p) => validPaths.has(p)))
    if (!validPaths.has(project.entry) && project.sources.length) {
      project.entry = project.sources[0].path
    }
    if (!validPaths.has(project.active) && project.sources.length) {
      project.active = validPaths.has(project.entry) ? project.entry : project.sources[0].path
    }
    if (project.active) nextOpened.add(project.active)
    setOpened(nextOpened)
    past.length = 0
    future.length = 0
    setExcludedEdits(new Set())
    setSyncState(undefined)
    bump()
    onRefreshAssets()
    requestAnimationFrame(() => refresh())
    onNotice(
      `已同步新版基线（自动合并 ${plan.autoMergedCount} 个文件，删除 ${plan.deletedCount} 个，处理 ${plan.conflicts.length} 处冲突）`
    )
  }

  function stepInstance(by: number) {
    const count = instances.length
    if (count) select(instances[(instance + by + count) % count])
  }

  function focusComponent() {
    if (!owner) return
    showFiles('layers')
    if (narrowRef.current?.matches) setRight(false)
    requestAnimationFrame(() => layerListRef.current?.focusComponent(owner))
  }

  const tabs = app
    ? Array.from(opened)
        .map((path) => project.sources.find((f) => f.path === path))
        .filter((f): f is Project['sources'][number] => !!f)
    : project.sources

  const components = project.sources.filter((f) =>
    project.vue ? isVue(f.path) : project.react ? isReact(f.path) : false
  )

  const fileRows = useMemo(() => {
    const rows: { path: string; folder: boolean; depth: number }[] = []
    const seen = new Set<string>()
    for (const file of [...project.sources].sort((a, b) => a.path.localeCompare(b.path))) {
      if (!file.path.toLowerCase().includes(filter.trim().toLowerCase())) continue
      const parts = file.path.split('/')
      for (let depth = 0; depth < parts.length; depth++) {
        const path = parts.slice(0, depth + 1).join('/')
        if (!seen.has(path)) {
          rows.push({ path, folder: depth < parts.length - 1, depth })
          seen.add(path)
        }
        if (!filter && folders.has(path)) break
      }
    }
    return rows
  }, [project.sources.length, filter, folders])

  const outline = bounds ? rectStyle(bounds) : undefined

  return (
    <div className={'studio' + (visual ? ' visual' : '')}>
      <div className="workbody">
        {left && (
          <aside className="navigator">
            <div className="railTabs">
              <button
                className={side === 'layers' ? 'chosen' : undefined}
                onClick={() => setSide('layers')}
              >
                <Layers />
                {t('图层', 'Layers')}
              </button>
              <button
                className={side === 'files' ? 'chosen' : undefined}
                onClick={() => setSide('files')}
              >
                <Folder />
                {t('文件', 'Files')}
              </button>
              <button
                className={side === 'assets' ? 'chosen' : undefined}
                onClick={() => setSide('assets')}
              >
                <Boxes />
                {t('资源', 'Assets')}
              </button>
            </div>
            {side === 'files' && (
              <>
                <div className="fileTools">
                  <strong>
                    {project.vue
                      ? t('Vue 工程', 'Vue Project')
                      : project.react
                        ? t('React 工程', 'React Project')
                        : t('网页文件', 'Web Files')}
                  </strong>
                  {!visual && (
                    <button title={t('新建源码文件', 'New source file')} onClick={createFile}>
                      <Plus />
                    </button>
                  )}
                  <button title={t('导入文件夹', 'Open folder')} onClick={onFolder}>
                    <FolderOpen />
                  </button>
                </div>
                {liveBridge && bridge && (
                  <div className="vueBar">
                    <strong>
                      <CodeXml /> Dev Server
                    </strong>
                    <span title={bridge.targetUrl}>
                      {bridge.targetUrl} · {route}
                    </span>
                    <button aria-pressed={!inspecting} onClick={() => setInspecting((v) => !v)}>
                      <MousePointer2 />
                      {inspecting ? t('交互预览', 'Interact') : t('返回选取', 'Select')}
                    </button>
                  </div>
                )}

                {app && (
                  <label className="findFile">
                    <Search />
                    <input
                      type="search"
                      aria-label={t('搜索工程文件', 'Search project files')}
                      placeholder={t('搜索工程文件', 'Search project files')}
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setFilter('')
                      }}
                    />
                  </label>
                )}
                <div className="treeList" ref={fileListRef}>
                  {!fileRows.length && (
                    <p className="muted">{t('没有匹配的文件', 'No matching files')}</p>
                  )}
                  {fileRows.map((row) => (
                    <button
                      key={row.path}
                      title={
                        visual && !row.folder && (app || !isHtml(row.path))
                          ? '在分屏中查看 ' + row.path
                          : row.path
                      }
                      className={'treeRow' + (project.active === row.path ? ' selected' : '')}
                      style={{ paddingLeft: 10 + row.depth * 15 }}
                      onClick={() =>
                        row.folder
                          ? toggleFolder(row.path)
                          : visual && (app || !isHtml(row.path))
                            ? showFile(row.path)
                            : openFile(row.path)
                      }
                    >
                      {row.folder ? (
                        <>
                          {!filter && folders.has(row.path) ? <ChevronRight /> : <ChevronDown />}
                          <Folder />
                        </>
                      ) : isVue(row.path) || isReact(row.path) ? (
                        <CodeXml className="vueIcon" />
                      ) : isHtml(row.path) ? (
                        <FileCode2 className="htmlIcon" />
                      ) : (
                        <FileType2 className="cssIcon" />
                      )}{' '}
                      <span>{filename(row.path)}</span>
                      {project.sources.find(
                        (f) => f.path === row.path && f.text !== f.original
                      ) && <i className="dot" />}
                    </button>
                  ))}
                </div>
              </>
            )}
            {side === 'assets' && (
              <div className="treeList resources">
                {!project.assets.length && (
                  <p>暂无本地资源。导入文件夹可保留图片和字体的相对路径。</p>
                )}
                {project.assets.map((asset) => (
                  <button
                    className="treeRow"
                    key={asset.path}
                    title={'复制路径 ' + asset.path}
                    onClick={() => void copy(asset.path)}
                  >
                    {urls.has(asset.path) && !asset.path.match(/\.(woff2?|ttf|otf)$/i) ? (
                      <img src={urls.get(asset.path)} alt="" />
                    ) : (
                      <Picture />
                    )}
                    <span>{filename(asset.path)}</span>
                    <Copy />
                  </button>
                ))}
              </div>
            )}
            {liveBridge && bridge && side === 'layers' ? (
              <div className="treeList" aria-label={t('实时 DOM 图层树', 'Live DOM layer tree')}>
                {!bridgeTree.length && (
                  <p className="muted">
                    {t('等待本地 Dev Server 页面渲染…', 'Waiting for Dev Server DOM…')}
                  </p>
                )}
                {bridgeTree.map((n) => (
                  <button
                    key={n.id}
                    className={'treeRow' + (bridgeSelectedId === n.id ? ' selected' : '')}
                    style={{ paddingLeft: 10 + n.depth * 14 }}
                    title={n.component ? `${n.component} · <${n.tag}>` : `<${n.tag}>`}
                    onClick={() => {
                      setBridgeSelectedId(n.id)
                      bridgeFrameRef.current?.contentWindow?.postMessage(
                        { flBridge: true, type: 'selectById', id: n.id },
                        new URL(bridge.url).origin
                      )
                    }}
                  >
                    <span>
                      {n.tag}
                      {n.cls ? '.' + n.cls : ''}
                      {n.text ? ' · ' + n.text : ''}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <LayerTree
                ref={layerListRef}
                index={index}
                visual={visual}
                vueProject={!!app}
                ready={ready && (!app || trusted)}
                selected={selection}
                selectedIds={selectedIds}
                owner={owner?.id}
                hovered={hovered?.id}
                onPick={(row: Row, additive?: boolean) =>
                  select(row.layer, true, row.path ? row.id : '', false, additive)
                }
                onHover={hover}
              />
            )}
            <div className="quick">
              <button onClick={() => onOpen('example')}>
                <SquareArrowOutUpRight />
                {t('响应式示例', 'Aurora')}
              </button>
              <button className="vueExample" onClick={() => onOpen('vue')}>
                <CodeXml />
                {t('Vue 示例', 'Vue Demo')}
              </button>
              <button className="vueExample" onClick={() => onOpen('react')}>
                <CodeXml />
                React
              </button>
              <button title={t('新建网页', 'New page')} onClick={() => onOpen('blank')}>
                <FilePlus2 />
                {t('新建网页', 'New Page')}
              </button>
            </div>
          </aside>
        )}

        <div
          className={
            'center' + (!vertical && split ? ' horizontal' : '') + (dragging ? ' dragging' : '')
          }
          ref={centerRef}
          style={{ '--fraction': fraction * 100 + '%' } as CSSProperties}
        >
          <div className="browserPane" style={{ display: canvas ? undefined : 'none' }}>
            <div className="devices">
              <button title="切换文件栏" onClick={() => togglePane('left')}>
                <PanelLeft />
              </button>
              {visual && (
                <div className="visualHistory">
                  <button
                    title="撤销修改"
                    disabled={!past.length && !draftPast.length}
                    onClick={() => history()}
                  >
                    <Undo2 />
                  </button>
                  <button
                    title="重做修改"
                    disabled={!future.length && !draftFuture.length}
                    onClick={() => history(true)}
                  >
                    <Redo2 />
                  </button>
                </div>
              )}
              <div className="deviceSet">
                {devices.map(([label, Icon, w, h]) => (
                  <button
                    key={label}
                    title={label}
                    aria-pressed={project.width === w && project.height === h}
                    onClick={() => preset(w, h)}
                  >
                    <Icon />
                    <span>{label}</span>
                  </button>
                ))}
                <button
                  title={t('在桌面与手机断点间快速切换复核', 'Quick flip between Desktop & Mobile')}
                  onClick={() => (project.width <= 760 ? preset(1440, 900) : preset(390, 844))}
                >
                  {project.width <= 760 ? t('⇄ 桌面', '⇄ Desktop') : t('⇄ 手机', '⇄ Mobile')}
                </button>
              </div>
              <div className="dimensions">
                <input
                  key={'w:' + project.width}
                  aria-label="视口宽度"
                  type="number"
                  defaultValue={project.width}
                  onBlur={(e) => dimension(e.target, 'width')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                />
                ×
                <input
                  key={'h:' + project.height}
                  aria-label="视口高度"
                  type="number"
                  defaultValue={project.height}
                  onBlur={(e) => dimension(e.target, 'height')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                />
              </div>
              <div className="zoomCtrl">
                <button
                  type="button"
                  title={t('缩小 (⌘/Ctrl + 滚轮)', 'Zoom out (⌘/Ctrl + Wheel)')}
                  onClick={() => zoomBy(1 / 1.15)}
                >
                  −
                </button>
                <button
                  type="button"
                  title={t('适应窗口 / 原始尺寸', 'Fit to view / 100%')}
                  onClick={() => {
                    if (manualZoom !== null) {
                      setManualZoom(null)
                      setAutoFit(true)
                    } else {
                      setAutoFit((v) => !v)
                    }
                  }}
                >
                  <Scan />
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  title={t('放大 (⌘/Ctrl + 滚轮)', 'Zoom in (⌘/Ctrl + Wheel)')}
                  onClick={() => zoomBy(1.15)}
                >
                  +
                </button>
              </div>
              <button
                title="选取网页元素"
                aria-pressed={inspecting}
                onClick={() => setInspecting((v) => !v)}
              >
                <MousePointer2 />
              </button>
              <button title="切换属性栏" onClick={() => togglePane('right')}>
                <PanelRight />
              </button>
            </div>

            {liveBridge && bridge && (
              <div className="vueBar">
                <strong>
                  <CodeXml /> Dev Server
                </strong>
                <span title={bridge.targetUrl}>
                  {bridge.targetUrl} · {route}
                </span>
                <button
                  title={t('刷新本地 Dev Server 画布', 'Reload local Dev Server canvas')}
                  onClick={() => {
                    if (bridgeFrameRef.current) bridgeFrameRef.current.src = bridge.url + '/'
                  }}
                >
                  <RotateCcw />
                  {t('刷新', 'Reload')}
                </button>
                <button aria-pressed={!inspecting} onClick={() => setInspecting((v) => !v)}>
                  <MousePointer2 />
                  {inspecting ? t('交互预览', 'Interact') : t('返回选取', 'Pick')}
                </button>
              </div>
            )}

            {app && (
              <div className="vueBar">
                <strong>
                  <CodeXml /> {framework}
                </strong>
                <select
                  aria-label={(project.vue ? 'Vue' : 'React') + ' 预览入口'}
                  value={app.component}
                  onChange={(e) => {
                    flushDraft(false)
                    app.component = e.target.value
                    bump()
                    if (trusted) previewApp()
                  }}
                >
                  <option value="">
                    {t('应用', 'App')} · {app.main || project.entry}
                  </option>
                  {components.map((file) => (
                    <option key={file.path} value={file.path}>
                      {file.path}
                    </option>
                  ))}
                </select>
                {trusted && (
                  <span title={route}>{building ? '编译中…' : problem ? '预览异常' : route}</span>
                )}
                <input
                  ref={depInputRef}
                  type="file"
                  accept=".json"
                  hidden
                  onChange={loadDependencies}
                />
                <button
                  className="deps"
                  title={t('加载本地预览依赖', 'Load local preview dependencies')}
                  onClick={() => depInputRef.current?.click()}
                >
                  <Boxes />
                  {t('依赖', 'Deps')}
                  {deps.size || ''}
                </button>
                {trusted && (
                  <button
                    disabled={!!problem || building}
                    aria-pressed={!inspecting}
                    onClick={() => {
                      if (inspecting) flushDraft(true)
                      setInspecting((v) => !v)
                    }}
                  >
                    <MousePointer2 />
                    {inspecting ? t('交互预览', 'Interact') : t('返回选取', 'Select')}
                  </button>
                )}
              </div>
            )}

            <div
              className="viewArea"
              ref={viewportRef}
              onPointerDown={(e) => {
                if (
                  e.button !== 0 ||
                  !canvas ||
                  !ready ||
                  !inspecting ||
                  problem ||
                  liveBridge ||
                  spacePan ||
                  e.target !== viewportRef.current
                )
                  return
                e.preventDefault()
                const startX = e.clientX
                const startY = e.clientY
                const additive = e.shiftKey
                const pid = e.pointerId
                let moved = false
                let curX = startX
                let curY = startY

                const rect = (): MarqueeRect => ({
                  left: Math.min(startX, curX),
                  top: Math.min(startY, curY),
                  right: Math.max(startX, curX),
                  bottom: Math.max(startY, curY)
                })

                const cleanup = () => {
                  window.removeEventListener('pointermove', onMove, true)
                  window.removeEventListener('pointerup', onUp, true)
                  window.removeEventListener('pointercancel', onCancel, true)
                }
                const onMove = (me: globalThis.PointerEvent) => {
                  if (me.pointerId !== pid) return
                  curX = me.clientX
                  curY = me.clientY
                  if (!moved) {
                    if (Math.hypot(curX - startX, curY - startY) < 5) return
                    moved = true
                    hover()
                    handleMarqueeRef.current('start', rect(), additive)
                    return
                  }
                  handleMarqueeRef.current('move', rect(), additive)
                }
                const onUp = (ue: globalThis.PointerEvent) => {
                  if (ue.pointerId !== pid) return
                  cleanup()
                  if (moved) handleMarqueeRef.current('end', rect(), additive)
                  else clearSelectionRef.current()
                }
                const onCancel = (ce: globalThis.PointerEvent) => {
                  if (ce.pointerId !== pid) return
                  cleanup()
                  if (moved) handleMarqueeRef.current('cancel', rect(), additive)
                }
                window.addEventListener('pointermove', onMove, true)
                window.addEventListener('pointerup', onUp, true)
                window.addEventListener('pointercancel', onCancel, true)
              }}
            >
              {spacePan && (
                <div
                  className={'panOverlay' + (panGrabbing ? ' grabbing' : '')}
                  onPointerDown={(e) => {
                    const vp = viewportRef.current
                    if (!vp) return
                    e.preventDefault()
                    e.currentTarget.setPointerCapture(e.pointerId)
                    setPanGrabbing(true)
                    panStateRef.current = {
                      x: e.clientX,
                      y: e.clientY,
                      left: vp.scrollLeft,
                      top: vp.scrollTop
                    }
                  }}
                  onPointerMove={(e) => {
                    const st = panStateRef.current
                    const vp = viewportRef.current
                    if (!st || !vp) return
                    vp.scrollLeft = st.left - (e.clientX - st.x)
                    vp.scrollTop = st.top - (e.clientY - st.y)
                  }}
                  onPointerUp={() => {
                    setPanGrabbing(false)
                    panStateRef.current = undefined
                  }}
                  onLostPointerCapture={() => {
                    setPanGrabbing(false)
                    panStateRef.current = undefined
                  }}
                />
              )}
              {app && !trusted ? (
                <div className="vueTrust">
                  <CodeXml />
                  <strong>
                    {t(
                      `已载入 ${project.sources.length} 个源码文件`,
                      `Loaded ${project.sources.length} source files`
                    )}
                  </strong>
                  <p>
                    {report.framework} · {report.styling.join(' / ')} ·{' '}
                    {t(
                      '预览会在隔离窗口运行项目脚本，请仅运行可信项目。',
                      'Preview runs project scripts in a sandboxed frame. Only trust projects you recognize.'
                    )}
                  </p>
                  <ul className="diagList" aria-label={t('项目导入诊断', 'Project diagnostics')}>
                    {report.items.map((item, idx) => (
                      <li key={idx} className={'diag-' + item.level}>
                        <b>{item.title}</b>
                        <span>{item.detail}</span>
                      </li>
                    ))}
                  </ul>
                  {report.needsBridge && (
                    <button className="outline" onClick={onBridge}>
                      {t('连接本地开发服务器', 'Connect local dev server')}
                    </button>
                  )}
                  <button className="primary" onClick={previewApp}>
                    {t('信任并预览', 'Trust & Preview')}
                  </button>
                </div>
              ) : app && problem ? (
                <div className="vueProblem" role="alert">
                  <strong>
                    {framework} {t('预览失败', 'preview failed')}
                  </strong>
                  <p>{problem}</p>
                  {problem.includes('未提供依赖') && (
                    <p>
                      {t(
                        '在 Frameleaf 目录运行 npm run vue:deps -- 项目路径 包名，通过上方「依赖」加载生成的 JSON。',
                        'Run `npm run vue:deps -- <project> <pkg>` and load the generated JSON via "Deps" above.'
                      )}
                    </p>
                  )}
                  <button className="outline" onClick={onBridge}>
                    {t('连接本地开发服务器', 'Connect local dev server')}
                  </button>
                  <button onClick={refresh}>{t('重新编译', 'Rebuild')}</button>
                </div>
              ) : null}

              {app && compiled && (
                <div
                  style={{ ...scaleBox, display: !problem ? undefined : 'none' }}
                  className={'runtimeBox' + (!inspecting && !problem ? ' interactive' : '')}
                >
                  <iframe
                    className="vueRuntime"
                    key={compiled.nonce}
                    title={framework + ' 交互预览'}
                    ref={runtimeRef}
                    sandbox="allow-scripts"
                    referrerPolicy="no-referrer"
                    srcDoc={compiled.srcdoc}
                    style={webStyle}
                  />
                </div>
              )}

              {liveBridge && bridge ? (
                <div className="livePaper" style={scaleBox}>
                  <iframe
                    ref={bridgeFrameRef}
                    className="bridgeFrame"
                    title="本地 Dev Server 实时画布"
                    src={bridge.url + '/'}
                    style={webStyle}
                  />
                </div>
              ) : (
                <div
                  className="livePaper"
                  style={{
                    ...scaleBox,
                    display: !app || (trusted && inspecting && !problem) ? undefined : 'none'
                  }}
                >
                  <iframe
                    className={app && !ready ? 'waiting' : undefined}
                    ref={iframeRef}
                    title="实时网页画布"
                    sandbox="allow-same-origin"
                    referrerPolicy="no-referrer"
                    srcDoc={frame.srcdoc}
                    style={webStyle}
                    onLoad={loaded}
                  />
                  {(inspecting && ready ? peerBounds : []).map((peer, idx) => (
                    <div className="peerMark" key={idx} style={rectStyle(peer)} />
                  ))}
                  {selectedIds.size > 1 &&
                    inspecting &&
                    ready &&
                    multiBounds.length > 0 &&
                    (() => {
                      const left = Math.min(...multiBounds.map((b) => b.left))
                      const top = Math.min(...multiBounds.map((b) => b.top))
                      const right = Math.max(...multiBounds.map((b) => b.left + b.width))
                      const bottom = Math.max(...multiBounds.map((b) => b.top + b.height))
                      const union = { left, top, width: right - left, height: bottom - top }
                      return (
                        <>
                          {multiBounds.map((b) => (
                            <div className="multiMark" key={b.id} style={rectStyle(b)} />
                          ))}
                          <div className="groupMark" ref={groupMarkElRef} style={rectStyle(union)}>
                            <span
                              ref={sizeBadgeRef}
                              className={
                                'sizeBadge' +
                                ((union.top + union.height) * zoom + 23 > project.height * zoom
                                  ? ' inside'
                                  : '')
                              }
                            >
                              {dragDelta
                                ? `${dragDelta.dx >= 0 ? '+' : ''}${dragDelta.dx}, ${dragDelta.dy >= 0 ? '+' : ''}${dragDelta.dy}`
                                : t(
                                    `已选 ${selectedIds.size} 个图层`,
                                    `${selectedIds.size} selected`
                                  )}
                            </span>
                          </div>
                        </>
                      )
                    })()}
                  {selectedIds.size <= 1 &&
                    bounds &&
                    inspecting &&
                    ready &&
                    bounds.width > 0 &&
                    bounds.height > 0 && (
                      <div className="mark" ref={markElRef} style={outline}>
                        <span
                          className="resizeHandle e"
                          data-handle="e"
                          title="拖动调整宽度"
                          onPointerDown={(e) => startResize('e', e)}
                          onPointerMove={moveResize}
                          onPointerUp={endResize}
                          onLostPointerCapture={endResize}
                        />
                        <span
                          className="resizeHandle s"
                          data-handle="s"
                          title="拖动调整高度"
                          onPointerDown={(e) => startResize('s', e)}
                          onPointerMove={moveResize}
                          onPointerUp={endResize}
                          onLostPointerCapture={endResize}
                        />
                        <span
                          className="resizeHandle se"
                          data-handle="se"
                          title="拖动调整宽高"
                          onPointerDown={(e) => startResize('se', e)}
                          onPointerMove={moveResize}
                          onPointerUp={endResize}
                          onLostPointerCapture={endResize}
                        />
                        {(visual || dragDelta) && (bounds.width * zoom > 68 || dragDelta) && (
                          <span
                            ref={sizeBadgeRef}
                            className={
                              'sizeBadge' +
                              ((bounds.top + bounds.height) * zoom + 23 > project.height * zoom
                                ? ' inside'
                                : '')
                            }
                          >
                            {dragDelta
                              ? `${dragDelta.dx >= 0 ? '+' : ''}${dragDelta.dx}, ${dragDelta.dy >= 0 ? '+' : ''}${dragDelta.dy}`
                              : `${Math.round(bounds.width)} × ${Math.round(bounds.height)}`}
                          </span>
                        )}
                      </div>
                    )}
                  {hovered &&
                    hoverBounds &&
                    hoverBounds.width > 0 &&
                    hoverBounds.height > 0 &&
                    inspecting &&
                    ready && (
                      <div className="hoverMark" style={hoverStyle}>
                        <span className={hoverBounds.top * zoom < 22 ? 'below' : undefined}>
                          {layerTitle(hovered)}
                        </span>
                      </div>
                    )}
                  {altHeld &&
                    bounds &&
                    hoverBounds &&
                    hovered &&
                    hovered.id !== selection &&
                    inspecting &&
                    ready &&
                    (() => {
                      const a = bounds
                      const b = hoverBounds
                      const guides: {
                        x1: number
                        y1: number
                        w: number
                        h: number
                        label: string
                      }[] = []
                      const midAx = (a.left + a.width / 2) * zoom
                      const midAy = (a.top + a.height / 2) * zoom
                      if (b.top >= a.top + a.height) {
                        const d = Math.round(b.top - (a.top + a.height))
                        if (d > 0)
                          guides.push({
                            x1: midAx,
                            y1: (a.top + a.height) * zoom,
                            w: 1,
                            h: d * zoom,
                            label: d + 'px'
                          })
                      } else if (a.top >= b.top + b.height) {
                        const d = Math.round(a.top - (b.top + b.height))
                        if (d > 0)
                          guides.push({
                            x1: midAx,
                            y1: (b.top + b.height) * zoom,
                            w: 1,
                            h: d * zoom,
                            label: d + 'px'
                          })
                      }
                      if (b.left >= a.left + a.width) {
                        const d = Math.round(b.left - (a.left + a.width))
                        if (d > 0)
                          guides.push({
                            x1: (a.left + a.width) * zoom,
                            y1: midAy,
                            w: d * zoom,
                            h: 1,
                            label: d + 'px'
                          })
                      } else if (a.left >= b.left + b.width) {
                        const d = Math.round(a.left - (b.left + b.width))
                        if (d > 0)
                          guides.push({
                            x1: (b.left + b.width) * zoom,
                            y1: midAy,
                            w: d * zoom,
                            h: 1,
                            label: d + 'px'
                          })
                      }
                      return guides.map((g, i) => (
                        <div
                          key={i}
                          className="distGuide"
                          style={{ left: g.x1, top: g.y1, width: g.w, height: g.h }}
                        >
                          <span>{g.label}</span>
                        </div>
                      ))
                    })()}
                </div>
              )}
            </div>

            {canvas && (
              <nav ref={trailElRef} className="trail" aria-label="图层路径">
                <Layers />
                {inspecting && trail.length > 0 && (!app || trusted) ? (
                  trail.map((item) => (
                    <Fragment key={item.id}>
                      <ChevronRight />
                      <button
                        title={item.name}
                        aria-current={item.id === selection ? 'true' : undefined}
                        onPointerEnter={() => hover(item)}
                        onPointerLeave={() => hover()}
                        onClick={() => select(item)}
                      >
                        {layerTitle(item)}
                      </button>
                    </Fragment>
                  ))
                ) : (
                  <span>
                    {inspecting
                      ? t('选择图层以编辑属性', 'Select a layer to edit styles')
                      : t('返回选取模式以编辑图层', 'Switch back to Select mode to edit layers')}
                  </span>
                )}
                {layer &&
                  inspecting &&
                  ready &&
                  bounds &&
                  bounds.width > 0 &&
                  bounds.height > 0 && (
                    <div className="markBar" aria-label={t('画布快捷操作', 'Canvas quick actions')}>
                      <span className="markTag">{layerTitle(layer)}</span>
                      {canEditStructure(layer) && (
                        <>
                          <button
                            type="button"
                            title={t('上移 (Alt+↑)', 'Move up (Alt+↑)')}
                            disabled={!prevSibling}
                            onClick={() => structureOp('up')}
                          >
                            <ArrowUp />
                          </button>
                          <button
                            type="button"
                            title={t('下移 (Alt+↓)', 'Move down (Alt+↓)')}
                            disabled={!nextSibling}
                            onClick={() => structureOp('down')}
                          >
                            <ArrowDown />
                          </button>
                          <button
                            type="button"
                            title={t('复制 (⌘/Ctrl+D)', 'Duplicate (⌘/Ctrl+D)')}
                            onClick={() => structureOp('duplicate')}
                          >
                            <Copy />
                          </button>
                          <button
                            type="button"
                            className="danger"
                            title={t('删除 (Delete)', 'Delete (Delete)')}
                            onClick={() => structureOp('delete')}
                          >
                            <Trash2 />
                          </button>
                        </>
                      )}
                      {visual && (
                        <button
                          type="button"
                          title={t('定位源码', 'Locate source')}
                          onClick={() => showFile(layer.path ?? project.entry)}
                        >
                          <CodeXml />
                        </button>
                      )}
                    </div>
                  )}
              </nav>
            )}
          </div>

          {split && (
            <div
              className="handle"
              role="separator"
              tabIndex={0}
              aria-label="调整分屏"
              aria-orientation={vertical ? 'horizontal' : 'vertical'}
              onPointerDown={grab}
              onPointerMove={drag}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
              onDoubleClick={() => setFraction(0.56)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                  e.preventDefault()
                  adjust(fraction - 0.05)
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                  e.preventDefault()
                  adjust(fraction + 0.05)
                }
              }}
            >
              <i />
            </div>
          )}

          {!visual && (
            <div className="codePane">
              <div className="editBar">
                <div className="fileTabs" ref={fileTabsRef}>
                  {tabs.map((f) => (
                    <button
                      key={f.path}
                      title={f.path}
                      className={f.path === project.active ? 'current' : undefined}
                      onClick={() => openFile(f.path)}
                      onAuxClick={(e) => {
                        if (e.button === 1) closeTab(f.path)
                      }}
                    >
                      {isVue(f.path) || isReact(f.path) ? (
                        <CodeXml className="vueIcon" />
                      ) : isHtml(f.path) ? (
                        <FileCode2 className="htmlIcon" />
                      ) : (
                        <FileType2 className="cssIcon" />
                      )}
                      {filename(f.path)}
                      {f.text !== f.original && <i className="dot" />}
                      {app && tabs.length > 1 && (
                        <span
                          className="closeTab"
                          title="关闭标签"
                          onClick={(e) => {
                            e.stopPropagation()
                            closeTab(f.path)
                          }}
                        />
                      )}
                    </button>
                  ))}
                </div>
                <button title="撤销代码修改" onClick={() => history()}>
                  <Undo2 />
                </button>
                <button title="重做代码修改" onClick={() => history(true)}>
                  <Redo2 />
                </button>
                <button title="下载当前文件" onClick={saveFile}>
                  <Download />
                </button>
                {split ? (
                  <button
                    className="direction"
                    title={vertical ? '左右分屏' : '上下分屏'}
                    onClick={() => setVertical((v) => !v)}
                  >
                    {vertical ? <Columns2 /> : <Rows2 />}
                  </button>
                ) : (
                  <button title="打开分屏" onClick={() => onMode('split')}>
                    <Rows2 />
                  </button>
                )}
              </div>
              {split && draftPast.length > 0 && (
                <div className="unused draftSyncBar">
                  {draftPast === syncedDraft
                    ? t('画布修改已同步到工作台源码', 'Canvas edits synced to workspace')
                    : t('画布修改等待同步', 'Canvas edits pending sync')}
                  <button onClick={() => flushDraft(true)}>
                    {draftPast === syncedDraft
                      ? t('定位修改', 'Show edit')
                      : t('同步到代码', 'Sync to Code')}
                  </button>
                </div>
              )}
              {!liveBridge && !app && !isHtml(active.path) && !frame.used.has(active.path) && (
                <div className="unused">
                  当前页面未引用此样式表
                  <button onClick={addLink}>关联到 {filename(project.entry)}</button>
                </div>
              )}
              {liveBridge && bridge && active.text !== active.original && (
                <div className="unused">
                  {t(
                    '本地 Dev Server 模式：代码修改暂存在草稿中，应用后触发 HMR 实时更新',
                    'Dev Server mode: edits are staged in draft; apply to trigger HMR'
                  )}
                  <button onClick={showChanges}>{t('应用到源码', 'Apply to disk')}</button>
                </div>
              )}
              <div
                style={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0 }}
                onPointerDownCapture={() => {
                  if (draftBaseRef.current) flushDraftRef.current(true, false)
                }}
              >
                <Suspense fallback={<div className="sourceHost" />}>
                  <SourceEditor
                    ref={editorRef}
                    file={active}
                    onEdit={editCode}
                    onPosition={setPosition}
                  />
                </Suspense>
              </div>
            </div>
          )}
        </div>

        {right && canvas && (
          <aside className="property">
            <div className="railTabs">
              <span className="chosen">
                <ScanLine />
                {t('设计属性', 'Inspector')}
              </span>
              <button onClick={() => onMode('code')}>
                <CodeXml />
                {t('代码', 'Code')}
              </button>
            </div>
            {liveBridge && bridge ? (
              !inspecting ? (
                <div className="vueMessage">
                  <MousePointer2 />
                  <strong>本地 Dev Server 交互预览中</strong>
                  <p>当前页面由你的本地开发服 100% 真实渲染。点「返回选取」即可在画布点选元素。</p>
                  <button className="outline" onClick={() => setInspecting(true)}>
                    返回选取
                  </button>
                </div>
              ) : bridgePicked ? (
                <BridgeInspector
                  key={bridgeSelectedId}
                  impact={impact}
                  picked={bridgePicked}
                  matchedFile={bridgeMatchedFile}
                  designTokens={designTokens}
                  changed={changed}
                  onLocateFile={showFile}
                  onEditText={(nextText) => {
                    const patched = patchBridgeText(
                      project,
                      bridgePicked,
                      nextText,
                      bridgeMatchedFile
                    )
                    if (!patched) {
                      onNotice(
                        t(
                          '未能唯一定位该静态文案（可能为动态绑定或重复文案），请在分屏源码中编辑',
                          'Could not uniquely locate this static text; edit in Split code view'
                        )
                      )
                      return
                    }
                    const file = project.sources.find((f) => f.path === patched.path)
                    if (file) {
                      bridgeFrameRef.current?.contentWindow?.postMessage(
                        { flBridge: true, type: 'previewText', text: nextText },
                        new URL(bridge.url).origin
                      )
                      write(file, patched.next, {
                        target: bridgePicked.component || '<' + bridgePicked.tag + '>',
                        label: t('文本', 'Text'),
                        before: patched.before,
                        after: patched.after
                      })
                      setBridgeMatchedFile(file.path)
                      onNotice(
                        t(
                          '已更新文案草稿，可点「应用到本地源码」落盘',
                          'Text diff staged; click Apply to write to disk'
                        )
                      )
                    }
                  }}
                  onPreviewStyle={(prop, value) => {
                    const css = patchBridgeCss(project, bridgePicked, prop, value)
                    if (
                      css &&
                      !patchBridgeTailwind(project, bridgePicked, prop, value, bridgeMatchedFile)
                    ) {
                      sendRules(css.rule)
                      return
                    }
                    bridgeFrameRef.current?.contentWindow?.postMessage(
                      { flBridge: true, type: 'previewStyle', prop, value },
                      new URL(bridge.url).origin
                    )
                  }}
                  onApplyToken={(prop, tokRef) => {
                    const label = propertyLabel(prop)
                    const staged = bridgeStagedClassRef.current
                    const effectivePicked =
                      staged && staged.base === bridgePicked.className
                        ? { ...bridgePicked, className: staged.current }
                        : bridgePicked
                    const patched =
                      patchBridgeCss(project, bridgePicked, prop, tokRef) ??
                      patchBridgeTailwind(
                        project,
                        effectivePicked,
                        prop,
                        tokRef,
                        bridgeMatchedFile
                      ) ??
                      patchBridgeInlineStyle(project, bridgePicked, prop, tokRef, bridgeMatchedFile)
                    if (!patched) {
                      onNotice(
                        t(
                          '未能唯一定位独立 CSS 规则以写入 Token，请在分屏源码中编辑',
                          'Could not uniquely match a CSS rule for this token; edit in Split view'
                        )
                      )
                      return
                    }
                    const file = project.sources.find((f) => f.path === patched.path)
                    if (file) {
                      const bridgeRule = 'rule' in patched ? patched.rule : undefined
                      if (!bridgeRule)
                        bridgeFrameRef.current?.contentWindow?.postMessage(
                          { flBridge: true, type: 'previewStyle', prop, value: tokRef },
                          new URL(bridge.url).origin
                        )
                      write(file, patched.next, {
                        bridgeRule,
                        target:
                          bridgeRule?.selector ||
                          bridgePicked.component ||
                          '<' + bridgePicked.tag + '>',
                        label,
                        before: patched.before,
                        after: tokRef
                      })
                      setBridgeMatchedFile(file.path)
                    }
                  }}
                  onEditStyle={(prop, rawInput) => {
                    if (!rawInput) return
                    const label = propertyLabel(prop)
                    let next: string
                    try {
                      next = normalize(prop, rawInput)
                    } catch (err) {
                      onNotice((err as Error).message)
                      return
                    }
                    const staged = bridgeStagedClassRef.current
                    const effectivePicked =
                      staged && staged.base === bridgePicked.className
                        ? { ...bridgePicked, className: staged.current }
                        : bridgePicked
                    const twPatched = patchBridgeTailwind(
                      project,
                      effectivePicked,
                      prop,
                      next,
                      bridgeMatchedFile
                    )
                    if (twPatched) {
                      const file = project.sources.find((f) => f.path === twPatched.path)
                      if (file) {
                        const beforeSet = new Set(
                          twPatched.before.trim().split(/\s+/).filter(Boolean)
                        )
                        const afterTokens = twPatched.after.trim().split(/\s+/).filter(Boolean)
                        const afterSet = new Set(afterTokens)
                        const kept = effectivePicked.className
                          .trim()
                          .split(/\s+/)
                          .filter((tok) => tok && (!beforeSet.has(tok) || afterSet.has(tok)))
                        const keptSet = new Set(kept)
                        for (const tok of afterTokens) {
                          if (!keptSet.has(tok)) kept.push(tok)
                        }
                        bridgeStagedClassRef.current = {
                          selectedId: bridgeSelectedId,
                          base: bridgePicked.className,
                          current: kept.join(' ')
                        }
                        bridgeFrameRef.current?.contentWindow?.postMessage(
                          { flBridge: true, type: 'previewStyle', prop, value: next },
                          new URL(bridge.url).origin
                        )
                        write(file, twPatched.next, {
                          target: bridgePicked.component || '<' + bridgePicked.tag + '>',
                          label,
                          before: twPatched.before,
                          after: twPatched.after
                        })
                        setBridgeMatchedFile(file.path)
                        onNotice(
                          t(
                            '已更新 Tailwind 类名草稿，可点「应用到本地源码」落盘',
                            'Tailwind class diff staged; click Apply to write to disk'
                          )
                        )
                        return
                      }
                    }
                    const patched =
                      patchBridgeCss(project, bridgePicked, prop, next) ??
                      patchBridgeInlineStyle(project, bridgePicked, prop, next, bridgeMatchedFile)
                    if (!patched) {
                      onNotice(
                        t(
                          '未能唯一定位该元素的独立 CSS 规则、静态 Tailwind 类名或 JSX 行内样式，请在分屏源码中编辑',
                          'Could not uniquely match a CSS rule, Tailwind class, or JSX inline style; edit in Split code view'
                        )
                      )
                      return
                    }
                    const file = project.sources.find((f) => f.path === patched.path)
                    if (file) {
                      const bridgeRule = 'rule' in patched ? patched.rule : undefined
                      if (!bridgeRule)
                        bridgeFrameRef.current?.contentWindow?.postMessage(
                          { flBridge: true, type: 'previewStyle', prop, value: next },
                          new URL(bridge.url).origin
                        )
                      write(file, patched.next, {
                        bridgeRule,
                        target:
                          bridgeRule?.selector ||
                          bridgePicked.component ||
                          '<' + bridgePicked.tag + '>',
                        label,
                        before: patched.before,
                        after: next
                      })
                      setBridgeMatchedFile(file.path)
                      onNotice(
                        t(
                          '已写入草稿，可点「应用到本地源码」落盘',
                          'Staged in CSS diff; click Apply to write to disk'
                        )
                      )
                    }
                  }}
                  onOpenChanges={showChanges}
                  onQuickCopyAi={() => void copyAiPrompt(buildCurrentAiPrompt())}
                />
              ) : (
                <div className="vueMessage">
                  <MousePointer2 />
                  <strong>{t('已连接本地 Dev Server', 'Connected to Local Dev Server')}</strong>
                  <p>
                    {t(
                      '在左侧实时画布上点击任意元素，即可查看组件、计算样式并定位对应源码。',
                      'Click any element on the live canvas to inspect its component, styles, and exact source file.'
                    )}
                  </p>
                </div>
              )
            ) : app && !inspecting && !problem ? (
              <div className="vueMessage">
                <MousePointer2 />
                <strong>交互预览中</strong>
                <p>可以操作页面、跳转路由。返回选取后，点击页面图层即可编辑。</p>
                <button className="outline" onClick={() => setInspecting(true)}>
                  继续编辑图层
                </button>
              </div>
            ) : layer && fields && bounds && !problem ? (
              <div className="propertyScroll">
                {selectedIds.size > 1 && (
                  <div className="multiBanner" role="status">
                    <span>
                      {t(
                        `已选中 ${selectedIds.size} 个图层`,
                        `${selectedIds.size} layers selected`
                      )}
                    </span>
                    <button type="button" onClick={() => select(layer, false, '', false, false)}>
                      {t('取消多选', 'Clear multi')}
                    </button>
                  </div>
                )}
                {componentTrail.length > 0 && (
                  <div className="ownerNav">
                    <nav aria-label="组件路径">
                      {componentTrail.map((row, i) => (
                        <Fragment key={row.id}>
                          {i > 0 ? <ChevronRight /> : <Component />}
                          <button
                            title={row.path}
                            aria-current={owner?.id === row.id ? 'true' : 'false'}
                            onClick={() => select(row.layer, true, row.id)}
                            onPointerEnter={() => hover(row.layer)}
                            onPointerLeave={() => hover()}
                          >
                            {row.title}
                            {row.number ? <small> #{row.number}</small> : null}
                          </button>
                        </Fragment>
                      ))}
                      {owner && (
                        <button
                          className="focusComponent"
                          title="聚焦组件图层"
                          onClick={focusComponent}
                        >
                          <Focus />
                        </button>
                      )}
                    </nav>
                    {instances.length > 1 && (
                      <div className="instanceNav">
                        同模板实例
                        <button title="上一个实例" onClick={() => stepInstance(-1)}>
                          <ChevronLeft />
                        </button>
                        <span>
                          {instance + 1} / {instances.length}
                        </span>
                        <button title="下一个实例" onClick={() => stepInstance(1)}>
                          <ChevronRight />
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {canEditStructure(layer) && (
                  <div
                    className="structBar"
                    aria-label={t('元素结构操作', 'Element structure actions')}
                  >
                    <button
                      type="button"
                      title={t('复制当前元素 (⌘/Ctrl+D)', 'Duplicate element (⌘/Ctrl+D)')}
                      onClick={() => structureOp('duplicate')}
                    >
                      <Copy />
                      {t('复制', 'Duplicate')}
                    </button>
                    <button
                      type="button"
                      title={t('上移一位 (Alt+↑)', 'Move up (Alt+↑)')}
                      disabled={!prevSibling}
                      onClick={() => structureOp('up')}
                    >
                      <ArrowUp />
                      {t('上移', 'Up')}
                    </button>
                    <button
                      type="button"
                      title={t('下移一位 (Alt+↓)', 'Move down (Alt+↓)')}
                      disabled={!nextSibling}
                      onClick={() => structureOp('down')}
                    >
                      <ArrowDown />
                      {t('下移', 'Down')}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      title={t('删除当前元素 (Delete)', 'Delete element (Delete)')}
                      onClick={() => structureOp('delete')}
                    >
                      <Trash2 />
                      {t('删除', 'Delete')}
                    </button>
                  </div>
                )}
                <StyleInspector
                  onIdle={() => {
                    try {
                      syncDraft()
                    } catch (err) {
                      onNotice((err as Error).message)
                    }
                  }}
                  layer={layer}
                  visual={visual}
                  tailwind={tailwind}
                  tokens={designTokens}
                  fields={fields}
                  entry={layer.path ?? project.entry}
                  size={bounds}
                  ready={ready && !building}
                  onHistory={history}
                  onChange={changeStyle}
                  onScopeChange={handleScopeChange}
                  onText={changeText}
                  onLocate={locate}
                  onPreview={previewStyle}
                  onCancel={cancelPreview}
                />
              </div>
            ) : (
              <p className="muted">
                {app && !trusted
                  ? t(
                      '项目源码已就绪。启用预览后，即可选中组件中的元素编辑属性。',
                      'Source loaded. Enable preview to pick elements and edit styles.'
                    )
                  : t(
                      '在网页画布中选择元素查看尺寸与样式。',
                      'Select an element on the canvas to inspect size and styles.'
                    )}
              </p>
            )}
            <div className="bottomControl">
              <input ref={syncInputRef} type="file" accept=".zip" hidden onChange={loadSyncFiles} />
              <button
                className="outline"
                title={t(
                  '导入同事或 AI 更新后的新版工程 ZIP 并合并冲突',
                  'Import an updated project ZIP from a teammate or AI and 3-way merge'
                )}
                onClick={() => syncInputRef.current?.click()}
              >
                <RotateCcw />
                {t('同步新版', 'Sync ZIP')}
              </button>
              <button className="outline" onClick={() => setAiOpen(true)}>
                <Sparkles />
                {t('AI 协同', 'AI Handoff')}
              </button>
              <button className="outline" onClick={showChanges}>
                <FileDiff />
                {visual ? t('查看修改', 'Review Edits') : t('查看代码变更', 'Review Diff')} (
                {effectiveChanged})
              </button>
            </div>
          </aside>
        )}
      </div>

      {menu && (
        <div
          className="pickMenu"
          role="menu"
          aria-label="选择图层"
          ref={panelRef}
          onKeyDown={menuKey}
          style={{ left: menu.x + 'px', top: menu.y + 'px' }}
        >
          <strong>选择图层</strong>
          {menu.items.map((item) => (
            <button
              key={item.id}
              role="menuitem"
              onClick={() => choose(item)}
              onFocus={() => hover(item)}
              onPointerEnter={() => hover(item)}
            >
              {item.id === selection ? <Check /> : <Layers />}
              <span>{layerTitle(item)}</span>
              <small>{item.tag}</small>
            </button>
          ))}
        </div>
      )}

      <div className="statusbar">
        {frame.missing.length > 0 && (
          <button
            className="warning"
            title={frame.missing.join('\n')}
            onClick={() => onNotice(frame.missing.slice(0, 3).join('、') + ' 未加载')}
          >
            <TriangleAlert />
            {frame.missing.length} 个资源未加载
          </button>
        )}
        {(!frame.missing.length || saved.startsWith('未保存')) && (
          <span>
            {saved.startsWith('网页') && <Check />}
            {locale === 'en'
              ? saved === '网页已保存到本地'
                ? 'Saved locally'
                : saved === '保存中…'
                  ? 'Saving…'
                  : saved.startsWith('未保存')
                    ? 'Unsaved — export ZIP'
                    : saved
              : saved}
          </span>
        )}
        <span className="entry">{app ? project.active : project.entry}</span>
        {!visual && (
          <>
            <span>
              {locale === 'en'
                ? position.replace(/^行 (\d+) · 列 (\d+)$/, 'Ln $1 · Col $2')
                : position}
            </span>
            <span>{language(active.path)}</span>
          </>
        )}
        <button onClick={showChanges}>
          <FileDiff />
          {t(
            `${effectiveChanged} 项变更`,
            `${effectiveChanged} ${effectiveChanged === 1 ? 'edit' : 'edits'}`
          )}
        </button>
      </div>

      {running && (
        <dialog className="runner" ref={modalRef} onClose={() => setRunning(false)}>
          <div>
            <button onClick={() => modalRef.current?.close()}>
              <ArrowLeft />
              {t('返回工作台', 'Back to Studio')}
            </button>
            <strong>{project.entry}</strong>
            <small>{framework || 'HTML + CSS'}</small>
          </div>
          {app && compiled ? (
            <iframe
              title={'运行 ' + framework + ' 工程'}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              ref={runnerRef}
              srcDoc={compiled.run}
            />
          ) : (
            <iframe
              title="运行网页"
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={frame.srcdoc}
            />
          )}
        </dialog>
      )}

      <ChangesDialog
        open={changesOpen}
        summary={summary}
        changed={changed}
        canResetActive={active.original !== active.text}
        impact={impact}
        changes={changes}
        conflicts={selective.conflicts}
        excludedEdits={excludedEdits}
        onClose={() => setChangesOpen(false)}
        onToggleSummary={() => setSummary((v) => !v)}
        onResetActive={resetActive}
        onToggleEdit={toggleEdit}
        onShowFile={showFile}
        onCopySummary={copySummary}
        onExportPatch={exportPatch}
        onExportZip={onExport}
        canApplyLocal={supportsLocalDir() || !!dirHandle || !!bridge}
        hasLocalDir={!!dirHandle || !!bridge}
        onApplyLocal={() => void applyToLocal()}
        deferred={deferredIntents}
        onOpenAiHandoff={() => {
          setChangesOpen(false)
          setAiOpen(true)
        }}
      />

      <AiHandoffDialog
        open={aiOpen}
        targetLabel={layer ? (layer.path ?? project.entry) + ' · L' + layer.line : project.entry}
        trailText={componentTrail.map((r) => r.title).join(' → ')}
        viewport={project.width + '×' + project.height}
        aiGoal={aiGoal}
        checks={checks}
        newCheckText={newCheckText}
        aiPrompt={aiPrompt}
        onClose={() => setAiOpen(false)}
        onGoalChange={setAiGoal}
        onToggleCheck={(id) =>
          setChecks((prev) => prev.map((c) => (c.id === id ? { ...c, done: !c.done } : c)))
        }
        onNewCheckTextChange={setNewCheckText}
        onAddCheck={addCheck}
        onCopyPrompt={() => void copyAiPrompt()}
      />

      <SyncDialog
        syncState={syncState}
        onClose={() => setSyncState(undefined)}
        onChoose={(id, choice) =>
          setSyncState((prev) =>
            prev ? { ...prev, choices: { ...prev.choices, [id]: choice } } : prev
          )
        }
        onConfirm={confirmSync}
      />

      {marqueeBox && (
        <div
          className="marqueeBox"
          aria-hidden="true"
          style={{
            left: marqueeBox.left + 'px',
            top: marqueeBox.top + 'px',
            width: marqueeBox.width + 'px',
            height: marqueeBox.height + 'px'
          }}
        />
      )}
    </div>
  )
})
