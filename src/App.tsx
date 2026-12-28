import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent
} from 'react'
import { createDefaultEditorState, createEditor, type Editor } from '@open-pencil/core'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { reactive, watch } from 'vue'
import {
  Play,
  Trash2,
  Rows2,
  ScanEye,
  Folder,
  Boxes,
  Undo2,
  Redo2,
  Download,
  FilePlus2,
  Folders,
  FolderOpen,
  MousePointer2,
  Frame,
  Square,
  Circle,
  Type,
  Hand,
  Image as Picture,
  Minus,
  Plus,
  Scan,
  Layers,
  ChevronRight,
  ChevronDown,
  EyeOff,
  Eye,
  Component,
  PanelsTopLeft,
  CodeXml,
  PenTool,
  Check,
  LockKeyhole,
  PanelLeft,
  PanelRight,
  Search,
  X,
  Keyboard,
  Languages
} from 'lucide-react'
import { sample, rgb } from './sample'
import { useI18n } from './i18n'
import { download, localDraft, parse, serialize } from './files'
import { isCode, type Project } from './web/project'
import { pickLocalDir, readDirectoryHandle, supportsLocalDir } from './web/localDir'
import { EditorProvider, useDesignTick } from './features/design/EditorContext'
import { Inspector } from './features/design/Inspector'
import { Review } from './features/design/Review'
import { CodePanel } from './features/design/CodePanel'
import { useProject, type ProjectAction } from './features/studio/useProject'
import type { StudioHandle } from './features/studio/Studio'

const Studio = lazy(() => import('./features/studio/Studio').then((m) => ({ default: m.Studio })))
const OpenPencilBridge = lazy(() =>
  import('./features/design/OpenPencilBridge').then((m) => ({ default: m.OpenPencilBridge }))
)

const tools = [
  ['SELECT', MousePointer2, '选择', 'V'],
  ['HAND', Hand, '抓手', 'H'],
  ['FRAME', Frame, '画框', 'F'],
  ['RECTANGLE', Square, '矩形', 'R'],
  ['ELLIPSE', Circle, '椭圆', 'O'],
  ['TEXT', Type, '文本', 'T']
] as const

function iconFor(n: SceneNode) {
  if (n.fills.some((f) => f.type === 'IMAGE')) return Picture
  return (
    (
      {
        FRAME: Frame,
        TEXT: Type,
        ELLIPSE: Circle,
        GROUP: Layers,
        COMPONENT: Component,
        VECTOR: PenTool
      } as Record<string, typeof Frame>
    )[n.type] ?? Square
  )
}

function AppShell({ ed }: { ed: Editor }) {
  useDesignTick()
  const { locale, toggleLocale, t } = useI18n()
  const state = ed.state

  const [notice, setNotice] = useState('')
  const notifyTimerRef = useRef<number | undefined>(undefined)
  const notify = useCallback((message: string) => {
    setNotice(message)
    window.clearTimeout(notifyTimerRef.current)
    notifyTimerRef.current = window.setTimeout(() => setNotice(''), 3600)
  }, [])

  const studioRef = useRef<StudioHandle>(null)
  const syncDraft = useCallback((project: Project) => studioRef.current?.syncDraft(project), [])
  const {
    mode,
    web,
    open,
    project,
    saved,
    loading,
    changed,
    urls,
    version,
    touchProject,
    exportWeb,
    refreshAssets,
    recent,
    current,
    dirHandle,
    setDirHandle,
    remove
  } = useProject(ed, notify, syncDraft)

  const inputRef = useRef<HTMLInputElement>(null)
  const projectDirRef = useRef<HTMLInputElement>(null)
  const assetInputRef = useRef<HTMLInputElement>(null)
  const hubRef = useRef<HTMLDialogElement>(null)

  const [hubOpen, setHubOpen] = useState(false)
  const [pendingTotal, setPendingTotal] = useState(0)
  const bridgeInput = useRef<HTMLInputElement>(null)
  const [bridgeUrl, setBridgeUrl] = useState('http://127.0.0.1:5390')
  const [bridgeToken, setBridgeToken] = useState('')
  const [resourceTab, setResourceTab] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [reviewHtml, setReviewHtml] = useState('')
  const [reviewSide, setReviewSide] = useState(false)
  const [code, setCode] = useState(false)
  const [left, setLeft] = useState(() => window.innerWidth > 860)
  const [right, setRight] = useState(() => window.innerWidth > 700)
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState<Set<string>>(() => new Set())
  const [isDirectWebBoot] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('design') === '1') return false
    if (params.get('bridge') && params.get('token')) return true
    if (params.get('demo')) return true
    if (window.location.hostname.endsWith('.github.io')) return true
    return false
  })
  const [bootingWeb, setBootingWeb] = useState(() => isDirectWebBoot)
  const [designMounted, setDesignMounted] = useState(() => !isDirectWebBoot)
  const [title, setTitle] = useState('未命名')
  const [status, setStatus] = useState('准备中')
  const [busy, setBusy] = useState(() => (isDirectWebBoot ? '' : '正在加载画布…'))
  const [fatal, setFatal] = useState('')
  const [help, setHelp] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [, setRevision] = useState(0)

  const titleRef = useRef(title)
  titleRef.current = title
  const statusRef = useRef(status)
  statusRef.current = status
  const savedRef = useRef(saved)
  savedRef.current = saved
  const webRef = useRef(web)
  webRef.current = web
  const busyRef = useRef(busy)
  busyRef.current = busy
  const reviewingRef = useRef(reviewing)
  reviewingRef.current = reviewing
  const helpRef = useRef(help)
  helpRef.current = help

  const activeRef = useRef(false)
  const revRef = useRef(0)
  const saveTimerRef = useRef<number | undefined>(undefined)
  const serialRef = useRef(Promise.resolve())

  useEffect(() => {
    if (hubOpen && hubRef.current && !hubRef.current.open) hubRef.current.showModal()
  }, [hubOpen])

  const urlInitRef = useRef(false)
  useEffect(() => {
    if (urlInitRef.current) return
    urlInitRef.current = true
    const params = new URLSearchParams(window.location.search)
    const rawUrl = params.get('bridge')
    const rawToken = params.get('token')
    if (rawUrl && rawToken) {
      try {
        const parsed = new URL(rawUrl)
        if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
          setBootingWeb(false)
          return
        }
        params.delete('bridge')
        params.delete('token')
        const clean =
          window.location.pathname +
          (params.toString() ? '?' + params.toString() : '') +
          window.location.hash
        window.history.replaceState(null, '', clean)
        setBridgeUrl(parsed.origin)
        setBridgeToken(rawToken)
        const bridgeMode = params.get('mode') === 'split' ? 'split' : 'visual'
        void open(bridgeMode, { bridge: { url: parsed.origin, token: rawToken } }).finally(() =>
          setBootingWeb(false)
        )
      } catch {
        setBootingWeb(false)
      }
      return
    }
    const demo = params.get('demo')?.toLowerCase()
    const targetMode = params.get('mode') === 'split' ? 'split' : 'visual'
    if (demo === 'aurora' || demo === 'example') {
      void open(targetMode, 'example').finally(() => setBootingWeb(false))
    } else if (demo === 'vue') {
      void open(targetMode, 'vue').finally(() => setBootingWeb(false))
    } else if (demo === 'react') {
      void open(targetMode, 'react').finally(() => setBootingWeb(false))
    } else if (window.location.hostname.endsWith('.github.io') && params.get('design') !== '1') {
      const ghMode = params.get('mode') === 'visual' ? 'visual' : 'split'
      void open(ghMode, 'example').finally(() => setBootingWeb(false))
    } else {
      setBootingWeb(false)
    }
  }, [open])

  useEffect(() => {
    if (((!web && !bootingWeb) || reviewing) && !designMounted) {
      setBusy(locale === 'en' ? 'Loading vector canvas…' : '正在加载画布…')
      setDesignMounted(true)
    }
  }, [bootingWeb, designMounted, locale, reviewing, web])

  useEffect(() => {
    const compact = window.matchMedia('(max-width: 700px)')
    const onChange = () => {
      setLeft(!compact.matches)
      setRight(!compact.matches)
    }
    compact.addEventListener('change', onChange)
    return () => compact.removeEventListener('change', onChange)
  }, [])

  const resetTree = useCallback(() => {
    setFolded(new Set(ed.graph.getChildren(ed.state.currentPageId).flatMap((n) => n.childIds)))
    setQuery('')
  }, [ed])

  useEffect(() => {
    resetTree()
  }, [state.currentPageId, resetTree])

  const selectedKey = [...state.selectedIds].join(',')
  useEffect(() => {
    const ids = [...ed.state.selectedIds]
    if (!ids.length) return
    setFolded((prev) => {
      let changedAny = false
      const toOpen: string[] = []
      for (const id of ids) {
        let n = ed.graph.getNode(id)
        while (n?.parentId) {
          if (prev.has(n.parentId)) {
            changedAny = true
            toOpen.push(n.parentId)
          }
          n = ed.graph.getNode(n.parentId)
        }
      }
      if (!changedAny) return prev
      const next = new Set(prev)
      for (const id of toOpen) next.delete(id)
      return next
    })
  }, [ed, selectedKey])

  const schedule = useCallback(() => {
    revRef.current++
    setRevision(revRef.current)
    if (!activeRef.current) return
    setStatus('保存中…')
    const ver = revRef.current
    window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => {
      serialRef.current = serialRef.current
        .then(async () => {
          if (ver !== revRef.current) return
          const draft = await serialize(ed.graph, titleRef.current)
          if (ver !== revRef.current) return
          await localDraft(draft)
          if (ver === revRef.current) setStatus('已保存到本地')
        })
        .catch(() => {
          setStatus('未保存，请下载备份')
        })
    }, 500)
  }, [ed])

  useEffect(() => {
    const off = ed.onEditorEvent('history:changed', schedule)
    const stopColor = watch(() => ed.state.pageColor, schedule, { deep: true })
    return () => {
      if (typeof off === 'function') off()
      stopColor()
    }
  }, [ed, schedule])

  const fit = useCallback(() => {
    ed.setViewportChrome({ left: 0, right: 0, top: 30, bottom: 85 })
    if (ed.graph.getChildren(ed.state.currentPageId).length) ed.zoomToFit()
    else ed.centerOn(0, 0, 1)
  }, [ed])

  const fitSample = useCallback(() => {
    const { width, height } = ed.getViewportSize()
    const zoom = Math.max(0.1, Math.min(1, (width - 70) / 336, (height - 166) / 568))
    ed.centerOn(168, 284 + 26 / zoom, zoom)
  }, [ed])

  const replace = useCallback(
    (g: SceneGraph, name: string) => {
      const prev = ed.graph
      ed.clearSelection()
      ed.setTool('SELECT')
      ed.replaceGraph(g)
      ed.releaseGraphResources(prev)
      setTitle(name)
      resetTree()
      revRef.current++
      setRevision(revRef.current)
    },
    [ed, resetTree]
  )

  const loadDesignSample = useCallback(() => {
    activeRef.current = false
    window.clearTimeout(saveTimerRef.current)
    replace(new SceneGraph(), '音乐播放器')
    ed.setPageColor(rgb('F1F2F6'))
    sample(ed)
    resetTree()
    ed.requestRender()
    fitSample()
    setStatus('示例文件')
    setHubOpen(false)
    void open('design')
    requestAnimationFrame(() => {
      activeRef.current = true
    })
  }, [ed, fitSample, open, replace, resetTree])

  const ready = useCallback(async () => {
    try {
      const stored = await localDraft()
      if (stored) {
        replace(await parse('draft.fig', stored.bytes), stored.title)
        setStatus('已保存到本地')
        fit()
      } else {
        ed.setPageColor(rgb('F1F2F6'))
        resetTree()
        ed.requestRender()
        fit()
        setStatus('空白项目')
      }
    } catch (error) {
      console.error(error)
      setStatus('未恢复草稿')
      notify('读取本地草稿失败。请导入备份或新建文件。')
    } finally {
      requestAnimationFrame(() => {
        activeRef.current = true
        setBusy('')
      })
    }
  }, [ed, fit, fitSample, notify, replace, resetTree])

  const save = useCallback(async () => {
    try {
      const draft = await serialize(ed.graph, titleRef.current)
      download(draft.title + '.fig', draft.bytes)
    } catch {
      notify('无法导出，请检查当前文档')
    }
  }, [ed, notify])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        webRef.current ||
        hubRef.current?.open ||
        reviewingRef.current ||
        busyRef.current ||
        ed.state.editingTextId ||
        e.isComposing ||
        e.defaultPrevented ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      const k = e.key.toUpperCase()
      if (helpRef.current) {
        if (k === 'ESCAPE') setHelp(false)
        return
      }
      if (e.metaKey || e.ctrlKey) {
        if (k === 'Z') e.shiftKey ? ed.redoAction() : ed.undoAction()
        else if (k === 'S') void save()
        else if (k === 'D') ed.duplicateSelected()
        else if (k === 'A') ed.selectAll()
        else return
      } else if (k === 'DELETE' || k === 'BACKSPACE') ed.deleteSelected()
      else if (k === 'ESCAPE') {
        ed.setTool('SELECT')
        ed.clearSelection()
      } else if (k === '1') fit()
      else {
        const tool = tools.find((t) => t[3] === k)
        if (!tool) return
        ed.setTool(tool[0])
      }
      e.preventDefault()
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (
        [statusRef.current, savedRef.current].some(
          (t) => t.startsWith('保存中') || t.startsWith('未保存')
        )
      )
        e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.clearTimeout(saveTimerRef.current)
      window.clearTimeout(notifyTimerRef.current)
    }
  }, [ed, fit, save])

  function confirmReplace() {
    return (
      statusRef.current === '示例文件' ||
      window.confirm('将替换当前画布和本地草稿。如需保留，请先取消并下载设计文件。')
    )
  }

  function blank() {
    if (!confirmReplace()) return
    replace(new SceneGraph(), '未命名设计')
    ed.setPageColor(rgb('F1F2F6'))
    fit()
    schedule()
  }

  async function load(file?: File) {
    setDragging(false)
    if (!file || busyRef.current) return
    setBusy('正在导入…')
    try {
      if (/\.(png|jpe?g|webp|svg)$/i.test(file.name)) {
        const { width, height } = ed.getViewportSize()
        const x = (width / 2 - ed.state.panX) / ed.state.zoom
        const y = (height / 2 - ed.state.panY) / ed.state.zoom
        const done = /\.svg$/i.test(file.name)
          ? await ed.pasteSVG(await file.text(), x, y)
          : await ed.placeImageFiles([file], x, y)
        if (!done) throw Error('图片无法解码')
        fit()
      } else {
        if (!/\.(fig|pen|sketch)$/i.test(file.name)) throw Error('格式不支持')
        const next = await parse(file.name, new Uint8Array(await file.arrayBuffer()))
        if (!confirmReplace()) {
          ed.releaseGraphResources(next)
          return
        }
        replace(next, file.name.replace(/\.[^.]+$/, '') || '未命名设计')
        fit()
      }
      schedule()
      notify('已导入 ' + file.name)
    } catch (e) {
      console.warn(e)
      notify('导入失败，请检查文件格式和内容')
    } finally {
      setBusy('')
    }
  }

  function startVisual(action?: ProjectAction) {
    if (action) studioRef.current?.flushDraft(false)
    hubRef.current?.close()
    setHubOpen(false)
    void open('visual', action)
  }

  function importFiles(files?: FileList | null) {
    setDragging(false)
    if (!files?.length) return
    const list = Array.from(files)
    if (list.some((f) => isCode(f.name))) startVisual(list)
    else if (list.length > 1) notify('请一次导入一个设计文件，或同时选择 HTML、CSS 和图片')
    else {
      void open('design')
      void load(list[0])
    }
  }

  function choose(e: ChangeEvent<HTMLInputElement>) {
    importFiles(e.target.files)
    e.target.value = ''
  }

  function pickProject(picker: HTMLInputElement | null) {
    hubRef.current?.close()
    setHubOpen(false)
    picker?.click()
  }

  function review(html = '', side = true) {
    setReviewHtml(html)
    setReviewSide(side)
    setReviewing(true)
  }

  async function openLocalFolder() {
    setHubOpen(false)
    if (supportsLocalDir()) {
      try {
        const dir = await pickLocalDir('read')
        if (!dir) return
        const files = await readDirectoryHandle(dir)
        if (!files.length) {
          notify('所选目录中未找到可导入的前端源码文件')
          return
        }
        studioRef.current?.flushDraft(false)
        await open('visual', files, dir)
      } catch (err) {
        notify(err instanceof Error ? err.message : '无法读取本地目录')
      }
      return
    }
    projectDirRef.current?.click()
  }

  async function filesPanel() {
    await open('split')
    requestAnimationFrame(() => studioRef.current?.showFiles('files'))
  }

  async function changePage(e: ChangeEvent<HTMLSelectElement>) {
    setBusy('正在打开页面…')
    try {
      await ed.switchPage(e.target.value)
      fit()
    } catch {
      notify('无法打开此页面')
    } finally {
      setBusy('')
    }
  }

  function toggle(id: string) {
    setFolded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function focusLayer(id: string) {
    ed.select([id])
    ed.zoomToSelection()
  }

  const pages = ed.graph.getPages()
  const rows = (() => {
    const result: { node: SceneNode; depth: number }[] = []
    const filter = query.trim().toLowerCase()
    function visit(parent: string, depth: number) {
      for (const node of ed.graph.getChildren(parent)) {
        if (!filter || node.name.toLowerCase().includes(filter))
          result.push({ node, depth: filter ? 0 : depth })
        if (node.childIds.length && (filter || !folded.has(node.id))) visit(node.id, depth + 1)
      }
    }
    visit(state.currentPageId, 0)
    return result
  })()

  return (
    <main
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.target === e.currentTarget) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        importFiles(e.dataTransfer?.files)
      }}
    >
      <input
        ref={inputRef}
        hidden
        type="file"
        multiple
        accept=".fig,.pen,.sketch,.svg,.png,.jpg,.jpeg,.webp,.html,.htm,.css,.woff,.woff2,.avif,.gif,.vue,.zip,.js,.ts,.json"
        onChange={choose}
      />
      <input
        ref={assetInputRef}
        hidden
        type="file"
        accept=".svg,.png,.jpg,.jpeg,.webp"
        onChange={choose}
      />

      <header className="mainHead">
        <button
          className="brand"
          title={t('项目中心', 'Project Hub')}
          aria-label={t('项目中心', 'Project Hub')}
          onClick={() => setHubOpen(true)}
        >
          <img src={import.meta.env.BASE_URL + 'leaf.svg'} alt="" />
          <strong>Frameleaf</strong>
          <ChevronDown />
        </button>
        <div className="projectLabel">
          {!web ? (
            <input
              key={'title:' + title}
              aria-label={t('文件名', 'File name')}
              defaultValue={title}
              onBlur={(e) => {
                const next = e.target.value.trim() || title
                e.target.value = next
                setTitle(next)
                schedule()
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              }}
            />
          ) : (
            <span>{current?.name}</span>
          )}
        </div>
        <div className="modebar">
          <button
            aria-pressed={mode === 'visual'}
            onClick={() => (project || recent.length ? startVisual() : setHubOpen(true))}
          >
            <MousePointer2 />
            {t('设计', 'Design')}
          </button>
          <button
            aria-pressed={mode === 'split'}
            onClick={() => {
              if (mode === 'visual') studioRef.current?.prepareSplit()
              void open('split')
            }}
          >
            <Rows2 />
            {t('分屏', 'Split')}
          </button>
          <button
            aria-pressed={mode === 'code'}
            onClick={() => {
              studioRef.current?.flushDraft(false)
              void open('code')
            }}
          >
            <CodeXml />
            {t('代码', 'Code')}
          </button>
        </div>
        <div className="fileActions">
          <button
            className="outline"
            title={t('设计与网页对比', 'Compare design & page')}
            aria-label={t('对比', 'Compare')}
            onClick={() => (web ? studioRef.current?.compare() : review())}
          >
            <ScanEye />
          </button>
          <button
            className="outline"
            title={t(
              '导入本地项目文件夹（支持按 Diff 直接写回）',
              'Open local project folder (supports minimal-diff writeback)'
            )}
            onClick={() => void openLocalFolder()}
          >
            <Folders />
            <span>{t('导入项目', 'Open Folder')}</span>
          </button>
          <input
            type="file"
            hidden
            multiple
            webkitdirectory=""
            ref={projectDirRef}
            onChange={choose}
          />
          <button
            className="outline"
            title={t(
              '导入 Vue / React 项目 ZIP、组件、设计稿、HTML、CSS 或图片',
              'Import Vue / React ZIP, component, design file, HTML, CSS, or image'
            )}
            onClick={() => inputRef.current?.click()}
          >
            <FolderOpen />
            <span>{t('导入文件', 'Import Files')}</span>
          </button>
          {web ? (
            <button
              className="outline"
              title={
                project?.vue
                  ? t('下载 Vue 工程 ZIP', 'Download Vue project ZIP')
                  : project?.react
                    ? t('下载 React 工程 ZIP', 'Download React project ZIP')
                    : t('下载网页 ZIP', 'Download website ZIP')
              }
              onClick={() => {
                studioRef.current?.flushDraft(true)
                exportWeb()
              }}
            >
              <Download />
              <span>
                {project?.vue || project?.react
                  ? t('下载工程', 'Export Project')
                  : t('下载网页', 'Export Web')}
              </span>
            </button>
          ) : (
            <button
              className="outline"
              title={t('下载 .fig 设计文件', 'Download .fig file')}
              onClick={() => void save()}
            >
              <Download />
              <span>{t('下载设计', 'Export .fig')}</span>
            </button>
          )}
          {web && Math.max(changed, pendingTotal) > 0 && (
            <button
              className="applyCta"
              title={t(
                '查看 Diff 并应用到本地源码或导出补丁',
                'Review diff & apply to local source'
              )}
              onClick={() => studioRef.current?.openChanges()}
            >
              <Check />
              <span>
                {t(
                  `应用变更 · ${Math.max(changed, pendingTotal)}`,
                  `Apply · ${Math.max(changed, pendingTotal)}`
                )}
              </span>
            </button>
          )}
          <button
            className="primary"
            title={web ? t('运行网页', 'Run preview') : t('预览与对比', 'Preview & compare')}
            onClick={() => (web ? studioRef.current?.run() : review('', false))}
          >
            <Play />
            <span>{t('运行', 'Run')}</span>
          </button>
          <button
            className="outline"
            title={t('Switch UI to English', '切换界面为简体中文')}
            aria-label={t('Switch UI to English', '切换界面为简体中文')}
            onClick={toggleLocale}
          >
            <Languages />
            <span>{locale === 'en' ? '中文' : 'EN'}</span>
          </button>
        </div>
      </header>

      {hubOpen && (
        <dialog
          className="projectHub"
          aria-label={t('项目中心', 'Project Hub')}
          ref={hubRef}
          onClose={() => setHubOpen(false)}
        >
          <div className="hubHead">
            <strong>{t('可视化工作台', 'Visual Workbench')}</strong>
            <button title={t('关闭项目中心', 'Close')} onClick={() => hubRef.current?.close()}>
              <X />
            </button>
          </div>
          <p>
            {t(
              '打开 HTML、CSS、Vue 3 或 React 项目，直接在页面上调整样式和文字。',
              'Open an HTML, CSS, Vue 3, or React project to edit styles and text visually.'
            )}
          </p>
          <div className="hubActions">
            <button className="primary" onClick={() => void openLocalFolder()}>
              <Folders />
              {t('打开项目文件夹', 'Open Project Folder')}
            </button>
            <button className="outline" onClick={() => pickProject(inputRef.current)}>
              <FolderOpen />
              {t('打开文件或 ZIP', 'Open Files or ZIP')}
            </button>
          </div>
          <h4>
            {t(
              '连接本地 Dev Server（100% 真实渲染）',
              'Connect Local Dev Server (100% Real Render)'
            )}
          </h4>
          <p>
            {t(
              '使用 Sass、CSS Modules、Next.js 或 Nuxt 时，请先在可信项目目录启动开发服务器，再到 Frameleaf 目录执行以下命令（替换项目路径和端口），填入输出的桥接地址和令牌。',
              'For Sass, CSS Modules, Next.js or Nuxt, start the trusted dev server, run this from Frameleaf with the project path and actual port, then enter the bridge URL and token. '
            )}
            <code>npm run bridge -- /path/to/project --url http://127.0.0.1:5174</code>
          </p>
          <div className="hubActions">
            <input
              aria-label={t('桥接地址', 'Bridge URL')}
              ref={bridgeInput}
              value={bridgeUrl}
              onChange={(e) => setBridgeUrl(e.target.value)}
              placeholder="http://127.0.0.1:5390"
              style={{ flex: 1, minWidth: 160 }}
            />
            <input
              aria-label={t('桥接令牌', 'Bridge Token')}
              value={bridgeToken}
              onChange={(e) => setBridgeToken(e.target.value)}
              placeholder={t('粘贴终端打印的 token', 'Paste token printed in terminal')}
              style={{ flex: 1, minWidth: 160 }}
            />
            <button
              className="primary"
              disabled={!bridgeUrl.trim() || !bridgeToken.trim() || loading}
              onClick={() => {
                setHubOpen(false)
                void open('visual', { bridge: { url: bridgeUrl, token: bridgeToken } })
              }}
            >
              {t('连接并实时渲染', 'Connect & Preview')}
            </button>
          </div>
          <h4>{t('最近项目', 'Recent Projects')}</h4>
          {!recent.length && (
            <p>
              {t(
                '本地草稿会保存在当前浏览器，导出 ZIP 可保留完整项目。',
                'Drafts are saved locally in this browser. Export a ZIP or .patch anytime.'
              )}
            </p>
          )}
          {recent.map((item) => (
            <div key={item.key} className="recentItem">
              <button disabled={loading} onClick={() => startVisual(item)}>
                <Folder />
                <strong>{item.name}</strong>
                <small>
                  {item.vue ? 'Vue 3' : item.react ? 'React' : 'HTML'} ·{' '}
                  {t(`${item.changed} 项变更`, `${item.changed} edits`)} ·{' '}
                  {new Date(item.updated).toLocaleString()}
                </small>
              </button>
              <button
                title={t('删除本地草稿 ', 'Delete draft ') + item.name}
                disabled={loading}
                onClick={() => void remove(item)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <h4>{t('从示例或设计稿开始', 'Start from an Example or Design')}</h4>
          <div className="hubActions">
            <button className="outline" onClick={() => startVisual('example')}>
              Aurora · HTML
            </button>
            <button className="outline" onClick={() => startVisual('vue')}>
              Trails · Vue 3
            </button>
            <button className="outline" onClick={() => startVisual('react')}>
              Notes · React
            </button>
            <button className="outline" onClick={loadDesignSample}>
              {t('音乐播放器 · 设计示例', 'Music Player · Design Sample')}
            </button>
            <button
              className="outline"
              onClick={() => {
                setHubOpen(false)
                void open('design')
              }}
            >
              <PenTool />
              {t('矢量设计稿画布 (.fig)', 'Vector Design Canvas (.fig)')}
            </button>
            <button className="outline" onClick={() => startVisual('generate')}>
              {t('从当前设计生成', 'Generate from Design')}
            </button>
          </div>
        </dialog>
      )}

      <div className="workspace" style={{ display: !web ? undefined : 'none' }}>
        {left && (
          <aside className="left">
            <button className="launchProject" onClick={() => setHubOpen(true)}>
              <Folders />
              打开项目与最近草稿
              <ChevronRight />
            </button>
            <div className="tabs designNav">
              <button
                className={!resourceTab ? 'on' : undefined}
                onClick={() => setResourceTab(false)}
              >
                <Layers />
                图层
              </button>
              <button onClick={() => void filesPanel()}>
                <Folder />
                文件
              </button>
              <button
                className={resourceTab ? 'on' : undefined}
                onClick={() => setResourceTab(true)}
              >
                <Boxes />
                资源
              </button>
            </div>
            {resourceTab ? (
              <div className="designResources">
                <button className="outline" onClick={() => assetInputRef.current?.click()}>
                  <Picture />
                  插入图片或 SVG
                </button>
                {rows
                  .filter((r) => r.node.fills.some((f) => f.type === 'IMAGE'))
                  .map(({ node: n }) => (
                    <button key={n.id} className="layerName" onClick={() => focusLayer(n.id)}>
                      <Picture />
                      <span>{n.name}</span>
                    </button>
                  ))}
              </div>
            ) : (
              <>
                <div className="page">
                  <PanelsTopLeft />
                  <select aria-label="页面" value={state.currentPageId} onChange={changePage}>
                    {pages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </div>
                <div className="designHistory">
                  <button title="新建设计" onClick={blank}>
                    <FilePlus2 />
                  </button>
                  <button
                    title="撤销 ⌘Z"
                    disabled={!ed.undo.canUndo}
                    onClick={() => ed.undoAction()}
                  >
                    <Undo2 />
                  </button>
                  <button
                    title="重做 ⇧⌘Z"
                    disabled={!ed.undo.canRedo}
                    onClick={() => ed.redoAction()}
                  >
                    <Redo2 />
                  </button>
                  <button
                    title="搜索图层"
                    onClick={() => {
                      setSearch((s) => !s)
                      setQuery('')
                    }}
                  >
                    <Search />
                  </button>
                </div>
                {search && (
                  <input
                    className="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索图层"
                  />
                )}
                <nav>
                  {rows.map(({ node: n, depth }) => {
                    const Icon = iconFor(n)
                    return (
                      <div
                        key={n.id}
                        className={
                          'layer' +
                          (state.selectedIds.has(n.id) ? ' selected' : '') +
                          (!n.visible ? ' hiddenNode' : '')
                        }
                        style={{ paddingLeft: 5 + depth * 16 }}
                      >
                        {n.childIds.length ? (
                          <button
                            title={folded.has(n.id) ? '展开' : '收起'}
                            onClick={() => toggle(n.id)}
                          >
                            {folded.has(n.id) ? <ChevronRight /> : <ChevronDown />}
                          </button>
                        ) : (
                          <i />
                        )}
                        <button
                          className="layerName"
                          onClick={(e) => ed.select([n.id], e.shiftKey)}
                          onDoubleClick={() => ed.zoomToSelection()}
                        >
                          <Icon />
                          <span>{n.name}</span>
                        </button>
                        {n.locked && <LockKeyhole />}
                        <button
                          className="toggleEye"
                          title="显示或隐藏"
                          onClick={() => ed.updateNodeWithUndo(n.id, { visible: !n.visible })}
                        >
                          {n.visible ? <Eye /> : <EyeOff />}
                        </button>
                      </div>
                    )
                  })}
                  {!rows.length && (
                    <p className="muted">{query ? '没有匹配的图层' : '当前页面还没有图层'}</p>
                  )}
                </nav>
              </>
            )}
            <footer>
              {status === '已保存到本地' && <Check />}
              {status}
              <button title="键盘快捷键" onClick={() => setHelp(true)}>
                <Keyboard />
              </button>
            </footer>
          </aside>
        )}

        <div className="stage">
          {designMounted && (
            <Suspense fallback={null}>
              <OpenPencilBridge
                editor={ed}
                onReady={() => void ready()}
                onFailed={() =>
                  setFatal(
                    t(
                      '无法初始化画布，请启用 WebGL 后刷新',
                      'Failed to initialize WebGL canvas. Please enable WebGL and reload.'
                    )
                  )
                }
              />
            </Suspense>
          )}
          {!web && !hubOpen && rows.length === 0 && !busy && state.activeTool === 'SELECT' && (
            <div className="emptyWelcome" aria-label={t('快速开始', 'Quick start')}>
              <div className="welcomeCard">
                <img src={`${import.meta.env.BASE_URL}leaf.svg`} width={36} height={36} alt="" />
                <h2>
                  {t(
                    '打开你的前端项目，在画布中直接编辑',
                    'Open your frontend project and edit visually'
                  )}
                </h2>
                <p>
                  {t(
                    '支持 React 19、Vue 3、Tailwind CSS 与静态 HTML/CSS。编辑后按最小 Diff 直接写回本地源码或导出补丁。',
                    'Works with React 19, Vue 3, Tailwind CSS, and static HTML/CSS. Write minimal diffs directly back to disk or export .patch.'
                  )}
                </p>
                <div className="welcomeActions">
                  <button className="primary" onClick={() => void openLocalFolder()}>
                    <Folders />
                    {t('打开本地项目文件夹', 'Open local project folder')}
                  </button>
                  <button className="outline" onClick={() => setHubOpen(true)}>
                    <CodeXml />
                    {t('连接本地 Dev Server', 'Connect local Dev Server')}
                  </button>
                  <button className="outline" onClick={() => inputRef.current?.click()}>
                    <FolderOpen />
                    {t('导入文件 / ZIP', 'Import files / ZIP')}
                  </button>
                </div>
                <div className="welcomeDemos">
                  <span>{t('或先试示例：', 'Or try a sample:')}</span>
                  <button onClick={() => startVisual('vue')}>Trails · Vue 3</button>
                  <button onClick={() => startVisual('react')}>Notes · React</button>
                  <button onClick={() => startVisual('example')}>Aurora · HTML</button>
                </div>
              </div>
            </div>
          )}
          <div className="float panels">
            <button title="切换图层面板" onClick={() => setLeft((v) => !v)}>
              <PanelLeft />
            </button>
            <button title="切换右侧面板" onClick={() => setRight((v) => !v)}>
              <PanelRight />
            </button>
          </div>
          <div className="float zoom">
            <button title="缩小" onClick={() => ed.zoomToLevel(state.zoom / 1.2)}>
              <Minus />
            </button>
            <button title="实际大小" onClick={() => ed.zoomToLevel(1)}>
              {Math.round(state.zoom * 100)}%
            </button>
            <button title="放大" onClick={() => ed.zoomToLevel(state.zoom * 1.2)}>
              <Plus />
            </button>
            <i />
            <button title="适应画布 1" onClick={fit}>
              <Scan />
            </button>
          </div>
          <div className="float toolbar">
            {tools.map(([id, Icon, label, shortcut]) => (
              <Fragment key={id}>
                {id === 'FRAME' && <i />}
                <button
                  className={state.activeTool === id ? 'active' : undefined}
                  title={label + ' ' + shortcut}
                  onClick={() => ed.setTool(id)}
                >
                  <Icon />
                </button>
              </Fragment>
            ))}
            <i />
            <button title="插入图片或 SVG" onClick={() => assetInputRef.current?.click()}>
              <Picture />
            </button>
          </div>
        </div>

        {right && (
          <aside className={'right' + (code ? ' coding' : '')}>
            <div className="tabs">
              <button className={!code ? 'on' : undefined} onClick={() => setCode(false)}>
                <PenTool />
                设计属性
              </button>
              <button className={code ? 'on' : undefined} onClick={() => setCode(true)}>
                <CodeXml />
                生成代码
              </button>
            </div>
            {code ? (
              <CodePanel onEdit={() => void open('split', 'generate')} onNotice={notify} />
            ) : (
              <Inspector />
            )}
          </aside>
        )}
      </div>

      {project && (
        <div
          style={{
            display: web ? 'flex' : 'none',
            flex: 1,
            minHeight: 0,
            minWidth: 0
          }}
        >
          <Suspense
            fallback={<div className="overlay">{t('正在加载编辑器…', 'Loading Studio…')}</div>}
          >
            <Studio
              key={version}
              ref={studioRef}
              mode={mode}
              project={project}
              saved={saved}
              changed={changed}
              urls={urls}
              dirHandle={dirHandle}
              onBindDir={setDirHandle}
              onTouch={touchProject}
              onPendingChange={setPendingTotal}
              onOpen={(action) => {
                studioRef.current?.flushDraft(false)
                void open(mode === 'visual' ? 'visual' : 'split', action)
              }}
              onExport={() => {
                studioRef.current?.flushDraft(true)
                exportWeb()
              }}
              onRefreshAssets={() => void refreshAssets()}
              onBridge={() => {
                setHubOpen(true)
                requestAnimationFrame(() => bridgeInput.current?.focus())
              }}
              onFolder={() => void openLocalFolder()}
              onMode={(m) => {
                if (m === 'code') studioRef.current?.flushDraft(false)
                else if (mode === 'visual' && m === 'split') studioRef.current?.prepareSplit()
                void open(m)
              }}
              onCompare={(html) => review(html)}
              onNotice={notify}
            />
          </Suspense>
        </div>
      )}

      {reviewing && (
        <Review pageHtml={reviewHtml} sideBySide={reviewSide} onClose={() => setReviewing(false)} />
      )}

      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}

      {dragging && (
        <div className="overlay drop" onDragLeave={() => setDragging(false)}>
          {t('松开以导入设计或网页文件', 'Drop to import design or web files')}
        </div>
      )}

      {(busy || fatal || loading) && (
        <div className="overlay">{fatal || busy || t('正在准备网页…', 'Preparing project…')}</div>
      )}

      {help && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHelp(false)
          }}
        >
          <div className="help">
            <h4>
              键盘快捷键
              <button title="关闭" onClick={() => setHelp(false)}>
                <X />
              </button>
            </h4>
            {tools.map(([, , name, k]) => (
              <p key={k}>
                {name}
                <kbd>{k}</kbd>
              </p>
            ))}
            <p>
              适应画布<kbd>1</kbd>
            </p>
            <p>
              创建副本<kbd>⌘ / Ctrl + D</kbd>
            </p>
            <p>
              下载设计<kbd>⌘ / Ctrl + S</kbd>
            </p>
            <p>
              撤销 / 重做<kbd>⌘ / Ctrl + (Shift) Z</kbd>
            </p>
          </div>
        </div>
      )}
    </main>
  )
}

export default function App() {
  const ed = useMemo(() => {
    const graph = new SceneGraph()
    const state = reactive(createDefaultEditorState(graph.getPages()[0]!.id))
    return createEditor({ graph, state })
  }, [])

  useEffect(() => {
    return () => ed.dispose()
  }, [ed])

  return (
    <EditorProvider editor={ed}>
      <AppShell ed={ed} />
    </EditorProvider>
  )
}
